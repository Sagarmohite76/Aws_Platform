import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isDatabaseConfigured } from '../services/db.js';
import {
  consumeVerificationToken,
  createActiveSession,
} from '../services/sessionStore.js';
import {
  deleteVaultById,
  saveEncryptedVault,
  unlockVaultAndVerify,
} from '../services/vaultService.js';
import { formatAwsError } from '../services/awsClientFactory.js';

const saveVaultSchema = z.object({
  verificationToken: z.string().trim().min(1, 'Verification token is required'),
  profileName: z
    .string()
    .trim()
    .min(2, 'Profile name must be at least 2 characters')
    .max(64, 'Profile name must be at most 64 characters'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(128, 'Password must be at most 128 characters'),
});

const loginVaultSchema = z
  .object({
    vaultId: z.string().uuid().optional(),
    profileName: z.string().trim().min(1).max(64).optional(),
    password: z.string().min(1, 'Password is required').max(128),
  })
  .refine((data) => Boolean(data.vaultId || data.profileName), {
    message: 'Select a saved profile or enter your Profile Name.',
  });

const deleteVaultSchema = z.object({
  password: z.string().min(1, 'Password is required to delete saved vault'),
});

export async function vaultRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/vault/status', async () => ({
    configured: isDatabaseConfigured(),
  }));

  app.post('/api/vault/save', async (request, reply) => {
    if (!isDatabaseConfigured()) {
      return reply.code(503).send({
        error: 'DatabaseNotConfigured',
        message: 'DATABASE_URL is not configured on the backend.',
      });
    }

    const parsed = saveVaultSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid vault save payload.',
      });
    }

    const verified = consumeVerificationToken(parsed.data.verificationToken);
    if (!verified) {
      return reply.code(400).send({
        error: 'InvalidOrExpiredToken',
        message: 'Verification token expired. Please test your AWS credentials again.',
      });
    }

    try {
      const vault = await saveEncryptedVault({
        credentials: verified.credentials,
        identity: verified.identity,
        profileName: parsed.data.profileName,
        password: parsed.data.password,
      });

      const session = createActiveSession(
        verified.credentials,
        verified.identity,
        vault.vaultId,
      );
      return reply.code(201).send({ session, vault });
    } catch (err) {
      request.log.error(err, 'Failed to save encrypted vault');
      return reply.code(500).send({
        error: 'VaultSaveFailed',
        message: err instanceof Error ? err.message : 'Failed to save encrypted credentials.',
      });
    }
  });

  app.post('/api/vault/login', async (request, reply) => {
    if (!isDatabaseConfigured()) {
      return reply.code(503).send({
        error: 'DatabaseNotConfigured',
        message: 'DATABASE_URL is not configured on the backend.',
      });
    }

    const parsed = loginVaultSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Profile and password are required.',
      });
    }

    try {
      const unlocked = await unlockVaultAndVerify(parsed.data);
      const session = createActiveSession(
        unlocked.credentials,
        unlocked.identity,
        unlocked.vault.vaultId,
        { iamValid: unlocked.iamValid, iamWarning: unlocked.iamWarning },
      );
      return reply.code(200).send({ session, vault: unlocked.vault });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Vault login failed.';
      if (
        msg.includes('Incorrect vault password') ||
        msg.includes('No saved credential vault')
      ) {
        return reply.code(401).send({ error: 'InvalidVaultCredentials', message: msg });
      }
      const formatted = formatAwsError(err, 'AWS STS');
      return reply.code(400).send({
        error: formatted.code,
        message: `Vault unlocked, but AWS STS verification failed: ${formatted.message}`,
      });
    }
  });

  app.delete<{ Params: { id: string } }>(
    '/api/vault/:id',
    async (request, reply) => {
      if (!isDatabaseConfigured()) {
        return reply.code(503).send({
          error: 'DatabaseNotConfigured',
          message: 'DATABASE_URL is not configured on the backend.',
        });
      }

      const parsed = deleteVaultSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Vault password is required to delete stored credentials.',
        });
      }

      try {
        await deleteVaultById({
          vaultId: request.params.id,
          password: parsed.data.password,
        });
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Delete failed.';
        const status = msg.includes('Incorrect vault password') ? 401 : 404;
        return reply.code(status).send({ error: 'VaultDeleteFailed', message: msg });
      }
    },
  );
}
