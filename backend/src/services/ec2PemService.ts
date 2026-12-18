import crypto from 'node:crypto';
import { ensureEc2PemTable, getDbPool } from './db.js';
import { decryptForVault, encryptForVault } from './vaultCrypto.js';

const PEM_CRYPTO_DOMAIN = 'aws-platform-ec2-pem-v1';

export type PemScopeType = 'instance_id' | 'key_name';

export interface Ec2PemKeyMetadata {
  id: string;
  scopeType: PemScopeType;
  scopeValue: string;
  keyLabel: string;
  fileName: string;
  createdAt: string;
  updatedAt: string;
}

interface Ec2PemDbRow {
  id: string;
  vault_id: string;
  scope_type: PemScopeType;
  scope_value: string;
  key_label: string;
  file_name: string;
  encrypted_pem: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export function encryptPemForVault(pemContent: string, vaultId: string): string {
  return encryptForVault(pemContent, vaultId, PEM_CRYPTO_DOMAIN);
}

export function decryptPemForVault(
  encryptedBlob: string,
  vaultId: string,
): string | null {
  return decryptForVault(encryptedBlob, vaultId, PEM_CRYPTO_DOMAIN);
}

function sanitizeFileName(raw: string, fallbackScope: string): string {
  const base = raw.split(/[/\\]/).pop()?.trim() || `${fallbackScope}.pem`;
  const cleaned = base.replace(/[^\w.-]+/g, '_').replace(/^_+/, '');
  if (!cleaned) return `${fallbackScope}.pem`;
  return cleaned.toLowerCase().endsWith('.pem') || cleaned.toLowerCase().endsWith('.key')
    ? cleaned
    : `${cleaned}.pem`;
}

function toPublicMetadata(row: Ec2PemDbRow): Ec2PemKeyMetadata {
  return {
    id: row.id,
    scopeType: row.scope_type,
    scopeValue: row.scope_value,
    keyLabel: row.key_label,
    fileName: row.file_name,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listEc2PemKeysForVault(
  vaultId: string,
): Promise<Ec2PemKeyMetadata[]> {
  await ensureEc2PemTable();
  const db = getDbPool();
  const res = await db.query<Ec2PemDbRow>(
    `
      SELECT id, vault_id, scope_type, scope_value, key_label, file_name, created_at, updated_at
      FROM aws_ec2_pem_keys
      WHERE vault_id = $1
      ORDER BY updated_at DESC;
    `,
    [vaultId],
  );
  return res.rows.map(toPublicMetadata);
}

export async function upsertEc2PemKey(params: {
  vaultId: string;
  scopeType: PemScopeType;
  scopeValue: string;
  fileName: string;
  keyLabel?: string;
  pemContent: string;
}): Promise<Ec2PemKeyMetadata> {
  await ensureEc2PemTable();
  const db = getDbPool();

  const cleanScopeVal = params.scopeValue.trim();
  const cleanFile = sanitizeFileName(params.fileName, cleanScopeVal);
  const label = params.keyLabel?.trim() || cleanFile;
  const encryptedPem = encryptPemForVault(params.pemContent, params.vaultId);
  const id = crypto.randomUUID();

  const res = await db.query<Ec2PemDbRow>(
    `
      INSERT INTO aws_ec2_pem_keys (
        id,
        vault_id,
        scope_type,
        scope_value,
        key_label,
        file_name,
        encrypted_pem,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
      ON CONFLICT (vault_id, scope_type, scope_value)
      DO UPDATE SET
        key_label = EXCLUDED.key_label,
        file_name = EXCLUDED.file_name,
        encrypted_pem = EXCLUDED.encrypted_pem,
        updated_at = NOW()
      RETURNING id, vault_id, scope_type, scope_value, key_label, file_name, created_at, updated_at;
    `,
    [
      id,
      params.vaultId,
      params.scopeType,
      cleanScopeVal,
      label,
      cleanFile,
      encryptedPem,
    ],
  );

  return toPublicMetadata(res.rows[0]);
}

export async function getDecryptedEc2PemKey(params: {
  vaultId: string;
  pemId: string;
}): Promise<{ fileName: string; keyLabel: string; pemContent: string }> {
  await ensureEc2PemTable();
  const db = getDbPool();

  const res = await db.query<Ec2PemDbRow>(
    `
      SELECT id, vault_id, scope_type, scope_value, key_label, file_name, encrypted_pem, created_at, updated_at
      FROM aws_ec2_pem_keys
      WHERE id = $1 AND vault_id = $2
      LIMIT 1;
    `,
    [params.pemId, params.vaultId],
  );

  const row = res.rows[0];
  if (!row) {
    throw new Error('Stored .pem key not found for this vault.');
  }

  const pemContent = decryptPemForVault(row.encrypted_pem, params.vaultId);
  if (!pemContent) {
    throw new Error('Failed to decrypt stored .pem private key.');
  }

  return {
    fileName: row.file_name,
    keyLabel: row.key_label,
    pemContent,
  };
}

export async function deleteEc2PemKey(params: {
  vaultId: string;
  pemId: string;
}): Promise<boolean> {
  await ensureEc2PemTable();
  const db = getDbPool();

  const res = await db.query(
    `DELETE FROM aws_ec2_pem_keys WHERE id = $1 AND vault_id = $2`,
    [params.pemId, params.vaultId],
  );
  return (res.rowCount ?? 0) > 0;
}
