import 'dotenv/config';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { authRoutes } from './routes/authRoutes.js';
import { s3Routes } from './routes/s3Routes.js';
import { servicesRoutes } from './routes/servicesRoutes.js';
import { vaultRoutes } from './routes/vaultRoutes.js';

const PUBLIC_PATHS = new Set([
  '/',
  '/api',
  '/api/health',
  '/api/aws/verify',
  '/api/aws/activate',
  '/api/aws/disconnect',
  '/api/vault/status',
  '/api/vault/save',
  '/api/vault/login',
]);

function inferSwaggerTag(url: string): string {
  if (url === '/' || url === '/api' || url === '/api/health') return 'Health';
  if (url.startsWith('/api/vault/')) return 'Credential Vault';
  if (url.startsWith('/api/aws/')) return 'Auth & Session';
  if (url.startsWith('/api/s3/')) return 'Amazon S3';
  if (url.startsWith('/api/lambda/')) return 'AWS Lambda';
  if (url.startsWith('/api/rds/')) return 'Amazon RDS';
  if (url.startsWith('/api/dynamodb/')) return 'Amazon DynamoDB';
  if (url.startsWith('/api/ec2/')) return 'Amazon EC2';
  if (url.startsWith('/api/ecr/')) return 'Amazon ECR';
  if (url.startsWith('/api/eks/')) return 'Amazon EKS';
  if (url.startsWith('/api/messaging/')) return 'SQS & SNS';
  if (url.startsWith('/api/logs/') || url.startsWith('/api/iam/')) return 'Logs & IAM';
  if (url.startsWith('/api/billing/')) return 'Billing & Credits';
  return 'General';
}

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

  // Register onRoute hook before Swagger so every route gets OpenAPI tags & auth metadata
  app.addHook('onRoute', (routeOptions) => {
    if (routeOptions.url.startsWith('/docs')) return;

    const existingSchema = (routeOptions.schema ?? {}) as Record<string, unknown>;
    if (!existingSchema.tags) {
      existingSchema.tags = [inferSwaggerTag(routeOptions.url)];
    }
    if (!existingSchema.security && !PUBLIC_PATHS.has(routeOptions.url) && !routeOptions.url.startsWith('/api/vault/')) {
      existingSchema.security = [{ AwsSessionAuth: [] }];
    }
    routeOptions.schema = existingSchema;
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'AWS Student Studio API',
        description:
          'Fastify + TypeScript API for verifying AWS credentials and managing S3, Lambda, RDS, DynamoDB, EC2, ECR, EKS, SQS, SNS, CloudWatch Logs, IAM, and Billing/Credits.',
        version: '2.0.0',
      },
      servers: [
        {
          url: 'https://awsplatform-backend.vercel.app',
          description: 'Production (Vercel)',
        },
        {
          url: 'http://localhost:4000',
          description: 'Local Development',
        },
      ],
      components: {
        securitySchemes: {
          AwsSessionAuth: {
            type: 'apiKey',
            in: 'header',
            name: 'x-aws-session',
            description: 'Encrypted session token returned by POST /api/aws/activate',
          },
        },
      },
      tags: [
        { name: 'Health', description: 'Service health & API links' },
        { name: 'Auth & Session', description: 'Verify AWS credentials & manage encrypted sessions' },
        { name: 'Credential Vault', description: 'Encrypted PostgreSQL storage & password auto-login for IAM keys' },
        { name: 'Amazon S3', description: 'Buckets, permission tests & image storage' },
        { name: 'AWS Lambda', description: 'Serverless functions & test invocations' },
        { name: 'Amazon RDS', description: 'Relational DB instances, clusters & controls' },
        { name: 'Amazon DynamoDB', description: 'NoSQL tables & JSON items' },
        { name: 'Amazon EC2', description: 'EC2 instances & power controls' },
        { name: 'Amazon ECR', description: 'Container repositories & Docker images' },
        { name: 'Amazon EKS', description: 'Kubernetes clusters & node groups' },
        { name: 'SQS & SNS', description: 'Queues & pub/sub notifications' },
        { name: 'Logs & IAM', description: 'CloudWatch Logs & IAM caller summary' },
        { name: 'Billing & Credits', description: 'Cost Explorer, Budgets & active resource burn' },
      ],
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
      persistAuthorization: true,
    },
  });

  const healthPayload = () => ({
    status: 'ok',
    service: 'aws-student-console-backend',
    docs: '/docs',
    openapi: '/docs/json',
    health: '/api/health',
    timestamp: new Date().toISOString(),
  });

  app.get('/', async () => healthPayload());
  app.get('/api', async () => healthPayload());
  app.get('/api/health', async () => healthPayload());

  await app.register(authRoutes);
  await app.register(vaultRoutes);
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
