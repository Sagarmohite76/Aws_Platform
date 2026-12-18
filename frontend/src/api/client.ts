import type {
  AwsCredentialsForm,
  AwsSessionInfo,
  AwsVerifyResult,
  CreditsAndBillingReport,
  DynamoTableSummary,
  Ec2InstanceSummary,
  EcrImageSummary,
  EcrRepositorySummary,
  EksClusterSummary,
  IamSummary,
  LambdaFunctionSummary,
  LambdaInvokeResult,
  LogEventEntry,
  LogGroupSummary,
  RdsClusterSummary,
  RdsInstanceSummary,
  S3BucketSummary,
  S3BucketTestResult,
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
): Promise<StoredImageItem[]> {
  const params = new URLSearchParams({ bucket });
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
): Promise<{
  uploaded: StoredImageItem[];
  errors: Array<{ filename: string; reason: string }>;
}> {
  const params = new URLSearchParams({ bucket });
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

export async function invokeLambdaFunction(
  sessionId: string,
  functionName: string,
  payload: unknown,
): Promise<LambdaInvokeResult> {
  const data = await apiFetch<{ result: LambdaInvokeResult }>(
    `/api/lambda/functions/${encodeURIComponent(functionName)}/invoke`,
    {
      method: 'POST',
      sessionId,
      body: JSON.stringify({ payload }),
    },
  );
  return data.result;
}

// RDS
export async function listRdsResources(sessionId: string): Promise<{
  instances: RdsInstanceSummary[];
  clusters: RdsClusterSummary[];
}> {
  return apiFetch('/api/rds/resources', { sessionId });
}

export async function controlRdsInstance(
  sessionId: string,
  id: string,
  action: 'start' | 'stop',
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

export async function controlEc2Instance(
  sessionId: string,
  instanceId: string,
  action: 'start' | 'stop' | 'reboot',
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

// Messaging
export async function listSqsQueues(sessionId: string): Promise<SqsQueueSummary[]> {
  const data = await apiFetch<{ queues: SqsQueueSummary[] }>(
    '/api/messaging/sqs/queues',
    { sessionId },
  );
  return data.queues;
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

export async function listSnsTopics(sessionId: string): Promise<SnsTopicSummary[]> {
  const data = await apiFetch<{ topics: SnsTopicSummary[] }>(
    '/api/messaging/sns/topics',
    { sessionId },
  );
  return data.topics;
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

export async function getLogEvents(
  sessionId: string,
  groupName: string,
): Promise<{ streamName?: string; events: LogEventEntry[] }> {
  const params = new URLSearchParams({ groupName });
  return apiFetch(`/api/logs/events?${params.toString()}`, { sessionId });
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

// EKS
export async function listEksClusters(
  sessionId: string,
): Promise<EksClusterSummary[]> {
  const data = await apiFetch<{ clusters: EksClusterSummary[] }>(
    '/api/eks/clusters',
    { sessionId },
  );
  return data.clusters;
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
