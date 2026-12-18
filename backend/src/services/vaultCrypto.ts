import crypto from 'node:crypto';

function getVaultDataMasterSecret(): string {
  return (
    process.env.SESSION_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    'dev-ephemeral-vault-data-secret'
  );
}

function deriveVaultDataAesKey(vaultId: string, domain: string): Buffer {
  return crypto
    .createHmac('sha256', getVaultDataMasterSecret())
    .update(`${domain}:${vaultId}`)
    .digest();
}

export function encryptForVault(
  plaintext: string,
  vaultId: string,
  domain: string,
): string {
  const key = deriveVaultDataAesKey(vaultId, domain);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`${domain}:${vaultId}`, 'utf-8'));
  const encrypted = Buffer.concat([
    cipher.update(Buffer.from(plaintext, 'utf-8')),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptForVault(
  encryptedBlob: string,
  vaultId: string,
  domain: string,
): string | null {
  try {
    const parts = encryptedBlob.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;

    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');

    const key = deriveVaultDataAesKey(vaultId, domain);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(`${domain}:${vaultId}`, 'utf-8'));
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString('utf-8');
  } catch {
    return null;
  }
}
