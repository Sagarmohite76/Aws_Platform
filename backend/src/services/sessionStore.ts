import crypto from 'node:crypto';
import type {
  AwsCallerIdentity,
  AwsCredentialsInput,
  AwsSessionInfo,
} from '../types/aws.js';

interface PendingVerification {
  credentials: AwsCredentialsInput;
  identity: AwsCallerIdentity;
  expiresAt: number;
}

interface ActiveSession {
  sessionId: string;
  credentials: AwsCredentialsInput;
  identity: AwsCallerIdentity;
  connectedAt: string;
  expiresAt: number;
}

const VERIFICATION_TTL_MS = 15 * 60 * 1000; // 15 minutes
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const pendingVerifications = new Map<string, PendingVerification>();
const activeSessions = new Map<string, ActiveSession>();

function purgeExpired(): void {
  const now = Date.now();
  for (const [token, entry] of pendingVerifications.entries()) {
    if (entry.expiresAt <= now) {
      pendingVerifications.delete(token);
    }
  }
  for (const [id, session] of activeSessions.entries()) {
    if (session.expiresAt <= now) {
      activeSessions.delete(id);
    }
  }
}

export function createPendingVerification(
  credentials: AwsCredentialsInput,
  identity: AwsCallerIdentity,
): string {
  purgeExpired();
  const token = crypto.randomBytes(24).toString('hex');
  pendingVerifications.set(token, {
    credentials,
    identity,
    expiresAt: Date.now() + VERIFICATION_TTL_MS,
  });
  return token;
}

export function activateVerificationToken(token: string): AwsSessionInfo | null {
  purgeExpired();
  const pending = pendingVerifications.get(token);
  if (!pending || pending.expiresAt <= Date.now()) {
    pendingVerifications.delete(token);
    return null;
  }

  pendingVerifications.delete(token);
  const sessionId = crypto.randomUUID();
  const connectedAt = new Date().toISOString();

  activeSessions.set(sessionId, {
    sessionId,
    credentials: pending.credentials,
    identity: pending.identity,
    connectedAt,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });

  return {
    sessionId,
    region: pending.credentials.region,
    endpoint: pending.credentials.endpoint,
    defaultBucket: pending.credentials.defaultBucket,
    identity: pending.identity,
    connectedAt,
  };
}

export function getActiveSession(sessionId: string): ActiveSession | null {
  purgeExpired();
  const session = activeSessions.get(sessionId);
  if (!session || session.expiresAt <= Date.now()) {
    activeSessions.delete(sessionId);
    return null;
  }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return session;
}

export function updateSessionRegion(
  sessionId: string,
  region: string,
): AwsSessionInfo | null {
  const session = getActiveSession(sessionId);
  if (!session) return null;
  session.credentials = { ...session.credentials, region };
  return {
    sessionId: session.sessionId,
    region: session.credentials.region,
    endpoint: session.credentials.endpoint,
    defaultBucket: session.credentials.defaultBucket,
    identity: session.identity,
    connectedAt: session.connectedAt,
  };
}

export function getSessionPublicInfo(sessionId: string): AwsSessionInfo | null {
  const session = getActiveSession(sessionId);
  if (!session) return null;
  return {
    sessionId: session.sessionId,
    region: session.credentials.region,
    endpoint: session.credentials.endpoint,
    defaultBucket: session.credentials.defaultBucket,
    identity: session.identity,
    connectedAt: session.connectedAt,
  };
}

export function revokeSession(sessionId: string): boolean {
  return activeSessions.delete(sessionId);
}
