import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { awsCredentialsSchema } from '../types/aws.js';
import { verifyAwsCredentials } from '../services/awsDiagnostics.js';
import {
  activateVerificationToken,
  createPendingVerification,
  getSessionPublicInfo,
  revokeSession,
  updateSessionRegion,
} from '../services/sessionStore.js';
import { requireAwsSession } from './authHelper.js';

const activateSchema = z.object({
  verificationToken: z.string().trim().min(1, 'Verification token is required'),
});

const regionSchema = z.object({
  region: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'Invalid AWS region format'),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/aws/verify', async (request, reply) => {
    const parsed = awsCredentialsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        success: false,
        summary: 'Please check the highlighted AWS credential fields.',
        fieldErrors: parsed.error.flatten().fieldErrors,
        probes: [],
      });
    }

    const result = await verifyAwsCredentials(parsed.data);
    if (result.success && result.identity) {
      const verificationToken = createPendingVerification(parsed.data, result.identity);
      return reply.code(200).send({
        ...result,
        verificationToken,
      });
    }

    return reply.code(200).send(result);
  });

  app.post('/api/aws/activate', async (request, reply) => {
    const parsed = activateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'A valid verificationToken is required. Verify your AWS credentials first.',
      });
    }

    const session = activateVerificationToken(parsed.data.verificationToken);
    if (!session) {
      return reply.code(400).send({
        error: 'InvalidOrExpiredToken',
        message: 'Verification token is invalid or expired. Please verify your AWS credentials again.',
      });
    }

    return reply.code(200).send({ session });
  });

  app.get('/api/aws/session', async (request, reply) => {
    const sessionId = request.headers['x-aws-session'];
    if (typeof sessionId !== 'string' || !sessionId) {
      return reply.code(401).send({ active: false });
    }

    const session = getSessionPublicInfo(sessionId);
    if (!session) {
      return reply.code(401).send({ active: false });
    }

    return reply.code(200).send({ active: true, session });
  });

  app.post('/api/aws/region', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const parsed = regionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'Invalid AWS region format.',
      });
    }

    const updated = updateSessionRegion(session.sessionId, parsed.data.region);
    return reply.code(200).send({ session: updated });
  });

  app.get('/api/aws/overview', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const result = await verifyAwsCredentials(session.credentials);
    return reply.code(200).send(result);
  });

  app.post('/api/aws/disconnect', async (request, reply) => {
    const sessionId = request.headers['x-aws-session'];
    if (typeof sessionId === 'string' && sessionId) {
      revokeSession(sessionId);
    }
    return reply.code(200).send({ disconnected: true });
  });
}
