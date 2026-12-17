import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import { authRoutes } from './routes/authRoutes.js';
import { s3Routes } from './routes/s3Routes.js';
import { servicesRoutes } from './routes/servicesRoutes.js';

export async function buildApp(options?: { logger?: boolean }) {
  const configuredOrigins = (process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const allowedOrigins = Array.from(
    new Set([
      ...configuredOrigins,
      'https://aws.sagarmohite.me',
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ]),
  );

  const app = Fastify({
    logger:
      options?.logger === false
        ? false
        : {
            level: process.env.LOG_LEVEL ?? 'info',
          },
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(cors, {
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-aws-session'],
  });

  await app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10 MB per image
      files: 10,
    },
  });

  const healthPayload = () => ({
    status: 'ok',
    service: 'aws-student-console-backend',
    timestamp: new Date().toISOString(),
  });

  app.get('/', async () => healthPayload());
  app.get('/api', async () => healthPayload());
  app.get('/api/health', async () => healthPayload());

  await app.register(authRoutes);
  await app.register(s3Routes);
  await app.register(servicesRoutes);

  return app;
}
