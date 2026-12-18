import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  createLambdaFunction,
  deleteLambdaFunction,
  getLambdaFunctionDetail,
  invokeLambdaFunction,
  listLambdaFunctions,
  updateLambdaCode,
  updateLambdaConfiguration,
} from '../services/lambdaService.js';
import {
  controlRdsInstance,
  createFreeTierLabRdsInstance,
  createRdsSnapshot,
  listRdsResources,
} from '../services/rdsService.js';
import {
  createDynamoLabTable,
  deleteDynamoItem,
  deleteDynamoTable,
  listDynamoTables,
  putDynamoItem,
  queryDynamoTable,
  scanDynamoTable,
} from '../services/dynamodbService.js';
import {
  allocateElasticIp,
  associateElasticIp,
  authorizeSecurityGroupRule,
  controlEc2Instance,
  disassociateElasticIp,
  launchLabEc2Instance,
  listEc2Instances,
  listEc2NetworkingMetadata,
  releaseElasticIp,
  revokeSecurityGroupRule,
} from '../services/ec2Service.js';
import {
  deleteEc2PemKey,
  getDecryptedEc2PemKey,
  listEc2PemKeysForVault,
  upsertEc2PemKey,
} from '../services/ec2PemService.js';
import { isDatabaseConfigured } from '../services/db.js';
import {
  createSnsTopic,
  createSqsQueue,
  deleteSnsTopic,
  deleteSqsMessage,
  deleteSqsQueue,
  listSnsSubscriptions,
  listSnsTopics,
  listSqsQueues,
  publishSnsMessage,
  purgeSqsQueue,
  receiveSqsMessages,
  sendSqsMessage,
  subscribeSnsTopic,
} from '../services/messagingService.js';
import {
  createLogGroup,
  deleteLogGroup,
  filterLogEvents,
  getIamSummary,
  getLatestLogEvents,
  listLogGroups,
  setLogGroupRetention,
} from '../services/observabilityService.js';
import {
  createEcrRepository,
  createEksCluster,
  createEksNodegroup,
  deleteEcrImage,
  deleteEcrRepository,
  deleteEksCluster,
  deleteEksNodegroup,
  getEcrImageScanFindings,
  getEksCreationMetadata,
  installEksAddon,
  listEcrImages,
  listEcrRepositories,
  listEksClusters,
  removeEksAddon,
  scaleEksNodegroup,
  updateEcrRepositorySettings,
  updateEksClusterConfig,
} from '../services/containersService.js';
import { getCreditsAndBillingReport } from '../services/billingService.js';
import {
  deleteJenkinsPipelineForVault,
  listJenkinsPipelinesForVault,
  saveJenkinsPipelineForVault,
} from '../services/jenkinsPipelineService.js';
import { requireAwsSession, sendAwsError } from './authHelper.js';
import type { FastifyReply, FastifyRequest } from 'fastify';

function requireVaultSession(request: FastifyRequest, reply: FastifyReply) {
  const session = requireAwsSession(request, reply);
  if (!session) return null;
  if (!session.vaultId) {
    reply.code(403).send({
      error: 'VaultSessionRequired',
      message: 'This Vault storage feature is only available for saved Vault user sessions (not temporary sessions).',
    });
    return null;
  }
  if (!isDatabaseConfigured()) {
    reply.code(503).send({
      error: 'DatabaseNotConfigured',
      message: 'DATABASE_URL is not configured on the backend.',
    });
    return null;
  }
  return { ...session, vaultId: session.vaultId };
}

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

  app.post('/api/lambda/functions', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      functionName: z
        .string()
        .trim()
        .min(2)
        .max(64)
        .regex(/^[a-zA-Z0-9-_]+$/, 'Function name may contain letters, numbers, - and _'),
      roleArn: z.string().trim().startsWith('arn:aws:iam::', 'Valid IAM execution role ARN is required'),
      runtime: z.enum(['nodejs20.x', 'nodejs22.x', 'python3.12']),
      code: z.string().min(1),
      description: z.string().trim().max(256).optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid Lambda create parameters',
      });
    }

    try {
      const created = await createLambdaFunction(session.credentials, parsed.data);
      return reply.code(201).send(created);
    } catch (err) {
      return sendAwsError(reply, err, 'lambda:CreateFunction');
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

  app.patch<{ Params: { name: string } }>(
    '/api/lambda/functions/:name/config',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({
        memorySize: z.number().int().min(128).max(10240).optional(),
        timeout: z.number().int().min(1).max(900).optional(),
        description: z.string().max(256).optional(),
        envVariables: z.record(z.string()).optional(),
      });

      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: parsed.error.issues[0]?.message ?? 'Invalid Lambda configuration update',
        });
      }

      try {
        const updated = await updateLambdaConfiguration(
          session.credentials,
          request.params.name,
          parsed.data,
        );
        return reply.code(200).send(updated);
      } catch (err) {
        return sendAwsError(reply, err, 'lambda:UpdateFunctionConfiguration');
      }
    },
  );

  app.put<{ Params: { name: string } }>(
    '/api/lambda/functions/:name/code',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({
        code: z.string().min(1),
        filename: z.string().trim().min(1).max(64).optional(),
      });

      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: parsed.error.issues[0]?.message ?? 'Code source string is required',
        });
      }

      try {
        const updated = await updateLambdaCode(
          session.credentials,
          request.params.name,
          parsed.data.code,
          parsed.data.filename,
        );
        return reply.code(200).send(updated);
      } catch (err) {
        return sendAwsError(reply, err, 'lambda:UpdateFunctionCode');
      }
    },
  );

  app.delete<{ Params: { name: string } }>(
    '/api/lambda/functions/:name',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        await deleteLambdaFunction(session.credentials, request.params.name);
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        return sendAwsError(reply, err, 'lambda:DeleteFunction');
      }
    },
  );

  app.post<{ Params: { name: string } }>(
    '/api/lambda/functions/:name/invoke',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const bodySchema = z.object({
        payload: z.unknown().optional(),
        invocationType: z
          .enum(['RequestResponse', 'Event', 'DryRun'])
          .optional()
          .default('RequestResponse'),
      });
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
          parsed.data.invocationType,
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

      const schema = z.object({ action: z.enum(['start', 'stop', 'reboot', 'delete']) });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Action must be "start", "stop", "reboot", or "delete".',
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

  app.post<{ Params: { id: string } }>(
    '/api/rds/instances/:id/snapshots',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({
        snapshotIdentifier: z
          .string()
          .trim()
          .min(3)
          .max(63)
          .regex(/^[a-z][a-z0-9-]*$/, 'Snapshot identifier must start with lowercase letter'),
      });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: parsed.error.issues[0]?.message ?? 'Invalid snapshot identifier',
        });
      }

      try {
        const snapshot = await createRdsSnapshot(
          session.credentials,
          request.params.id,
          parsed.data.snapshotIdentifier,
        );
        return reply.code(201).send({ snapshot });
      } catch (err) {
        return sendAwsError(reply, err, 'rds:CreateDBSnapshot');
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
        .regex(
          /^[a-z][a-z0-9-]*$/,
          'Must start with lowercase letter and contain only lowercase letters, numbers, or hyphens',
        ),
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

  app.delete<{ Params: { name: string } }>(
    '/api/dynamodb/tables/:name',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        await deleteDynamoTable(session.credentials, request.params.name);
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        return sendAwsError(reply, err, 'dynamodb:DeleteTable');
      }
    },
  );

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
    '/api/dynamodb/tables/:name/query',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({
        partitionKeyName: z.string().trim().min(1),
        partitionKeyValue: z.union([z.string(), z.number()]),
        sortKeyName: z.string().trim().optional(),
        sortKeyValue: z.union([z.string(), z.number()]).optional(),
      });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: parsed.error.issues[0]?.message ?? 'Invalid Query parameters.',
        });
      }

      try {
        const items = await queryDynamoTable(
          session.credentials,
          request.params.name,
          parsed.data,
        );
        return reply.code(200).send({ items });
      } catch (err) {
        return sendAwsError(reply, err, 'dynamodb:Query');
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

  app.get('/api/ec2/metadata', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const metadata = await listEc2NetworkingMetadata(session.credentials);
      return reply.code(200).send(metadata);
    } catch (err) {
      return sendAwsError(reply, err, 'ec2:DescribeSecurityGroups');
    }
  });

  app.post('/api/ec2/instances', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      name: z.string().trim().min(2).max(64),
      instanceType: z.enum(['t2.micro', 't3.micro', 't3.small']),
      keyName: z.string().trim().optional().transform((v) => (v ? v : undefined)),
      securityGroupId: z.string().trim().optional().transform((v) => (v ? v : undefined)),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid EC2 launch configuration',
      });
    }

    try {
      const launched = await launchLabEc2Instance(session.credentials, parsed.data);
      return reply.code(201).send(launched);
    } catch (err) {
      return sendAwsError(reply, err, 'ec2:RunInstances');
    }
  });

  app.post<{ Params: { id: string } }>(
    '/api/ec2/instances/:id/control',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({
        action: z.enum(['start', 'stop', 'reboot', 'terminate']),
      });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Action must be start, stop, reboot, or terminate.',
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

  const sgRuleSchema = z
    .object({
      direction: z.enum(['inbound', 'outbound']),
      protocol: z.string().trim().min(1).max(16),
      fromPort: z.number().int().min(-1).max(65535).optional(),
      toPort: z.number().int().min(-1).max(65535).optional(),
      cidrIp: z.string().trim().optional(),
      ipv6Cidr: z.string().trim().optional(),
      referencedGroupId: z.string().trim().optional(),
      description: z.string().trim().max(255).optional(),
    })
    .refine(
      (data) =>
        Boolean(
          data.cidrIp?.trim() ||
            data.ipv6Cidr?.trim() ||
            data.referencedGroupId?.trim(),
        ),
      {
        message: 'Specify an IPv4 CIDR (e.g. 0.0.0.0/0), IPv6 CIDR, or Security Group ID.',
      },
    );

  app.post<{ Params: { groupId: string } }>(
    '/api/ec2/security-groups/:groupId/rules',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const parsed = sgRuleSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: parsed.error.issues[0]?.message ?? 'Invalid Security Group rule parameters.',
        });
      }

      try {
        await authorizeSecurityGroupRule(
          session.credentials,
          request.params.groupId,
          parsed.data,
        );
        return reply.code(201).send({ added: true });
      } catch (err) {
        return sendAwsError(
          reply,
          err,
          parsed.data.direction === 'inbound'
            ? 'ec2:AuthorizeSecurityGroupIngress'
            : 'ec2:AuthorizeSecurityGroupEgress',
        );
      }
    },
  );

  app.delete<{ Params: { groupId: string } }>(
    '/api/ec2/security-groups/:groupId/rules',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const parsed = sgRuleSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: parsed.error.issues[0]?.message ?? 'Invalid Security Group rule parameters.',
        });
      }

      try {
        await revokeSecurityGroupRule(
          session.credentials,
          request.params.groupId,
          parsed.data,
        );
        return reply.code(200).send({ removed: true });
      } catch (err) {
        return sendAwsError(
          reply,
          err,
          parsed.data.direction === 'inbound'
            ? 'ec2:RevokeSecurityGroupIngress'
            : 'ec2:RevokeSecurityGroupEgress',
        );
      }
    },
  );

  // ---- EC2 Elastic IPs ----
  app.post('/api/ec2/elastic-ips', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({ name: z.string().trim().max(128).optional() });
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'Invalid Elastic IP request payload.',
      });
    }

    try {
      const elasticIp = await allocateElasticIp(session.credentials, parsed.data.name);
      return reply.code(201).send({ elasticIp });
    } catch (err) {
      return sendAwsError(reply, err, 'ec2:AllocateAddress');
    }
  });

  app.post<{ Params: { allocationId: string } }>(
    '/api/ec2/elastic-ips/:allocationId/associate',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({ instanceId: z.string().trim().min(5) });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Valid instanceId is required to associate Elastic IP.',
        });
      }

      try {
        const result = await associateElasticIp(session.credentials, {
          allocationId: request.params.allocationId,
          instanceId: parsed.data.instanceId,
        });
        return reply.code(200).send(result);
      } catch (err) {
        return sendAwsError(reply, err, 'ec2:AssociateAddress');
      }
    },
  );

  app.post('/api/ec2/elastic-ips/disassociate', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({ associationId: z.string().trim().min(5) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'Valid associationId is required.',
      });
    }

    try {
      await disassociateElasticIp(session.credentials, parsed.data.associationId);
      return reply.code(200).send({ disassociated: true });
    } catch (err) {
      return sendAwsError(reply, err, 'ec2:DisassociateAddress');
    }
  });

  app.delete<{ Params: { allocationId: string } }>(
    '/api/ec2/elastic-ips/:allocationId',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        await releaseElasticIp(session.credentials, request.params.allocationId);
        return reply.code(200).send({ released: true });
      } catch (err) {
        return sendAwsError(reply, err, 'ec2:ReleaseAddress');
      }
    },
  );

  // ---- EC2 Vault-Only Encrypted .pem Key Storage ----
  app.get('/api/ec2/pem-keys', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    if (!session.vaultId) {
      return reply.code(403).send({
        error: 'VaultSessionRequired',
        message: 'Encrypted .pem key storage is only available for saved Vault user sessions (not temporary sessions).',
      });
    }
    if (!isDatabaseConfigured()) {
      return reply.code(503).send({
        error: 'DatabaseNotConfigured',
        message: 'DATABASE_URL is not configured on the backend.',
      });
    }

    try {
      const keys = await listEc2PemKeysForVault(session.vaultId);
      return reply.code(200).send({ keys });
    } catch (err) {
      request.log.error(err, 'Failed to list EC2 PEM keys');
      return reply.code(500).send({
        error: 'PemListFailed',
        message: err instanceof Error ? err.message : 'Failed to list stored .pem keys.',
      });
    }
  });

  app.post('/api/ec2/pem-keys', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    if (!session.vaultId) {
      return reply.code(403).send({
        error: 'VaultSessionRequired',
        message: 'Encrypted .pem key storage is only available for saved Vault user sessions (not temporary sessions).',
      });
    }
    if (!isDatabaseConfigured()) {
      return reply.code(503).send({
        error: 'DatabaseNotConfigured',
        message: 'DATABASE_URL is not configured on the backend.',
      });
    }

    const schema = z.object({
      scopeType: z.enum(['instance_id', 'key_name']),
      scopeValue: z.string().trim().min(1).max(255),
      fileName: z.string().trim().min(1).max(160),
      keyLabel: z.string().trim().max(160).optional(),
      pemContent: z
        .string()
        .min(20, 'PEM file content is too short')
        .max(65_536, 'PEM file exceeds 64 KB size limit')
        .refine(
          (val) => val.includes('PRIVATE KEY') || val.includes('-----BEGIN'),
          'File must contain a valid PEM private key block (-----BEGIN ... PRIVATE KEY-----).',
        ),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid .pem key payload.',
      });
    }

    try {
      const saved = await upsertEc2PemKey({
        vaultId: session.vaultId,
        scopeType: parsed.data.scopeType,
        scopeValue: parsed.data.scopeValue,
        fileName: parsed.data.fileName,
        keyLabel: parsed.data.keyLabel,
        pemContent: parsed.data.pemContent,
      });
      return reply.code(201).send({ key: saved });
    } catch (err) {
      request.log.error(err, 'Failed to store encrypted EC2 PEM key');
      return reply.code(500).send({
        error: 'PemSaveFailed',
        message: err instanceof Error ? err.message : 'Failed to store .pem key.',
      });
    }
  });

  app.get<{ Params: { id: string } }>(
    '/api/ec2/pem-keys/:id/download',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      if (!session.vaultId) {
        return reply.code(403).send({
          error: 'VaultSessionRequired',
          message: 'Encrypted .pem key download is only available for saved Vault user sessions.',
        });
      }
      if (!isDatabaseConfigured()) {
        return reply.code(503).send({
          error: 'DatabaseNotConfigured',
          message: 'DATABASE_URL is not configured on the backend.',
        });
      }

      try {
        const result = await getDecryptedEc2PemKey({
          vaultId: session.vaultId,
          pemId: request.params.id,
        });
        return reply.code(200).send(result);
      } catch (err) {
        return reply.code(404).send({
          error: 'PemNotFound',
          message: err instanceof Error ? err.message : 'Stored .pem key not found.',
        });
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/ec2/pem-keys/:id',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      if (!session.vaultId) {
        return reply.code(403).send({
          error: 'VaultSessionRequired',
          message: 'Encrypted .pem key deletion is only available for saved Vault user sessions.',
        });
      }
      if (!isDatabaseConfigured()) {
        return reply.code(503).send({
          error: 'DatabaseNotConfigured',
          message: 'DATABASE_URL is not configured on the backend.',
        });
      }

      try {
        const deleted = await deleteEc2PemKey({
          vaultId: session.vaultId,
          pemId: request.params.id,
        });
        if (!deleted) {
          return reply.code(404).send({
            error: 'PemNotFound',
            message: 'Stored .pem key not found.',
          });
        }
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        request.log.error(err, 'Failed to delete EC2 PEM key');
        return reply.code(500).send({
          error: 'PemDeleteFailed',
          message: err instanceof Error ? err.message : 'Failed to delete .pem key.',
        });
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

  app.post('/api/messaging/sqs/queues', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      queueName: z
        .string()
        .trim()
        .min(2)
        .max(80)
        .regex(/^[a-zA-Z0-9_-]+(\.fifo)?$/, 'Invalid SQS queue name'),
      fifo: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid queue name',
      });
    }

    try {
      const queue = await createSqsQueue(
        session.credentials,
        parsed.data.queueName,
        parsed.data.fifo,
      );
      return reply.code(201).send(queue);
    } catch (err) {
      return sendAwsError(reply, err, 'sqs:CreateQueue');
    }
  });

  app.delete<{ Querystring: { queueUrl?: string } }>(
    '/api/messaging/sqs/queues',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const queueUrl = request.query?.queueUrl?.trim();
      if (!queueUrl) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Query parameter "queueUrl" is required.',
        });
      }

      try {
        await deleteSqsQueue(session.credentials, queueUrl);
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        return sendAwsError(reply, err, 'sqs:DeleteQueue');
      }
    },
  );

  app.post('/api/messaging/sqs/purge', async (request, reply) => {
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
      await purgeSqsQueue(session.credentials, parsed.data.queueUrl);
      return reply.code(200).send({ purged: true });
    } catch (err) {
      return sendAwsError(reply, err, 'sqs:PurgeQueue');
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

  app.post('/api/messaging/sqs/delete-message', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      queueUrl: z.string().url(),
      receiptHandle: z.string().min(1),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'Valid queueUrl and receiptHandle are required.',
      });
    }

    try {
      await deleteSqsMessage(
        session.credentials,
        parsed.data.queueUrl,
        parsed.data.receiptHandle,
      );
      return reply.code(200).send({ deleted: true });
    } catch (err) {
      return sendAwsError(reply, err, 'sqs:DeleteMessage');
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

  app.post('/api/messaging/sns/topics', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      name: z
        .string()
        .trim()
        .min(2)
        .max(256)
        .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid SNS topic name'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid SNS topic name',
      });
    }

    try {
      const topic = await createSnsTopic(session.credentials, parsed.data.name);
      return reply.code(201).send({ topic });
    } catch (err) {
      return sendAwsError(reply, err, 'sns:CreateTopic');
    }
  });

  app.delete<{ Querystring: { topicArn?: string } }>(
    '/api/messaging/sns/topics',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const topicArn = request.query?.topicArn?.trim();
      if (!topicArn) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Query parameter "topicArn" is required.',
        });
      }

      try {
        await deleteSnsTopic(session.credentials, topicArn);
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        return sendAwsError(reply, err, 'sns:DeleteTopic');
      }
    },
  );

  app.get<{ Querystring: { topicArn?: string } }>(
    '/api/messaging/sns/subscriptions',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const topicArn = request.query?.topicArn?.trim();
      if (!topicArn) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Query parameter "topicArn" is required.',
        });
      }

      try {
        const subscriptions = await listSnsSubscriptions(
          session.credentials,
          topicArn,
        );
        return reply.code(200).send({ subscriptions });
      } catch (err) {
        return sendAwsError(reply, err, 'sns:ListSubscriptionsByTopic');
      }
    },
  );

  app.post('/api/messaging/sns/subscribe', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      topicArn: z.string().min(10),
      protocol: z.enum(['email', 'sqs', 'https', 'lambda']),
      endpoint: z.string().trim().min(3),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'Valid topicArn, protocol, and endpoint are required.',
      });
    }

    try {
      const res = await subscribeSnsTopic(
        session.credentials,
        parsed.data.topicArn,
        parsed.data.protocol,
        parsed.data.endpoint,
      );
      return reply.code(201).send(res);
    } catch (err) {
      return sendAwsError(reply, err, 'sns:Subscribe');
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

  app.post('/api/logs/groups', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({ logGroupName: z.string().trim().min(2).max(512) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'Valid logGroupName is required.',
      });
    }

    try {
      await createLogGroup(session.credentials, parsed.data.logGroupName);
      return reply.code(201).send({ created: true });
    } catch (err) {
      return sendAwsError(reply, err, 'logs:CreateLogGroup');
    }
  });

  app.delete<{ Querystring: { groupName?: string } }>(
    '/api/logs/groups',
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
        await deleteLogGroup(session.credentials, groupName);
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        return sendAwsError(reply, err, 'logs:DeleteLogGroup');
      }
    },
  );

  app.put('/api/logs/retention', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      groupName: z.string().trim().min(1),
      retentionInDays: z.number().int().nullable(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'groupName and retentionInDays (or null) are required.',
      });
    }

    try {
      await setLogGroupRetention(
        session.credentials,
        parsed.data.groupName,
        parsed.data.retentionInDays,
      );
      return reply.code(200).send({ updated: true });
    } catch (err) {
      return sendAwsError(reply, err, 'logs:PutRetentionPolicy');
    }
  });

  app.get<{ Querystring: { groupName?: string; streamName?: string } }>(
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
        const data = await getLatestLogEvents(
          session.credentials,
          groupName,
          request.query?.streamName?.trim(),
        );
        return reply.code(200).send(data);
      } catch (err) {
        return sendAwsError(reply, err, 'logs:GetLogEvents');
      }
    },
  );

  app.get<{ Querystring: { groupName?: string; pattern?: string } }>(
    '/api/logs/filter',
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
        const data = await filterLogEvents(
          session.credentials,
          groupName,
          request.query?.pattern ?? '',
        );
        return reply.code(200).send(data);
      } catch (err) {
        return sendAwsError(reply, err, 'logs:FilterLogEvents');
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

  app.patch<{ Params: { name: string } }>(
    '/api/ecr/repositories/:name/settings',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({
        scanOnPush: z.boolean().optional(),
        imageTagMutability: z.enum(['MUTABLE', 'IMMUTABLE']).optional(),
      });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Invalid ECR repository settings payload.',
        });
      }

      try {
        await updateEcrRepositorySettings(
          session.credentials,
          request.params.name,
          parsed.data,
        );
        return reply.code(200).send({ updated: true });
      } catch (err) {
        return sendAwsError(reply, err, 'ecr:PutImageScanningConfiguration');
      }
    },
  );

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

  app.delete<{ Params: { name: string }; Querystring: { digest?: string } }>(
    '/api/ecr/repositories/:name/images',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const digest = request.query?.digest?.trim();
      if (!digest) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Query parameter "digest" is required.',
        });
      }

      try {
        await deleteEcrImage(session.credentials, request.params.name, digest);
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        return sendAwsError(reply, err, 'ecr:BatchDeleteImage');
      }
    },
  );

  app.get<{ Params: { name: string }; Querystring: { digest?: string } }>(
    '/api/ecr/repositories/:name/scan-findings',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const digest = request.query?.digest?.trim();
      if (!digest) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Query parameter "digest" is required.',
        });
      }

      try {
        const scan = await getEcrImageScanFindings(
          session.credentials,
          request.params.name,
          digest,
        );
        return reply.code(200).send({ scan });
      } catch (err) {
        return sendAwsError(reply, err, 'ecr:DescribeImageScanFindings');
      }
    },
  );

  // ---- Amazon EKS ----
  app.get('/api/eks/metadata', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const metadata = await getEksCreationMetadata(session.credentials);
      return reply.code(200).send(metadata);
    } catch (err) {
      return sendAwsError(reply, err, 'eks:GetMetadata');
    }
  });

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

  app.post('/api/eks/clusters', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const schema = z.object({
      name: z
        .string()
        .trim()
        .min(2)
        .max(100)
        .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, 'Invalid EKS cluster name'),
      version: z.string().trim().default('1.31'),
      roleArn: z.string().trim().startsWith('arn:aws:iam::', 'Valid EKS Cluster IAM Role ARN required'),
      subnetIds: z.array(z.string().trim().min(5)).min(2, 'Select at least 2 VPC subnets across AZs'),
      endpointPublicAccess: z.boolean().default(true),
      endpointPrivateAccess: z.boolean().default(false),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid EKS cluster configuration.',
      });
    }

    try {
      const created = await createEksCluster(session.credentials, parsed.data);
      return reply.code(201).send(created);
    } catch (err) {
      return sendAwsError(reply, err, 'eks:CreateCluster');
    }
  });

  app.delete<{ Params: { name: string } }>(
    '/api/eks/clusters/:name',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        const res = await deleteEksCluster(session.credentials, request.params.name);
        return reply.code(200).send(res);
      } catch (err) {
        return sendAwsError(reply, err, 'eks:DeleteCluster');
      }
    },
  );

  app.patch<{ Params: { name: string } }>(
    '/api/eks/clusters/:name/config',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({
        version: z.string().trim().optional(),
        endpointPublicAccess: z.boolean().optional(),
        endpointPrivateAccess: z.boolean().optional(),
        enableControlPlaneLogging: z.boolean().optional(),
      });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Invalid cluster update payload.',
        });
      }

      try {
        const res = await updateEksClusterConfig(session.credentials, {
          name: request.params.name,
          ...parsed.data,
        });
        return reply.code(200).send(res);
      } catch (err) {
        return sendAwsError(reply, err, 'eks:UpdateClusterConfig');
      }
    },
  );

  app.post<{ Params: { name: string } }>(
    '/api/eks/clusters/:name/nodegroups',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({
        nodegroupName: z
          .string()
          .trim()
          .min(2)
          .max(63)
          .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, 'Invalid nodegroup name'),
        nodeRole: z.string().trim().startsWith('arn:aws:iam::', 'Valid Node IAM Role ARN required'),
        subnetIds: z.array(z.string().trim().min(5)).min(1),
        instanceType: z.string().trim().default('t3.small'),
        capacityType: z.enum(['ON_DEMAND', 'SPOT']).default('ON_DEMAND'),
        minSize: z.number().int().min(0).max(50),
        desiredSize: z.number().int().min(0).max(50),
        maxSize: z.number().int().min(1).max(100),
      });

      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: parsed.error.issues[0]?.message ?? 'Invalid nodegroup configuration.',
        });
      }

      try {
        const created = await createEksNodegroup(session.credentials, {
          clusterName: request.params.name,
          ...parsed.data,
        });
        return reply.code(201).send(created);
      } catch (err) {
        return sendAwsError(reply, err, 'eks:CreateNodegroup');
      }
    },
  );

  app.delete<{ Params: { name: string; nodegroup: string } }>(
    '/api/eks/clusters/:name/nodegroups/:nodegroup',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        const res = await deleteEksNodegroup(
          session.credentials,
          request.params.name,
          request.params.nodegroup,
        );
        return reply.code(200).send(res);
      } catch (err) {
        return sendAwsError(reply, err, 'eks:DeleteNodegroup');
      }
    },
  );

  app.patch<{ Params: { name: string; nodegroup: string } }>(
    '/api/eks/clusters/:name/nodegroups/:nodegroup/scale',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({
        minSize: z.number().int().min(0).max(50),
        desiredSize: z.number().int().min(0).max(50),
        maxSize: z.number().int().min(1).max(100),
      });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Valid minSize, desiredSize, and maxSize are required.',
        });
      }

      try {
        const res = await scaleEksNodegroup(session.credentials, {
          clusterName: request.params.name,
          nodegroupName: request.params.nodegroup,
          ...parsed.data,
        });
        return reply.code(200).send(res);
      } catch (err) {
        return sendAwsError(reply, err, 'eks:UpdateNodegroupConfig');
      }
    },
  );

  app.post<{ Params: { name: string } }>(
    '/api/eks/clusters/:name/addons',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const schema = z.object({ addonName: z.string().trim().min(2).max(64) });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Valid addonName is required.',
        });
      }

      try {
        const res = await installEksAddon(
          session.credentials,
          request.params.name,
          parsed.data.addonName,
        );
        return reply.code(201).send(res);
      } catch (err) {
        return sendAwsError(reply, err, 'eks:CreateAddon');
      }
    },
  );

  app.delete<{ Params: { name: string; addon: string } }>(
    '/api/eks/clusters/:name/addons/:addon',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      try {
        await removeEksAddon(
          session.credentials,
          request.params.name,
          request.params.addon,
        );
        return reply.code(200).send({ removed: true });
      } catch (err) {
        return sendAwsError(reply, err, 'eks:DeleteAddon');
      }
    },
  );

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

  // ---- Jenkins Pipelines Vault (Vault Users Only) ----
  app.get('/api/jenkins/pipelines', async (request, reply) => {
    const session = requireVaultSession(request, reply);
    if (!session) return;

    try {
      const pipelines = await listJenkinsPipelinesForVault(session.vaultId);
      return reply.code(200).send({ pipelines });
    } catch (err) {
      request.log.error(err, 'Failed to list Jenkins pipelines');
      return reply.code(500).send({
        error: 'JenkinsListFailed',
        message: err instanceof Error ? err.message : 'Failed to list stored Jenkins pipelines.',
      });
    }
  });

  app.post('/api/jenkins/pipelines', async (request, reply) => {
    const session = requireVaultSession(request, reply);
    if (!session) return;

    const schema = z.object({
      id: z.string().uuid().optional(),
      pipelineName: z.string().trim().min(2).max(120),
      repoUrl: z.string().trim().max(500).optional(),
      branch: z.string().trim().min(1).max(100).optional().default('main'),
      notes: z.string().trim().max(1000).optional(),
      scriptContent: z.string().min(10, 'Pipeline script cannot be empty').max(200_000),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid Jenkins pipeline payload.',
      });
    }

    try {
      const pipeline = await saveJenkinsPipelineForVault({
        vaultId: session.vaultId,
        ...parsed.data,
      });
      return reply.code(parsed.data.id ? 200 : 201).send({ pipeline });
    } catch (err) {
      request.log.error(err, 'Failed to save Jenkins pipeline');
      return reply.code(500).send({
        error: 'JenkinsSaveFailed',
        message: err instanceof Error ? err.message : 'Failed to save Jenkins pipeline.',
      });
    }
  });

  app.delete<{ Params: { id: string } }>(
    '/api/jenkins/pipelines/:id',
    async (request, reply) => {
      const session = requireVaultSession(request, reply);
      if (!session) return;

      try {
        const deleted = await deleteJenkinsPipelineForVault({
          vaultId: session.vaultId,
          pipelineId: request.params.id,
        });
        if (!deleted) {
          return reply.code(404).send({
            error: 'JenkinsNotFound',
            message: 'Stored Jenkins pipeline not found.',
          });
        }
        return reply.code(200).send({ deleted: true });
      } catch (err) {
        request.log.error(err, 'Failed to delete Jenkins pipeline');
        return reply.code(500).send({
          error: 'JenkinsDeleteFailed',
          message: err instanceof Error ? err.message : 'Failed to delete Jenkins pipeline.',
        });
      }
    },
  );
}
