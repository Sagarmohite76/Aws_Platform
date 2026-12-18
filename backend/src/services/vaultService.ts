import crypto from 'node:crypto';
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { buildAwsClientConfig, formatAwsError } from './awsClientFactory.js';
import { ensureVaultTable, getDbPool } from './db.js';
import type { AwsCallerIdentity, AwsCredentialsInput } from '../types/aws.js';

export interface VaultPublicMetadata {
  vaultId: string;
  profileName: string;
  accountId: string;
  arn: string;
  region: string;
  defaultBucket?: string;
  lastUsedAt: string;
}

interface VaultDbRow {
  id: string;
  profile_name: string;
  account_id: string;
  arn: string;
  region: string;
  default_bucket: string | null;
  password_hash: string;
  kdf_salt: string;
  encrypted_credentials: string;
  last_used_at: Date | string;
}

export function hashVaultPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyVaultPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function encryptCredentialsWithPassword(
  credentials: AwsCredentialsInput,
  password: string,
  kdfSalt: string,
): string {
  const key = crypto.scryptSync(password, kdfSalt, 32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(credentials), 'utf-8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptCredentialsWithPassword(
  encryptedBlob: string,
  password: string,
  kdfSalt: string,
): AwsCredentialsInput | null {
  try {
    const parts = encryptedBlob.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;

    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');

    const key = crypto.scryptSync(password, kdfSalt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(decrypted.toString('utf-8')) as AwsCredentialsInput;
  } catch {
    return null;
  }
}

export async function saveEncryptedVault(params: {
  credentials: AwsCredentialsInput;
  identity: AwsCallerIdentity;
  profileName: string;
  password: string;
}): Promise<VaultPublicMetadata> {
  await ensureVaultTable();
  const db = getDbPool();

  const id = crypto.randomUUID();
  const cleanName = params.profileName.trim();
  const lowerName = cleanName.toLowerCase();
  const passwordHash = hashVaultPassword(params.password);
  const kdfSalt = crypto.randomBytes(16).toString('hex');
  const encryptedCredentials = encryptCredentialsWithPassword(
    params.credentials,
    params.password,
    kdfSalt,
  );

  const res = await db.query<VaultDbRow>(
    `
      INSERT INTO aws_credential_vaults (
        id,
        profile_name,
        profile_name_lower,
        account_id,
        arn,
        region,
        default_bucket,
        password_hash,
        kdf_salt,
        encrypted_credentials,
        created_at,
        last_used_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
      ON CONFLICT (account_id, profile_name_lower)
      DO UPDATE SET
        profile_name = EXCLUDED.profile_name,
        arn = EXCLUDED.arn,
        region = EXCLUDED.region,
        default_bucket = EXCLUDED.default_bucket,
        password_hash = EXCLUDED.password_hash,
        kdf_salt = EXCLUDED.kdf_salt,
        encrypted_credentials = EXCLUDED.encrypted_credentials,
        last_used_at = NOW()
      RETURNING id, profile_name, account_id, arn, region, default_bucket, last_used_at;
    `,
    [
      id,
      cleanName,
      lowerName,
      params.identity.accountId,
      params.identity.arn,
      params.credentials.region,
      params.credentials.defaultBucket ?? null,
      passwordHash,
      kdfSalt,
      encryptedCredentials,
    ],
  );

  const row = res.rows[0];
  return {
    vaultId: row.id,
    profileName: row.profile_name,
    accountId: row.account_id,
    arn: row.arn,
    region: row.region,
    defaultBucket: row.default_bucket ?? undefined,
    lastUsedAt: new Date(row.last_used_at).toISOString(),
  };
}

export async function unlockVaultAndVerify(params: {
  vaultId?: string;
  profileName?: string;
  password: string;
}): Promise<{
  credentials: AwsCredentialsInput;
  identity: AwsCallerIdentity;
  vault: VaultPublicMetadata;
  iamValid: boolean;
  iamWarning?: string;
}> {
  await ensureVaultTable();
  const db = getDbPool();

  let rows: VaultDbRow[] = [];
  if (params.vaultId) {
    const res = await db.query<VaultDbRow>(
      `SELECT * FROM aws_credential_vaults WHERE id = $1 LIMIT 1`,
      [params.vaultId],
    );
    rows = res.rows;
  } else if (params.profileName) {
    const res = await db.query<VaultDbRow>(
      `SELECT * FROM aws_credential_vaults WHERE profile_name_lower = $1 ORDER BY last_used_at DESC LIMIT 10`,
      [params.profileName.trim().toLowerCase()],
    );
    rows = res.rows;
  }

  if (rows.length === 0) {
    throw new Error('No saved credential vault found for this profile.');
  }

  let matchedRow: VaultDbRow | null = null;
  for (const row of rows) {
    if (verifyVaultPassword(params.password, row.password_hash)) {
      matchedRow = row;
      break;
    }
  }

  if (!matchedRow) {
    throw new Error('Incorrect vault password.');
  }

  const credentials = decryptCredentialsWithPassword(
    matchedRow.encrypted_credentials,
    params.password,
    matchedRow.kdf_salt,
  );

  if (!credentials) {
    throw new Error('Failed to decrypt stored AWS credentials.');
  }

  // Re-verify stored IAM keys live against AWS STS, but allow Vault access even if IAM keys expired
  let iamValid = true;
  let iamWarning: string | undefined;
  let identity: AwsCallerIdentity = {
    accountId: matchedRow.account_id,
    arn: matchedRow.arn,
    userId: 'VaultCached',
  };

  try {
    const sts = new STSClient(buildAwsClientConfig(credentials));
    const caller = await sts.send(new GetCallerIdentityCommand({}));
    identity = {
      accountId: caller.Account ?? matchedRow.account_id,
      arn: caller.Arn ?? matchedRow.arn,
      userId: caller.UserId ?? 'Unknown',
    };
  } catch (err) {
    iamValid = false;
    iamWarning = formatAwsError(err, 'AWS STS').message;
  }

  const updateRes = await db.query<{ last_used_at: Date }>(
    `UPDATE aws_credential_vaults SET last_used_at = NOW(), arn = $2 WHERE id = $1 RETURNING last_used_at`,
    [matchedRow.id, identity.arn],
  );

  return {
    credentials,
    identity,
    iamValid,
    iamWarning,
    vault: {
      vaultId: matchedRow.id,
      profileName: matchedRow.profile_name,
      accountId: identity.accountId,
      arn: identity.arn,
      region: credentials.region,
      defaultBucket: credentials.defaultBucket,
      lastUsedAt: new Date(updateRes.rows[0]?.last_used_at ?? Date.now()).toISOString(),
    },
  };
}

export async function deleteVaultById(params: {
  vaultId: string;
  password: string;
}): Promise<void> {
  await ensureVaultTable();
  const db = getDbPool();

  const res = await db.query<VaultDbRow>(
    `SELECT * FROM aws_credential_vaults WHERE id = $1 LIMIT 1`,
    [params.vaultId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new Error('Saved vault not found.');
  }
  if (!verifyVaultPassword(params.password, row.password_hash)) {
    throw new Error('Incorrect vault password.');
  }

  await db.query(`DELETE FROM aws_credential_vaults WHERE id = $1`, [params.vaultId]);
}
