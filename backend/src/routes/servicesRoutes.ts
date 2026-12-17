import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  getLambdaFunctionDetail,
  invokeLambdaFunction,
  listLambdaFunctions,
} from '../services/lambdaService.js';
import {
  controlRdsInstance,
  createFreeTierLabRdsInstance,
  listRdsResources,
} from '../services/rdsService.js';
import {
  createDynamoLabTable,
  deleteDynamoItem,
  listDynamoTables,
  putDynamoItem,
  scanDynamoTable,
} from '../services/dynamodbService.js';
import { controlEc2Instance, listEc2Instances } from '../services/ec2Service.js';
import {
  listSnsTopics,
  listSqsQueues,
  publishSnsMessage,
  receiveSqsMessages,
  sendSqsMessage,
} from '../services/messagingService.js';
import {
  getIamSummary,
  getLatestLogEvents,
  listLogGroups,
} from '../services/observabilityService.js';
import {
  createEcrRepository,
  deleteEcrRepository,
  listEcrImages,
  listEcrRepositories,
  listEksClusters,
} from '../services/containersService.js';
import { getCreditsAndBillingReport } from '../services/billingService.js';
import { requireAwsSession, sendAwsError } from './authHelper.js';

export async function servicesRoutes(app: FastifyInstance): Promise<void> {
  // ---- AWS Lambda ----
  app.get('/api/lambda/functions', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const functions = await listLambdaFunctions(session.credentials);
      return reply.code(200).send({ functions });
    } catch (err) {
      return sendAwsError(reply, err, 'lambda:ListFunctions');
    }
  });

  app.get<{ Params: { name: string } }>(
    '/api/lambda/functions/:name',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        const detail = await getLambdaFunctionDetail(
          session.credentials,
          request.params.name,
        );
        return reply.code(200).send({ detail });
      } catch (err) {
        return sendAwsError(reply, err, 'lambda:GetFunction');
      }
    },
  );

  app.post<{ Params: { name: string } }>(
    '/api/lambda/functions/:name/invoke',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const bodySchema = z.object({ payload: z.unknown().optional() });
      const parsed = bodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Invalid Lambda invocation payload.',
        });
      }

      try {
        const result = await invokeLambdaFunction(
          session.credentials,
          request.params.name,
          parsed.data.payload ?? {},
        );
        return reply.code(200).send({ result });
      } catch (err) {
        return sendAwsError(reply, err, 'lambda:InvokeFunction');
      }
    },
  );

  // ---- Amazon RDS ----
  app.get('/api/rds/resources', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const resources = await listRdsResources(session.credentials);
      return reply.code(200).send(resources);
    } catch (err) {
      return sendAwsError(reply, err, 'rds:DescribeDBInstances');
    }
  });

  app.post<{ Params: { id: string } }>(
    '/api/rds/instances/:id/control',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({ action: z.enum(['start', 'stop']) });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Action must be "start" or "stop".',
        });
      }

      try {
        const result = await controlRdsInstance(
          session.credentials,
          request.params.id,
          parsed.data.action,
        );
        return reply.code(200).send(result);
      } catch (err) {
        return sendAwsError(reply, err, `rds:${parsed.data.action}DBInstance`);
      }
    },
  );

  app.post('/api/rds/instances', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      dbInstanceIdentifier: z
        .string()
        .trim()
        .min(3)
        .max(63)
        .regex(/^[a-z][a-z0-9-]*$/, 'Must start with lowercase letter and contain only lowercase letters, numbers, or hyphens'),
      engine: z.enum(['postgres', 'mysql', 'mariadb']),
      masterUsername: z
        .string()
        .trim()
        .min(3)
        .max(16)
        .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
      masterUserPassword: z.string().min(8).max(41),
      dbName: z.string().trim().optional(),
      publiclyAccessible: z.boolean().default(true),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid RDS configuration',
      });
    }

    try {
      const created = await createFreeTierLabRdsInstance(
        session.credentials,
        parsed.data,
      );
      return reply.code(201).send(created);
    } catch (err) {
      return sendAwsError(reply, err, 'rds:CreateDBInstance');
    }
  });

  // ---- Amazon DynamoDB ----
  app.get('/api/dynamodb/tables', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const tables = await listDynamoTables(session.credentials);
      return reply.code(200).send({ tables });
    } catch (err) {
      return sendAwsError(reply, err, 'dynamodb:ListTables');
    }
  });

  app.post('/api/dynamodb/tables', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      tableName: z.string().trim().min(3).max(255),
      partitionKey: z.string().trim().min(1).max(255),
      partitionKeyType: z.enum(['S', 'N']).default('S'),
      sortKey: z.string().trim().optional().transform((v) => (v ? v : undefined)),
      sortKeyType: z.enum(['S', 'N']).optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid DynamoDB table parameters',
      });
    }

    try {
      const created = await createDynamoLabTable(session.credentials, parsed.data);
      return reply.code(201).send(created);
    } catch (err) {
      return sendAwsError(reply, err, 'dynamodb:CreateTable');
    }
  });

  app.get<{ Params: { name: string } }>(
    '/api/dynamodb/tables/:name/items',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        const items = await scanDynamoTable(
          session.credentials,
          request.params.name,
        );
        return reply.code(200).send({ items });
      } catch (err) {
        return sendAwsError(reply, err, 'dynamodb:Scan');
      }
    },
  );

  app.post<{ Params: { name: string } }>(
    '/api/dynamodb/tables/:name/items',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({ item: z.record(z.unknown()) });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Item must be a JSON object.',
        });
      }

      try {
        await putDynamoItem(session.credentials, request.params.name, parsed.data.item);
        return reply.code(201).send({ saved: true });
      } catch (err) {
        return sendAwsError(reply, err, 'dynamodb:PutItem');
      }
    },
  );

  app.delete<{ Params: { name: string } }>(
    '/api/dynamodb/tables/:name/items',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({ key: z.record(z.unknown()) });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Primary key object is required to delete item.',
        });
      }

      try {
        await deleteDynamoItem(
          session.credentials,
          request.params.name,
          parsed.data.key,
        );
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        return sendAwsError(reply, err, 'dynamodb:DeleteItem');
      }
    },
  );

  // ---- Amazon EC2 ----
  app.get('/api/ec2/instances', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const instances = await listEc2Instances(session.credentials);
      return reply.code(200).send({ instances });
    } catch (err) {
      return sendAwsError(reply, err, 'ec2:DescribeInstances');
    }
  });

  app.post<{ Params: { id: string } }>(
    '/api/ec2/instances/:id/control',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({ action: z.enum(['start', 'stop', 'reboot']) });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Action must be start, stop, or reboot.',
        });
      }

      try {
        const result = await controlEc2Instance(
          session.credentials,
          request.params.id,
          parsed.data.action,
        );
        return reply.code(200).send(result);
      } catch (err) {
        return sendAwsError(reply, err, `ec2:${parsed.data.action}Instances`);
      }
    },
  );

  // ---- SQS & SNS Messaging ----
  app.get('/api/messaging/sqs/queues', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const queues = await listSqsQueues(session.credentials);
      return reply.code(200).send({ queues });
    } catch (err) {
      return sendAwsError(reply, err, 'sqs:ListQueues');
    }
  });

  app.post('/api/messaging/sqs/send', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      queueUrl: z.string().url(),
      messageBody: z.string().min(1),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'Valid queueUrl and non-empty messageBody are required.',
      });
    }

    try {
      const result = await sendSqsMessage(
        session.credentials,
        parsed.data.queueUrl,
        parsed.data.messageBody,
      );
      return reply.code(200).send(result);
    } catch (err) {
      return sendAwsError(reply, err, 'sqs:SendMessage');
    }
  });

  app.post('/api/messaging/sqs/receive', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({ queueUrl: z.string().url() });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'Valid queueUrl is required.',
      });
    }

    try {
      const messages = await receiveSqsMessages(
        session.credentials,
        parsed.data.queueUrl,
      );
      return reply.code(200).send({ messages });
    } catch (err) {
      return sendAwsError(reply, err, 'sqs:ReceiveMessage');
    }
  });

  app.get('/api/messaging/sns/topics', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const topics = await listSnsTopics(session.credentials);
      return reply.code(200).send({ topics });
    } catch (err) {
      return sendAwsError(reply, err, 'sns:ListTopics');
    }
  });

  app.post('/api/messaging/sns/publish', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      topicArn: z.string().min(10),
      subject: z.string().optional(),
      message: z.string().min(1),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'Valid topicArn and message are required.',
      });
    }

    try {
      const result = await publishSnsMessage(
        session.credentials,
        parsed.data.topicArn,
        parsed.data.subject,
        parsed.data.message,
      );
      return reply.code(200).send(result);
    } catch (err) {
      return sendAwsError(reply, err, 'sns:Publish');
    }
  });

  // ---- CloudWatch Logs & IAM ----
  app.get<{ Querystring: { prefix?: string } }>(
    '/api/logs/groups',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        const groups = await listLogGroups(
          session.credentials,
          request.query?.prefix,
        );
        return reply.code(200).send({ groups });
      } catch (err) {
        return sendAwsError(reply, err, 'logs:DescribeLogGroups');
      }
    },
  );

  app.get<{ Querystring: { groupName?: string } }>(
    '/api/logs/events',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const groupName = request.query?.groupName?.trim();
      if (!groupName) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Query parameter "groupName" is required.',
        });
      }

      try {
        const data = await getLatestLogEvents(session.credentials, groupName);
        return reply.code(200).send(data);
      } catch (err) {
        return sendAwsError(reply, err, 'logs:GetLogEvents');
      }
    },
  );

  app.get('/api/iam/summary', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const summary = await getIamSummary(session.credentials, session.identity);
      return reply.code(200).send({ summary });
    } catch (err) {
      return sendAwsError(reply, err, 'iam:GetSummary');
    }
  });

  // ---- Amazon ECR ----
  app.get('/api/ecr/repositories', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const repositories = await listEcrRepositories(session.credentials);
      return reply.code(200).send({ repositories });
    } catch (err) {
      return sendAwsError(reply, err, 'ecr:DescribeRepositories');
    }
  });

  app.post('/api/ecr/repositories', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      repositoryName: z
        .string()
        .trim()
        .min(2)
        .max(256)
        .regex(/^[a-z0-9]+(?:[._/-][a-z0-9]+)*$/, 'Invalid ECR repository name'),
      scanOnPush: z.boolean().optional().default(true),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid ECR repository name.',
      });
    }

    try {
      const repository = await createEcrRepository(
        session.credentials,
        parsed.data.repositoryName,
        parsed.data.scanOnPush,
      );
      return reply.code(201).send({ repository });
    } catch (err) {
      return sendAwsError(reply, err, 'ecr:CreateRepository');
    }
  });

  app.delete<{ Params: { name: string }; Querystring: { force?: string } }>(
    '/api/ecr/repositories/:name',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        await deleteEcrRepository(
          session.credentials,
          request.params.name,
          request.query?.force === 'true',
        );
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        return sendAwsError(reply, err, 'ecr:DeleteRepository');
      }
    },
  );

  app.get<{ Params: { name: string } }>(
    '/api/ecr/repositories/:name/images',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        const images = await listEcrImages(session.credentials, request.params.name);
        return reply.code(200).send({ images });
      } catch (err) {
        return sendAwsError(reply, err, 'ecr:DescribeImages');
      }
    },
  );

  // ---- Amazon EKS ----
  app.get('/api/eks/clusters', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const clusters = await listEksClusters(session.credentials);
      return reply.code(200).send({ clusters });
    } catch (err) {
      return sendAwsError(reply, err, 'eks:ListClusters');
    }
  });

  // ---- Billing, Credits & Active Burn ----
  app.get('/api/billing/credits', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const report = await getCreditsAndBillingReport(
        session.credentials,
        session.identity,
      );
      return reply.code(200).send({ report });
    } catch (err) {
      return sendAwsError(reply, err, 'ce:GetCostAndUsage');
    }
  });
}
