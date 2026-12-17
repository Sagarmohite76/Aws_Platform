import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import { authRoutes } from './routes/authRoutes.js';
import { s3Routes } from './routes/s3Routes.js';
import { servicesRoutes } from './routes/servicesRoutes.js';

export async function configureApp(app: FastifyInstance): Promise<FastifyInstance> {
  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(cors, {
    origin: true,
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

export async function buildApp(options?: { logger?: boolean }): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      options?.logger === false
        ? false
        : {
            level: process.env.LOG_LEVEL ?? 'info',
          },
  });

  return configureApp(app);
}
