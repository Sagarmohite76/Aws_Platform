import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { S3Client, ListBucketsCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { LambdaClient, ListFunctionsCommand } from '@aws-sdk/client-lambda';
import { RDSClient, DescribeDBInstancesCommand } from '@aws-sdk/client-rds';
import { DynamoDBClient, ListTablesCommand } from '@aws-sdk/client-dynamodb';
import { EC2Client, DescribeInstancesCommand } from '@aws-sdk/client-ec2';
import { ECRClient, DescribeRepositoriesCommand } from '@aws-sdk/client-ecr';
import { EKSClient, ListClustersCommand } from '@aws-sdk/client-eks';
import { CostExplorerClient, GetCostAndUsageCommand } from '@aws-sdk/client-cost-explorer';
import { SQSClient, ListQueuesCommand } from '@aws-sdk/client-sqs';
import { SNSClient, ListTopicsCommand } from '@aws-sdk/client-sns';
import { CloudWatchLogsClient, DescribeLogGroupsCommand } from '@aws-sdk/client-cloudwatch-logs';
import { IAMClient, ListAttachedUserPoliciesCommand } from '@aws-sdk/client-iam';
import { buildAwsClientConfig, formatAwsError } from './awsClientFactory.js';
import type {
  AwsCallerIdentity,
  AwsCredentialsInput,
  AwsVerifyResult,
  ServiceProbeResult,
} from '../types/aws.js';

async function runProbe(
  service: ServiceProbeResult['service'],
  label: string,
  fn: () => Promise<{ message: string; resourceCount?: number }>,
): Promise<ServiceProbeResult> {
  const start = Date.now();
  try {
    const res = await fn();
    return {
      service,
      label,
      status: 'accessible',
      message: res.message,
      resourceCount: res.resourceCount,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    const formatted = formatAwsError(err, label);
    return {
      service,
      label,
      status: formatted.isAccessDenied ? 'denied' : 'error',
      message: formatted.message,
      durationMs: Date.now() - start,
    };
  }
}

export async function verifyAwsCredentials(
  credentials: AwsCredentialsInput,
): Promise<Omit<AwsVerifyResult, 'verificationToken'>> {
  const baseConfig = buildAwsClientConfig(credentials);
  const probes: ServiceProbeResult[] = [];

  // 1. STS GetCallerIdentity - canonical AWS credential verification
  const stsStart = Date.now();
  let identity: AwsCallerIdentity | undefined;
  try {
    const sts = new STSClient(baseConfig);
    const caller = await sts.send(new GetCallerIdentityCommand({}));
    identity = {
      accountId: caller.Account ?? 'Unknown',
      arn: caller.Arn ?? 'Unknown',
      userId: caller.UserId ?? 'Unknown',
    };
    probes.push({
      service: 'sts',
      label: 'AWS STS Identity (GetCallerIdentity)',
      status: 'accessible',
      message: `Authenticated as ${identity.arn} (Account ${identity.accountId}).`,
      durationMs: Date.now() - stsStart,
    });
  } catch (err) {
    const formatted = formatAwsError(err, 'AWS STS');
    probes.push({
      service: 'sts',
      label: 'AWS STS Identity (GetCallerIdentity)',
      status: formatted.isAccessDenied ? 'denied' : 'error',
      message: formatted.message,
      durationMs: Date.now() - stsStart,
    });

    return {
      success: false,
      summary: formatted.message,
      region: credentials.region,
      endpoint: credentials.endpoint,
      probes,
    };
  }

  // 2. Parallel non-destructive probes across AWS services
  const s3Client = new S3Client({
    ...baseConfig,
    forcePathStyle: Boolean(credentials.forcePathStyle),
  });
  const lambdaClient = new LambdaClient(baseConfig);
  const rdsClient = new RDSClient(baseConfig);
  const dynamoClient = new DynamoDBClient(baseConfig);
  const ec2Client = new EC2Client(baseConfig);
  const ecrClient = new ECRClient(baseConfig);
  const eksClient = new EKSClient(baseConfig);
  const ceClient = new CostExplorerClient({ ...baseConfig, region: 'us-east-1' });
  const sqsClient = new SQSClient(baseConfig);
  const snsClient = new SNSClient(baseConfig);
  const logsClient = new CloudWatchLogsClient(baseConfig);
  const iamClient = new IAMClient(baseConfig);

  const iamUserName = identity.arn.includes(':user/')
    ? identity.arn.split(':user/').pop()?.split('/').pop()
    : undefined;

  const serviceProbes = await Promise.all([
    runProbe('s3', 'Amazon S3', async () => {
      if (credentials.defaultBucket) {
        await s3Client.send(new HeadBucketCommand({ Bucket: credentials.defaultBucket }));
        return { message: `Bucket "${credentials.defaultBucket}" is reachable.` };
      }
      const res = await s3Client.send(new ListBucketsCommand({}));
      const count = res.Buckets?.length ?? 0;
      return {
        message: `S3 accessible (${count} bucket${count === 1 ? '' : 's'} visible).`,
        resourceCount: count,
      };
    }),
    runProbe('lambda', 'AWS Lambda', async () => {
      const res = await lambdaClient.send(new ListFunctionsCommand({ MaxItems: 50 }));
      const count = res.Functions?.length ?? 0;
      return {
        message: `Lambda accessible (${count} function${count === 1 ? '' : 's'} in ${credentials.region}).`,
        resourceCount: count,
      };
    }),
    runProbe('rds', 'Amazon RDS', async () => {
      const res = await rdsClient.send(new DescribeDBInstancesCommand({ MaxRecords: 20 }));
      const count = res.DBInstances?.length ?? 0;
      return {
        message: `RDS accessible (${count} DB instance${count === 1 ? '' : 's'} in ${credentials.region}).`,
        resourceCount: count,
      };
    }),
    runProbe('dynamodb', 'Amazon DynamoDB', async () => {
      const res = await dynamoClient.send(new ListTablesCommand({ Limit: 50 }));
      const count = res.TableNames?.length ?? 0;
      return {
        message: `DynamoDB accessible (${count} table${count === 1 ? '' : 's'} in ${credentials.region}).`,
        resourceCount: count,
      };
    }),
    runProbe('ec2', 'Amazon EC2', async () => {
      const res = await ec2Client.send(new DescribeInstancesCommand({ MaxResults: 20 }));
      const count =
        res.Reservations?.reduce((acc, r) => acc + (r.Instances?.length ?? 0), 0) ?? 0;
      return {
        message: `EC2 accessible (${count} instance${count === 1 ? '' : 's'} in ${credentials.region}).`,
        resourceCount: count,
      };
    }),
    runProbe('ecr', 'Amazon ECR', async () => {
      const res = await ecrClient.send(new DescribeRepositoriesCommand({ maxResults: 50 }));
      const count = res.repositories?.length ?? 0;
      return {
        message: `ECR accessible (${count} repositor${count === 1 ? 'y' : 'ies'} in ${credentials.region}).`,
        resourceCount: count,
      };
    }),
    runProbe('eks', 'Amazon EKS', async () => {
      const res = await eksClient.send(new ListClustersCommand({ maxResults: 25 }));
      const count = res.clusters?.length ?? 0;
      return {
        message: `EKS accessible (${count} cluster${count === 1 ? '' : 's'} in ${credentials.region}).`,
        resourceCount: count,
      };
    }),
    runProbe('billing', 'Cost Explorer & Credits', async () => {
      const now = new Date();
      const start = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
      const end = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
      )
        .toISOString()
        .slice(0, 10);
      await ceClient.send(
        new GetCostAndUsageCommand({
          TimePeriod: { Start: start, End: end },
          Granularity: 'MONTHLY',
          Metrics: ['UnblendedCost'],
        }),
      );
      return { message: 'Cost Explorer MTD billing & credit metrics accessible.' };
    }),
    runProbe('sqs', 'Amazon SQS', async () => {
      const res = await sqsClient.send(new ListQueuesCommand({ MaxResults: 50 }));
      const count = res.QueueUrls?.length ?? 0;
      return {
        message: `SQS accessible (${count} queue${count === 1 ? '' : 's'} in ${credentials.region}).`,
        resourceCount: count,
      };
    }),
    runProbe('sns', 'Amazon SNS', async () => {
      const res = await snsClient.send(new ListTopicsCommand({}));
      const count = res.Topics?.length ?? 0;
      return {
        message: `SNS accessible (${count} topic${count === 1 ? '' : 's'} in ${credentials.region}).`,
        resourceCount: count,
      };
    }),
    runProbe('logs', 'CloudWatch Logs', async () => {
      const res = await logsClient.send(new DescribeLogGroupsCommand({ limit: 20 }));
      const count = res.logGroups?.length ?? 0;
      return {
        message: `CloudWatch Logs accessible (${count} log group${count === 1 ? '' : 's'}).`,
        resourceCount: count,
      };
    }),
    runProbe('iam', 'AWS IAM', async () => {
      if (!iamUserName) {
        return { message: `Session authenticated via ${identity?.arn.split(':')[5] ?? 'role'}.` };
      }
      const res = await iamClient.send(
        new ListAttachedUserPoliciesCommand({ UserName: iamUserName }),
      );
      const count = res.AttachedPolicies?.length ?? 0;
      return {
        message: `IAM readable (${count} attached user polic${count === 1 ? 'y' : 'ies'}).`,
        resourceCount: count,
      };
    }),
  ]);

  probes.push(...serviceProbes);

  const accessibleCount = serviceProbes.filter((p) => p.status === 'accessible').length;
  return {
    success: true,
    summary: `Credentials verified for AWS Account ${identity.accountId}. ${accessibleCount} of ${serviceProbes.length} services responded with active permissions in ${credentials.region}.`,
    identity,
    region: credentials.region,
    endpoint: credentials.endpoint,
    probes,
  };
}
