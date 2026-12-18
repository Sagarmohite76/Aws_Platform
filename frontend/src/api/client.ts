import type {
  AwsCredentialsForm,
  AwsSessionInfo,
  AwsVerifyResult,
  CreditsAndBillingReport,
  DynamoTableSummary,
  Ec2ElasticIpSummary,
  Ec2InstanceSummary,
  Ec2KeyPairSummary,
  Ec2PemKeyMetadata,
  Ec2SecurityGroupSummary,
  EcrImageSummary,
  EcrRepositorySummary,
  EcrScanSummary,
  EksClusterSummary,
  EksCreationMetadata,
  IamSummary,
  JenkinsPipelineItem,
  LambdaFunctionDetail,
  LambdaFunctionSummary,
  LambdaInvokeResult,
  LogEventEntry,
  LogGroupSummary,
  LogStreamSummary,
  RdsClusterSummary,
  RdsInstanceSummary,
  RdsSnapshotSummary,
  S3BucketSettings,
  S3BucketSummary,
  S3BucketTestResult,
  SnsSubscriptionSummary,
  SnsTopicSummary,
  SqsMessageItem,
  SqsQueueSummary,
  StoredImageItem,
  VaultPublicMetadata,
} from '../types/aws';

const API_BASE = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(
  path: string,
  options: RequestInit & { sessionId?: string } = {},
): Promise<T> {
  const { sessionId, headers, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (sessionId) {
    mergedHeaders.set('x-aws-session', sessionId);
  }
  if (
    rest.body &&
    !(rest.body instanceof FormData) &&
    !mergedHeaders.has('Content-Type')
  ) {
    mergedHeaders.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: mergedHeaders,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    const trimmed = text.trimStart().toLowerCase();
    if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
      throw new ApiError(
        'Backend API returned HTML instead of JSON. If deployed on Vercel, set VITE_API_URL to your deployed Fastify backend URL.',
        res.status,
      );
    }
    throw new ApiError(text || `HTTP ${res.status}`, res.status);
  }

  if (!res.ok) {
    throw new ApiError(
      (data.message as string) || (data.error as string) || `Request failed (${res.status})`,
      res.status,
      data.error as string | undefined,
    );
  }

  return data as T;
}

// Auth & Session
export async function verifyAwsCredentials(
  form: AwsCredentialsForm,
): Promise<AwsVerifyResult> {
  const res = await fetch(`${API_BASE}/api/aws/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(form),
  });
  const text = await res.text();
  try {
    return JSON.parse(text) as AwsVerifyResult;
  } catch {
    const trimmed = text.trimStart().toLowerCase();
    if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
      throw new Error(
        'Backend API is not connected. Set VITE_API_URL in Vercel Environment Variables to your deployed Fastify backend URL.',
      );
    }
    throw new Error(text || `Verification request failed (${res.status}).`);
  }
}

export async function activateAwsSession(
  verificationToken: string,
): Promise<AwsSessionInfo> {
  const data = await apiFetch<{ session: AwsSessionInfo }>('/api/aws/activate', {
    method: 'POST',
    body: JSON.stringify({ verificationToken }),
  });
  return data.session;
}

export async function getActiveAwsSession(
  sessionId: string,
): Promise<AwsSessionInfo | null> {
  try {
    const data = await apiFetch<{ active: boolean; session?: AwsSessionInfo }>(
      '/api/aws/session',
      { sessionId },
    );
    return data.active && data.session ? data.session : null;
  } catch {
    return null;
  }
}

export async function switchAwsRegion(
  sessionId: string,
  region: string,
): Promise<AwsSessionInfo> {
  const data = await apiFetch<{ session: AwsSessionInfo }>('/api/aws/region', {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ region }),
  });
  return data.session;
}

export async function getAwsOverview(sessionId: string): Promise<AwsVerifyResult> {
  return apiFetch<AwsVerifyResult>('/api/aws/overview', { sessionId });
}

export async function disconnectAwsSession(sessionId: string): Promise<void> {
  await apiFetch('/api/aws/disconnect', { method: 'POST', sessionId });
}

// Encrypted PostgreSQL Credential Vault
export async function getVaultStatus(): Promise<{ configured: boolean }> {
  try {
    return await apiFetch<{ configured: boolean }>('/api/vault/status');
  } catch {
    return { configured: false };
  }
}

export async function saveEncryptedVault(
  verificationToken: string,
  profileName: string,
  password: string,
): Promise<{ session: AwsSessionInfo; vault: VaultPublicMetadata }> {
  return apiFetch('/api/vault/save', {
    method: 'POST',
    body: JSON.stringify({ verificationToken, profileName, password }),
  });
}

export async function loginWithVaultPassword(params: {
  vaultId?: string;
  profileName?: string;
  password: string;
}): Promise<{ session: AwsSessionInfo; vault: VaultPublicMetadata }> {
  return apiFetch('/api/vault/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function deleteSavedVault(
  vaultId: string,
  password: string,
): Promise<void> {
  await apiFetch(`/api/vault/${encodeURIComponent(vaultId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  });
}

// S3
export async function listS3Buckets(sessionId: string): Promise<S3BucketSummary[]> {
  const data = await apiFetch<{ buckets: S3BucketSummary[] }>('/api/s3/buckets', {
    sessionId,
  });
  return data.buckets;
}

export async function createS3Bucket(sessionId: string, bucket: string) {
  return apiFetch<{ bucket: string; region: string }>('/api/s3/buckets', {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ bucket }),
  });
}

export async function deleteS3Bucket(sessionId: string, bucket: string): Promise<void> {
  await apiFetch(`/api/s3/buckets/${encodeURIComponent(bucket)}`, {
    method: 'DELETE',
    sessionId,
  });
}

export async function getS3BucketSettings(
  sessionId: string,
  bucket: string,
): Promise<S3BucketSettings> {
  const data = await apiFetch<{ settings: S3BucketSettings }>(
    `/api/s3/buckets/${encodeURIComponent(bucket)}/settings`,
    { sessionId },
  );
  return data.settings;
}

export async function setS3BucketVersioning(
  sessionId: string,
  bucket: string,
  enabled: boolean,
) {
  return apiFetch<{ versioning: 'Enabled' | 'Suspended' }>(
    `/api/s3/buckets/${encodeURIComponent(bucket)}/versioning`,
    {
      method: 'PATCH',
      sessionId,
      body: JSON.stringify({ enabled }),
    },
  );
}

export async function testS3BucketAccess(
  sessionId: string,
  bucket: string,
  prefix?: string,
): Promise<S3BucketTestResult> {
  return apiFetch<S3BucketTestResult>('/api/s3/test-bucket', {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ bucket, prefix }),
  });
}

export async function listS3Images(
  sessionId: string,
  bucket: string,
  prefix?: string,
  mode: 'images' | 'all' = 'images',
): Promise<StoredImageItem[]> {
  const params = new URLSearchParams({ bucket, mode });
  if (prefix) params.set('prefix', prefix);
  const data = await apiFetch<{ images: StoredImageItem[] }>(
    `/api/s3/images?${params.toString()}`,
    { sessionId },
  );
  return data.images;
}

export async function uploadS3Images(
  sessionId: string,
  bucket: string,
  prefix: string | undefined,
  files: File[],
  mode: 'images' | 'all' = 'images',
): Promise<{
  uploaded: StoredImageItem[];
  errors: Array<{ filename: string; reason: string }>;
}> {
  const params = new URLSearchParams({ bucket, mode });
  if (prefix) params.set('prefix', prefix);
  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }
  return apiFetch(`/api/s3/images?${params.toString()}`, {
    method: 'POST',
    sessionId,
    body: formData,
  });
}

export async function deleteS3Image(
  sessionId: string,
  bucket: string,
  key: string,
  prefix?: string,
): Promise<void> {
  const params = new URLSearchParams({ bucket, key });
  if (prefix) params.set('prefix', prefix);
  await apiFetch(`/api/s3/images?${params.toString()}`, {
    method: 'DELETE',
    sessionId,
  });
}

// Lambda
export async function listLambdaFunctions(
  sessionId: string,
): Promise<LambdaFunctionSummary[]> {
  const data = await apiFetch<{ functions: LambdaFunctionSummary[] }>(
    '/api/lambda/functions',
    { sessionId },
  );
  return data.functions;
}

export async function getLambdaFunctionDetail(
  sessionId: string,
  functionName: string,
): Promise<LambdaFunctionDetail> {
  const data = await apiFetch<{ detail: LambdaFunctionDetail }>(
    `/api/lambda/functions/${encodeURIComponent(functionName)}`,
    { sessionId },
  );
  return data.detail;
}

export async function createLambdaFunction(
  sessionId: string,
  payload: {
    functionName: string;
    roleArn: string;
    runtime: 'nodejs20.x' | 'nodejs22.x' | 'python3.12';
    code: string;
    description?: string;
  },
) {
  return apiFetch('/api/lambda/functions', {
    method: 'POST',
    sessionId,
    body: JSON.stringify(payload),
  });
}

export async function updateLambdaConfiguration(
  sessionId: string,
  functionName: string,
  payload: {
    memorySize?: number;
    timeout?: number;
    description?: string;
    envVariables?: Record<string, string>;
  },
) {
  return apiFetch(`/api/lambda/functions/${encodeURIComponent(functionName)}/config`, {
    method: 'PATCH',
    sessionId,
    body: JSON.stringify(payload),
  });
}

export async function updateLambdaCode(
  sessionId: string,
  functionName: string,
  code: string,
  filename?: string,
) {
  return apiFetch(`/api/lambda/functions/${encodeURIComponent(functionName)}/code`, {
    method: 'PUT',
    sessionId,
    body: JSON.stringify({ code, filename }),
  });
}

export async function deleteLambdaFunction(
  sessionId: string,
  functionName: string,
): Promise<void> {
  await apiFetch(`/api/lambda/functions/${encodeURIComponent(functionName)}`, {
    method: 'DELETE',
    sessionId,
  });
}

export async function invokeLambdaFunction(
  sessionId: string,
  functionName: string,
  payload: unknown,
  invocationType: 'RequestResponse' | 'Event' | 'DryRun' = 'RequestResponse',
): Promise<LambdaInvokeResult> {
  const data = await apiFetch<{ result: LambdaInvokeResult }>(
    `/api/lambda/functions/${encodeURIComponent(functionName)}/invoke`,
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ payload, invocationType }),
    },
  );
  return data.result;
}

// RDS
export async function listRdsResources(sessionId: string): Promise<{
  instances: RdsInstanceSummary[];
  clusters: RdsClusterSummary[];
  snapshots: RdsSnapshotSummary[];
}> {
  return apiFetch('/api/rds/resources', { sessionId });
}

export async function controlRdsInstance(
  sessionId: string,
  id: string,
  action: 'start' | 'stop' | 'reboot' | 'delete',
) {
  return apiFetch<{ dbInstanceIdentifier: string; status: string }>(
    `/api/rds/instances/${encodeURIComponent(id)}/control`,
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ action }),
    },
  );
}

export async function createRdsSnapshot(
  sessionId: string,
  dbInstanceIdentifier: string,
  snapshotIdentifier: string,
): Promise<RdsSnapshotSummary> {
  const data = await apiFetch<{ snapshot: RdsSnapshotSummary }>(
    `/api/rds/instances/${encodeURIComponent(dbInstanceIdentifier)}/snapshots`,
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ snapshotIdentifier }),
    },
  );
  return data.snapshot;
}

export async function createFreeTierRdsInstance(
  sessionId: string,
  payload: {
    dbInstanceIdentifier: string;
    engine: 'postgres' | 'mysql' | 'mariadb';
    masterUsername: string;
    masterUserPassword: string;
    dbName?: string;
    publiclyAccessible: boolean;
  },
) {
  return apiFetch('/api/rds/instances', {
    method: 'POST',
    sessionId,
    body: JSON.stringify(payload),
  });
}

// DynamoDB
export async function listDynamoTables(
  sessionId: string,
): Promise<DynamoTableSummary[]> {
  const data = await apiFetch<{ tables: DynamoTableSummary[] }>(
    '/api/dynamodb/tables',
    { sessionId },
  );
  return data.tables;
}

export async function createDynamoTable(
  sessionId: string,
  payload: {
    tableName: string;
    partitionKey: string;
    partitionKeyType: 'S' | 'N';
    sortKey?: string;
    sortKeyType?: 'S' | 'N';
  },
) {
  return apiFetch('/api/dynamodb/tables', {
    method: 'POST',
    sessionId,
    body: JSON.stringify(payload),
  });
}

export async function deleteDynamoTable(
  sessionId: string,
  tableName: string,
): Promise<void> {
  await apiFetch(`/api/dynamodb/tables/${encodeURIComponent(tableName)}`, {
    method: 'DELETE',
    sessionId,
  });
}

export async function scanDynamoTable(
  sessionId: string,
  tableName: string,
): Promise<Record<string, unknown>[]> {
  const data = await apiFetch<{ items: Record<string, unknown>[] }>(
    `/api/dynamodb/tables/${encodeURIComponent(tableName)}/items`,
    { sessionId },
  );
  return data.items;
}

export async function queryDynamoTable(
  sessionId: string,
  tableName: string,
  params: {
    partitionKeyName: string;
    partitionKeyValue: string | number;
    sortKeyName?: string;
    sortKeyValue?: string | number;
  },
): Promise<Record<string, unknown>[]> {
  const data = await apiFetch<{ items: Record<string, unknown>[] }>(
    `/api/dynamodb/tables/${encodeURIComponent(tableName)}/query`,
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify(params),
    },
  );
  return data.items;
}

export async function putDynamoItem(
  sessionId: string,
  tableName: string,
  item: Record<string, unknown>,
) {
  return apiFetch(`/api/dynamodb/tables/${encodeURIComponent(tableName)}/items`, {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ item }),
  });
}

export async function deleteDynamoItem(
  sessionId: string,
  tableName: string,
  key: Record<string, unknown>,
) {
  return apiFetch(`/api/dynamodb/tables/${encodeURIComponent(tableName)}/items`, {
    method: 'DELETE',
    sessionId,
    body: JSON.stringify({ key }),
  });
}

// EC2
export async function listEc2Instances(
  sessionId: string,
): Promise<Ec2InstanceSummary[]> {
  const data = await apiFetch<{ instances: Ec2InstanceSummary[] }>(
    '/api/ec2/instances',
    { sessionId },
  );
  return data.instances;
}

export async function getEc2NetworkingMetadata(sessionId: string): Promise<{
  securityGroups: Ec2SecurityGroupSummary[];
  keyPairs: Ec2KeyPairSummary[];
  elasticIps: Ec2ElasticIpSummary[];
}> {
  return apiFetch('/api/ec2/metadata', { sessionId });
}

export async function allocateElasticIp(
  sessionId: string,
  name?: string,
): Promise<Ec2ElasticIpSummary> {
  const data = await apiFetch<{ elasticIp: Ec2ElasticIpSummary }>(
    '/api/ec2/elastic-ips',
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ name: name || undefined }),
    },
  );
  return data.elasticIp;
}

export async function associateElasticIp(
  sessionId: string,
  allocationId: string,
  instanceId: string,
) {
  return apiFetch<{ associationId: string }>(
    `/api/ec2/elastic-ips/${encodeURIComponent(allocationId)}/associate`,
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ instanceId }),
    },
  );
}

export async function disassociateElasticIp(
  sessionId: string,
  associationId: string,
): Promise<void> {
  await apiFetch('/api/ec2/elastic-ips/disassociate', {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ associationId }),
  });
}

export async function releaseElasticIp(
  sessionId: string,
  allocationId: string,
): Promise<void> {
  await apiFetch(`/api/ec2/elastic-ips/${encodeURIComponent(allocationId)}`, {
    method: 'DELETE',
    sessionId,
  });
}

export async function launchLabEc2Instance(
  sessionId: string,
  payload: {
    name: string;
    instanceType: 't2.micro' | 't3.micro' | 't3.small';
    keyName?: string;
    securityGroupId?: string;
  },
) {
  return apiFetch<{ instanceId: string; state: string; imageId: string }>(
    '/api/ec2/instances',
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify(payload),
    },
  );
}

export async function controlEc2Instance(
  sessionId: string,
  instanceId: string,
  action: 'start' | 'stop' | 'reboot' | 'terminate',
) {
  return apiFetch<{ instanceId: string; state: string }>(
    `/api/ec2/instances/${encodeURIComponent(instanceId)}/control`,
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ action }),
    },
  );
}

export interface SecurityGroupRulePayload {
  direction: 'inbound' | 'outbound';
  protocol: string;
  fromPort?: number;
  toPort?: number;
  cidrIp?: string;
  ipv6Cidr?: string;
  referencedGroupId?: string;
  description?: string;
}

export async function addSecurityGroupRule(
  sessionId: string,
  groupId: string,
  rule: SecurityGroupRulePayload,
): Promise<void> {
  await apiFetch(`/api/ec2/security-groups/${encodeURIComponent(groupId)}/rules`, {
    method: 'POST',
    sessionId,
    body: JSON.stringify(rule),
  });
}

export async function removeSecurityGroupRule(
  sessionId: string,
  groupId: string,
  rule: SecurityGroupRulePayload,
): Promise<void> {
  await apiFetch(`/api/ec2/security-groups/${encodeURIComponent(groupId)}/rules`, {
    method: 'DELETE',
    sessionId,
    body: JSON.stringify(rule),
  });
}

// Vault-only EC2 Encrypted .pem Key Storage
export async function listEc2PemKeys(sessionId: string): Promise<Ec2PemKeyMetadata[]> {
  const data = await apiFetch<{ keys: Ec2PemKeyMetadata[] }>('/api/ec2/pem-keys', {
    sessionId,
  });
  return data.keys;
}

export async function saveEc2PemKey(
  sessionId: string,
  payload: {
    scopeType: 'instance_id' | 'key_name';
    scopeValue: string;
    fileName: string;
    keyLabel?: string;
    pemContent: string;
  },
): Promise<Ec2PemKeyMetadata> {
  const data = await apiFetch<{ key: Ec2PemKeyMetadata }>('/api/ec2/pem-keys', {
    method: 'POST',
    sessionId,
    body: JSON.stringify(payload),
  });
  return data.key;
}

export async function downloadEc2PemKey(
  sessionId: string,
  pemId: string,
): Promise<{ fileName: string; keyLabel: string; pemContent: string }> {
  return apiFetch(`/api/ec2/pem-keys/${encodeURIComponent(pemId)}/download`, {
    sessionId,
  });
}

export async function deleteEc2PemKey(
  sessionId: string,
  pemId: string,
): Promise<void> {
  await apiFetch(`/api/ec2/pem-keys/${encodeURIComponent(pemId)}`, {
    method: 'DELETE',
    sessionId,
  });
}

// Messaging
export async function listSqsQueues(sessionId: string): Promise<SqsQueueSummary[]> {
  const data = await apiFetch<{ queues: SqsQueueSummary[] }>(
    '/api/messaging/sqs/queues',
    { sessionId },
  );
  return data.queues;
}

export async function createSqsQueue(
  sessionId: string,
  queueName: string,
  fifo = false,
) {
  return apiFetch<{ queueUrl: string; queueName: string }>(
    '/api/messaging/sqs/queues',
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ queueName, fifo }),
    },
  );
}

export async function deleteSqsQueue(
  sessionId: string,
  queueUrl: string,
): Promise<void> {
  const params = new URLSearchParams({ queueUrl });
  await apiFetch(`/api/messaging/sqs/queues?${params.toString()}`, {
    method: 'DELETE',
    sessionId,
  });
}

export async function purgeSqsQueue(sessionId: string, queueUrl: string): Promise<void> {
  await apiFetch('/api/messaging/sqs/purge', {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ queueUrl }),
  });
}

export async function sendSqsMessage(
  sessionId: string,
  queueUrl: string,
  messageBody: string,
) {
  return apiFetch<{ messageId: string }>('/api/messaging/sqs/send', {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ queueUrl, messageBody }),
  });
}

export async function receiveSqsMessages(
  sessionId: string,
  queueUrl: string,
): Promise<SqsMessageItem[]> {
  const data = await apiFetch<{ messages: SqsMessageItem[] }>(
    '/api/messaging/sqs/receive',
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ queueUrl }),
    },
  );
  return data.messages;
}

export async function deleteSqsMessage(
  sessionId: string,
  queueUrl: string,
  receiptHandle: string,
): Promise<void> {
  await apiFetch('/api/messaging/sqs/delete-message', {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ queueUrl, receiptHandle }),
  });
}

export async function listSnsTopics(sessionId: string): Promise<SnsTopicSummary[]> {
  const data = await apiFetch<{ topics: SnsTopicSummary[] }>(
    '/api/messaging/sns/topics',
    { sessionId },
  );
  return data.topics;
}

export async function createSnsTopic(
  sessionId: string,
  name: string,
): Promise<SnsTopicSummary> {
  const data = await apiFetch<{ topic: SnsTopicSummary }>(
    '/api/messaging/sns/topics',
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ name }),
    },
  );
  return data.topic;
}

export async function deleteSnsTopic(sessionId: string, topicArn: string): Promise<void> {
  const params = new URLSearchParams({ topicArn });
  await apiFetch(`/api/messaging/sns/topics?${params.toString()}`, {
    method: 'DELETE',
    sessionId,
  });
}

export async function listSnsSubscriptions(
  sessionId: string,
  topicArn: string,
): Promise<SnsSubscriptionSummary[]> {
  const params = new URLSearchParams({ topicArn });
  const data = await apiFetch<{ subscriptions: SnsSubscriptionSummary[] }>(
    `/api/messaging/sns/subscriptions?${params.toString()}`,
    { sessionId },
  );
  return data.subscriptions;
}

export async function subscribeSnsTopic(
  sessionId: string,
  topicArn: string,
  protocol: 'email' | 'sqs' | 'https' | 'lambda',
  endpoint: string,
) {
  return apiFetch<{ subscriptionArn: string }>('/api/messaging/sns/subscribe', {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ topicArn, protocol, endpoint }),
  });
}

export async function publishSnsMessage(
  sessionId: string,
  topicArn: string,
  subject: string | undefined,
  message: string,
) {
  return apiFetch<{ messageId: string }>('/api/messaging/sns/publish', {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ topicArn, subject, message }),
  });
}

// Logs & IAM
export async function listLogGroups(
  sessionId: string,
  prefix?: string,
): Promise<LogGroupSummary[]> {
  const params = new URLSearchParams();
  if (prefix) params.set('prefix', prefix);
  const qs = params.toString();
  const data = await apiFetch<{ groups: LogGroupSummary[] }>(
    `/api/logs/groups${qs ? `?${qs}` : ''}`,
    { sessionId },
  );
  return data.groups;
}

export async function createLogGroup(
  sessionId: string,
  logGroupName: string,
): Promise<void> {
  await apiFetch('/api/logs/groups', {
    method: 'POST',
    sessionId,
    body: JSON.stringify({ logGroupName }),
  });
}

export async function deleteLogGroup(
  sessionId: string,
  groupName: string,
): Promise<void> {
  const params = new URLSearchParams({ groupName });
  await apiFetch(`/api/logs/groups?${params.toString()}`, {
    method: 'DELETE',
    sessionId,
  });
}

export async function setLogGroupRetention(
  sessionId: string,
  groupName: string,
  retentionInDays: number | null,
): Promise<void> {
  await apiFetch('/api/logs/retention', {
    method: 'PUT',
    sessionId,
    body: JSON.stringify({ groupName, retentionInDays }),
  });
}

export async function getLogEvents(
  sessionId: string,
  groupName: string,
  streamName?: string,
): Promise<{
  streamName?: string;
  streams?: LogStreamSummary[];
  events: LogEventEntry[];
}> {
  const params = new URLSearchParams({ groupName });
  if (streamName) params.set('streamName', streamName);
  return apiFetch(`/api/logs/events?${params.toString()}`, { sessionId });
}

export async function filterLogEvents(
  sessionId: string,
  groupName: string,
  pattern: string,
): Promise<{ events: LogEventEntry[] }> {
  const params = new URLSearchParams({ groupName, pattern });
  return apiFetch(`/api/logs/filter?${params.toString()}`, { sessionId });
}

export async function getIamSummary(sessionId: string): Promise<IamSummary> {
  const data = await apiFetch<{ summary: IamSummary }>('/api/iam/summary', {
    sessionId,
  });
  return data.summary;
}

// ECR
export async function listEcrRepositories(
  sessionId: string,
): Promise<EcrRepositorySummary[]> {
  const data = await apiFetch<{ repositories: EcrRepositorySummary[] }>(
    '/api/ecr/repositories',
    { sessionId },
  );
  return data.repositories;
}

export async function createEcrRepository(
  sessionId: string,
  repositoryName: string,
  scanOnPush: boolean,
): Promise<EcrRepositorySummary> {
  const data = await apiFetch<{ repository: EcrRepositorySummary }>(
    '/api/ecr/repositories',
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ repositoryName, scanOnPush }),
    },
  );
  return data.repository;
}

export async function updateEcrRepositorySettings(
  sessionId: string,
  repositoryName: string,
  settings: { scanOnPush?: boolean; imageTagMutability?: 'MUTABLE' | 'IMMUTABLE' },
): Promise<void> {
  await apiFetch(
    `/api/ecr/repositories/${encodeURIComponent(repositoryName)}/settings`,
    {
      method: 'PATCH',
      sessionId,
      body: JSON.stringify(settings),
    },
  );
}

export async function deleteEcrRepository(
  sessionId: string,
  repositoryName: string,
  force = false,
): Promise<void> {
  const params = force ? '?force=true' : '';
  await apiFetch(
    `/api/ecr/repositories/${encodeURIComponent(repositoryName)}${params}`,
    {
      method: 'DELETE',
      sessionId,
    },
  );
}

export async function listEcrImages(
  sessionId: string,
  repositoryName: string,
): Promise<EcrImageSummary[]> {
  const data = await apiFetch<{ images: EcrImageSummary[] }>(
    `/api/ecr/repositories/${encodeURIComponent(repositoryName)}/images`,
    { sessionId },
  );
  return data.images;
}

export async function deleteEcrImage(
  sessionId: string,
  repositoryName: string,
  digest: string,
): Promise<void> {
  const params = new URLSearchParams({ digest });
  await apiFetch(
    `/api/ecr/repositories/${encodeURIComponent(repositoryName)}/images?${params.toString()}`,
    {
      method: 'DELETE',
      sessionId,
    },
  );
}

export async function getEcrImageScanFindings(
  sessionId: string,
  repositoryName: string,
  digest: string,
): Promise<EcrScanSummary> {
  const params = new URLSearchParams({ digest });
  const data = await apiFetch<{ scan: EcrScanSummary }>(
    `/api/ecr/repositories/${encodeURIComponent(repositoryName)}/scan-findings?${params.toString()}`,
    { sessionId },
  );
  return data.scan;
}

// EKS
export async function getEksCreationMetadata(
  sessionId: string,
): Promise<EksCreationMetadata> {
  return apiFetch<EksCreationMetadata>('/api/eks/metadata', { sessionId });
}

export async function listEksClusters(
  sessionId: string,
): Promise<EksClusterSummary[]> {
  const data = await apiFetch<{ clusters: EksClusterSummary[] }>(
    '/api/eks/clusters',
    { sessionId },
  );
  return data.clusters;
}

export async function createEksCluster(
  sessionId: string,
  payload: {
    name: string;
    version?: string;
    roleArn: string;
    subnetIds: string[];
    endpointPublicAccess?: boolean;
    endpointPrivateAccess?: boolean;
  },
): Promise<{ name: string; status: string }> {
  return apiFetch<{ name: string; status: string }>('/api/eks/clusters', {
    method: 'POST',
    sessionId,
    body: JSON.stringify(payload),
  });
}

export async function deleteEksCluster(
  sessionId: string,
  clusterName: string,
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(
    `/api/eks/clusters/${encodeURIComponent(clusterName)}`,
    {
      method: 'DELETE',
      sessionId,
    },
  );
}

export async function updateEksClusterConfig(
  sessionId: string,
  clusterName: string,
  payload: {
    version?: string;
    endpointPublicAccess?: boolean;
    endpointPrivateAccess?: boolean;
    enableControlPlaneLogging?: boolean;
  },
): Promise<{ updateId: string; status: string }> {
  return apiFetch<{ updateId: string; status: string }>(
    `/api/eks/clusters/${encodeURIComponent(clusterName)}/config`,
    {
      method: 'PATCH',
      sessionId,
      body: JSON.stringify(payload),
    },
  );
}

export async function createEksNodegroup(
  sessionId: string,
  clusterName: string,
  payload: {
    nodegroupName: string;
    nodeRole: string;
    subnetIds: string[];
    instanceType?: string;
    capacityType?: 'ON_DEMAND' | 'SPOT';
    minSize: number;
    desiredSize: number;
    maxSize: number;
  },
): Promise<{ nodegroupName: string; status: string }> {
  return apiFetch<{ nodegroupName: string; status: string }>(
    `/api/eks/clusters/${encodeURIComponent(clusterName)}/nodegroups`,
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteEksNodegroup(
  sessionId: string,
  clusterName: string,
  nodegroupName: string,
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(
    `/api/eks/clusters/${encodeURIComponent(clusterName)}/nodegroups/${encodeURIComponent(nodegroupName)}`,
    {
      method: 'DELETE',
      sessionId,
    },
  );
}

export async function scaleEksNodegroup(
  sessionId: string,
  clusterName: string,
  nodegroupName: string,
  sizes: { minSize: number; desiredSize: number; maxSize: number },
) {
  return apiFetch<{ updateId: string; status: string }>(
    `/api/eks/clusters/${encodeURIComponent(clusterName)}/nodegroups/${encodeURIComponent(nodegroupName)}/scale`,
    {
      method: 'PATCH',
      sessionId,
      body: JSON.stringify(sizes),
    },
  );
}

export async function installEksAddon(
  sessionId: string,
  clusterName: string,
  addonName: string,
): Promise<{ addonName: string; status: string }> {
  return apiFetch<{ addonName: string; status: string }>(
    `/api/eks/clusters/${encodeURIComponent(clusterName)}/addons`,
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ addonName }),
    },
  );
}

export async function removeEksAddon(
  sessionId: string,
  clusterName: string,
  addonName: string,
): Promise<void> {
  await apiFetch(
    `/api/eks/clusters/${encodeURIComponent(clusterName)}/addons/${encodeURIComponent(addonName)}`,
    {
      method: 'DELETE',
      sessionId,
    },
  );
}

// Billing & Credits
export async function getCreditsAndBillingReport(
  sessionId: string,
): Promise<CreditsAndBillingReport> {
  const data = await apiFetch<{ report: CreditsAndBillingReport }>(
    '/api/billing/credits',
    { sessionId },
  );
  return data.report;
}

// Vault-only Jenkins Pipelines
export async function listJenkinsPipelines(
  sessionId: string,
): Promise<JenkinsPipelineItem[]> {
  const data = await apiFetch<{ pipelines: JenkinsPipelineItem[] }>(
    '/api/jenkins/pipelines',
    { sessionId },
  );
  return data.pipelines;
}

export async function saveJenkinsPipeline(
  sessionId: string,
  payload: {
    id?: string;
    pipelineName: string;
    repoUrl?: string;
    branch?: string;
    notes?: string;
    scriptContent: string;
  },
): Promise<JenkinsPipelineItem> {
  const data = await apiFetch<{ pipeline: JenkinsPipelineItem }>(
    '/api/jenkins/pipelines',
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify(payload),
    },
  );
  return data.pipeline;
}

export async function deleteJenkinsPipeline(
  sessionId: string,
  id: string,
): Promise<void> {
  await apiFetch(`/api/jenkins/pipelines/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    sessionId,
  });
}
