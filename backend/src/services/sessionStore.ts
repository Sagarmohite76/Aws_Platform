import crypto from 'node:crypto';
import type {
  AwsCallerIdentity,
  AwsCredentialsInput,
  AwsSessionInfo,
} from '../types/aws.js';

interface SealedTokenPayload {
  type: 'verify' | 'session';
  jti: string;
  vaultId?: string;
  iamValid?: boolean;
  iamWarning?: string;
  credentials: AwsCredentialsInput;
  identity: AwsCallerIdentity;
  connectedAt: string;
  exp: number;
}

interface ActiveSession {
  sessionId: string;
  vaultId?: string;
  iamValid?: boolean;
  iamWarning?: string;
  credentials: AwsCredentialsInput;
  identity: AwsCallerIdentity;
  connectedAt: string;
  expiresAt: number;
}

const VERIFICATION_TTL_MS = 15 * 60 * 1000; // 15 minutes
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// Ephemeral fallback key for local dev when SESSION_SECRET is unset
const EPHEMERAL_SECRET = crypto.randomBytes(32);
const revokedTokenIds = new Set<string>();

function getEncryptionKey(): Buffer {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  return EPHEMERAL_SECRET;
}

function sealPayload(payload: SealedTokenPayload): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf-8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function unsealPayload(token: string): SealedTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;

    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');

    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString('utf-8')) as SealedTokenPayload;

    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      return null;
    }
    if (revokedTokenIds.has(parsed.jti)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createPendingVerification(
  credentials: AwsCredentialsInput,
  identity: AwsCallerIdentity,
): string {
  return sealPayload({
    type: 'verify',
    jti: crypto.randomUUID(),
    credentials,
    identity,
    connectedAt: new Date().toISOString(),
    exp: Date.now() + VERIFICATION_TTL_MS,
  });
}

export function consumeVerificationToken(
  token: string,
): { credentials: AwsCredentialsInput; identity: AwsCallerIdentity } | null {
  const payload = unsealPayload(token);
  if (!payload || payload.type !== 'verify') {
    return null;
  }

  // Mark verification token consumed in-memory (single-use on warm instances)
  revokedTokenIds.add(payload.jti);
  return {
    credentials: payload.credentials,
    identity: payload.identity,
  };
}

export function createActiveSession(
  credentials: AwsCredentialsInput,
  identity: AwsCallerIdentity,
  vaultId?: string,
  iamStatus?: { iamValid?: boolean; iamWarning?: string },
): AwsSessionInfo {
  const connectedAt = new Date().toISOString();
  const iamValid = iamStatus?.iamValid ?? true;
  const iamWarning = iamStatus?.iamWarning;
  const sessionId = sealPayload({
    type: 'session',
    jti: crypto.randomUUID(),
    vaultId,
    iamValid,
    iamWarning,
    credentials,
    identity,
    connectedAt,
    exp: Date.now() + SESSION_TTL_MS,
  });

  return {
    sessionId,
    vaultId,
    iamValid,
    iamWarning,
    region: credentials.region,
    endpoint: credentials.endpoint,
    defaultBucket: credentials.defaultBucket,
    identity,
    connectedAt,
  };
}

export function activateVerificationToken(token: string): AwsSessionInfo | null {
  const verified = consumeVerificationToken(token);
  if (!verified) {
    return null;
  }
  return createActiveSession(verified.credentials, verified.identity);
}

export function getActiveSession(sessionId: string): ActiveSession | null {
  const payload = unsealPayload(sessionId);
  if (!payload || payload.type !== 'session') {
    return null;
  }

  return {
    sessionId,
    vaultId: payload.vaultId,
    iamValid: payload.iamValid ?? true,
    iamWarning: payload.iamWarning,
    credentials: payload.credentials,
    identity: payload.identity,
    connectedAt: payload.connectedAt,
    expiresAt: payload.exp,
  };
}

export function updateSessionRegion(
  sessionId: string,
  region: string,
): AwsSessionInfo | null {
  const session = getActiveSession(sessionId);
  if (!session) return null;

  const updatedCredentials: AwsCredentialsInput = {
    ...session.credentials,
    region,
  };

  const nextSessionId = sealPayload({
    type: 'session',
    jti: crypto.randomUUID(),
    vaultId: session.vaultId,
    iamValid: session.iamValid,
    iamWarning: session.iamWarning,
    credentials: updatedCredentials,
    identity: session.identity,
    connectedAt: session.connectedAt,
    exp: Date.now() + SESSION_TTL_MS,
  });

  return {
    sessionId: nextSessionId,
    vaultId: session.vaultId,
    iamValid: session.iamValid,
    iamWarning: session.iamWarning,
    region: updatedCredentials.region,
    endpoint: updatedCredentials.endpoint,
    defaultBucket: updatedCredentials.defaultBucket,
    identity: session.identity,
    connectedAt: session.connectedAt,
  };
}

export function getSessionPublicInfo(sessionId: string): AwsSessionInfo | null {
  const session = getActiveSession(sessionId);
  if (!session) return null;
  return {
    sessionId: session.sessionId,
    vaultId: session.vaultId,
    iamValid: session.iamValid,
    iamWarning: session.iamWarning,
    region: session.credentials.region,
    endpoint: session.credentials.endpoint,
    defaultBucket: session.credentials.defaultBucket,
    identity: session.identity,
    connectedAt: session.connectedAt,
  };
}

export function revokeSession(sessionId: string): boolean {
  const payload = unsealPayload(sessionId);
  if (!payload) return false;
  revokedTokenIds.add(payload.jti);
  return true;
}
