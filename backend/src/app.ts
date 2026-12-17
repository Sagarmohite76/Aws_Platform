import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import { authRoutes } from './routes/authRoutes.js';
import { s3Routes } from './routes/s3Routes.js';
import { servicesRoutes } from './routes/servicesRoutes.js';

export async function buildApp(options?: { logger?: boolean }) {
  const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173';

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
    origin: [FRONTEND_ORIGIN, 'http://127.0.0.1:5173'],
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'x-aws-session'],
  });

  await app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10 MB per image
      files: 10,
    },
  });

  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'aws-student-console-backend',
    timestamp: new Date().toISOString(),
  }));

  await app.register(authRoutes);
  await app.register(s3Routes);
  await app.register(servicesRoutes);

  return app;
}
