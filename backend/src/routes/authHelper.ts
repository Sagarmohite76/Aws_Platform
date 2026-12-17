import type { FastifyReply, FastifyRequest } from 'fastify';
import { getActiveSession } from '../services/sessionStore.js';
import { formatAwsError } from '../services/awsClientFactory.js';

export function requireAwsSession(request: FastifyRequest, reply: FastifyReply) {
  const sessionId = request.headers['x-aws-session'];
  if (typeof sessionId !== 'string' || !sessionId) {
    reply.code(401).send({
      error: 'Unauthorized',
      message: 'No active AWS session. Please verify and activate your AWS credentials.',
    });
    return null;
  }

  const session = getActiveSession(sessionId);
  if (!session) {
    reply.code(401).send({
      error: 'SessionExpired',
      message: 'Your AWS session expired or was disconnected. Please reconnect.',
    });
    return null;
  }

  return session;
}

export function sendAwsError(
  reply: FastifyReply,
  err: unknown,
  context: string,
) {
  const formatted = formatAwsError(err, context);
  const status = formatted.isAccessDenied
    ? 403
    : formatted.statusCode && formatted.statusCode >= 400 && formatted.statusCode < 500
      ? formatted.statusCode
      : 502;
  return reply.code(status).send({
    error: formatted.code,
    message: formatted.message,
  });
}
