export type ServiceId =
  | 'overview'
  | 'billing'
  | 's3'
  | 'lambda'
  | 'rds'
  | 'dynamodb'
  | 'ec2'
  | 'ecr'
  | 'eks'
  | 'messaging'
  | 'logs-iam'
  | 'labs';

export interface AwsCredentialsForm {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  sessionToken: string;
  endpoint: string;
  forcePathStyle: boolean;
  defaultBucket: string;
}

export interface AwsCallerIdentity {
  accountId: string;
  arn: string;
  userId: string;
}

export interface ServiceProbeResult {
  service:
    | 'sts'
    | 's3'
    | 'lambda'
    | 'rds'
    | 'dynamodb'
    | 'ec2'
    | 'ecr'
    | 'eks'
    | 'sqs'
    | 'sns'
    | 'logs'
    | 'iam'
    | 'billing';
  label: string;
  status: 'accessible' | 'denied' | 'error';
  message: string;
  resourceCount?: number;
  durationMs: number;
}

export interface AwsVerifyResult {
  success: boolean;
  summary: string;
  verificationToken?: string;
  identity?: AwsCallerIdentity;
  region: string;
  endpoint?: string;
  probes: ServiceProbeResult[];
  fieldErrors?: Record<string, string[] | undefined>;
}

export interface AwsSessionInfo {
  sessionId: string;
  region: string;
  endpoint?: string;
  defaultBucket?: string;
  identity: AwsCallerIdentity;
  connectedAt: string;
}

export interface VaultPublicMetadata {
  vaultId: string;
  profileName: string;
  accountId: string;
  arn: string;
  region: string;
  defaultBucket?: string;
  lastUsedAt: string;
}

// S3
export interface S3BucketSummary {
  name: string;
  creationDate?: string;
}

export interface S3BucketTestCheck {
  id: 'headBucket' | 'listObjects' | 'putObject' | 'deleteObject';
  label: string;
  status: 'passed' | 'failed' | 'warning' | 'skipped';
  message: string;
  durationMs: number;
}

export interface S3BucketTestResult {
  success: boolean;
  bucket: string;
  prefix: string;
  summary: string;
  checks: S3BucketTestCheck[];
}

export interface StoredImageItem {
  key: string;
  fileName: string;
  size: number;
  lastModified: string;
  eTag?: string;
  url: string;
  s3Uri: string;
}

// Lambda
export interface LambdaFunctionSummary {
  functionName: string;
  functionArn: string;
  runtime: string;
  handler: string;
  memorySize: number;
  timeout: number;
  codeSize: number;
  lastModified: string;
  description: string;
  role: string;
  architectures: string[];
  state?: string;
  envKeys: string[];
}

export interface LambdaInvokeResult {
  statusCode: number;
  executedVersion?: string;
  functionError?: string;
  payload: unknown;
  rawPayload: string;
  logs: string;
  durationMs: number;
}

// RDS
export interface RdsInstanceSummary {
  dbInstanceIdentifier: string;
  dbInstanceArn: string;
  engine: string;
  engineVersion: string;
  dbInstanceClass: string;
  status: string;
  endpointAddress?: string;
  endpointPort?: number;
  dbName?: string;
  masterUsername?: string;
  allocatedStorageGb: number;
  storageType?: string;
  multiAZ: boolean;
  publiclyAccessible: boolean;
  availabilityZone?: string;
  freeTierEligibleClass: boolean;
  connectionTemplate?: string;
}

export interface RdsClusterSummary {
  dbClusterIdentifier: string;
  engine: string;
  engineVersion: string;
  status: string;
  endpoint?: string;
  readerEndpoint?: string;
  port?: number;
  databaseName?: string;
}

// DynamoDB
export interface DynamoTableSummary {
  tableName: string;
  status: string;
  itemCount: number;
  tableSizeBytes: number;
  billingMode: string;
  keySchema: Array<{ attributeName: string; keyType: string }>;
  attributeDefinitions: Array<{ attributeName: string; attributeType: string }>;
}

// EC2
export interface Ec2InstanceSummary {
  instanceId: string;
  name: string;
  instanceType: string;
  state: string;
  publicIpAddress?: string;
  privateIpAddress?: string;
  availabilityZone?: string;
  vpcId?: string;
  subnetId?: string;
  platform: string;
  launchTime?: string;
}

// SQS & SNS
export interface SqsQueueSummary {
  queueUrl: string;
  queueName: string;
  approximateMessages: number;
  approximateMessagesNotVisible: number;
}

export interface SqsMessageItem {
  messageId: string;
  body: string;
  receiptHandle?: string;
}

export interface SnsTopicSummary {
  topicArn: string;
  topicName: string;
}

// Logs & IAM
export interface LogGroupSummary {
  logGroupName: string;
  storedBytes: number;
  retentionInDays?: number;
  creationTime?: string;
}

export interface LogEventEntry {
  timestamp: string;
  message: string;
}

// ECR & EKS
export interface EcrRepositorySummary {
  repositoryName: string;
  repositoryArn: string;
  repositoryUri: string;
  imageTagMutability: string;
  scanOnPush: boolean;
  createdAt?: string;
}

export interface EcrImageSummary {
  imageDigest: string;
  imageTags: string[];
  imageSizeInBytes: number;
  imagePushedAt?: string;
}

export interface EksNodegroupSummary {
  nodegroupName: string;
  status: string;
  instanceTypes: string[];
  amiType?: string;
  capacityType?: string;
  desiredSize: number;
  minSize: number;
  maxSize: number;
}

export interface EksClusterSummary {
  name: string;
  arn: string;
  status: string;
  version: string;
  platformVersion?: string;
  endpoint?: string;
  vpcId?: string;
  createdAt?: string;
  nodegroups: EksNodegroupSummary[];
}

// Billing & Credits
export interface ServiceSpendItem {
  service: string;
  grossUsageUsd: number;
  creditsAppliedUsd: number;
  netCostUsd: number;
  sharePercent: number;
}

export interface AwsBudgetSummary {
  budgetName: string;
  limitAmountUsd: number;
  actualSpendUsd: number;
  forecastedSpendUsd?: number;
  budgetType: string;
  timeUnit: string;
}

export interface ActiveResourceBurnItem {
  service: string;
  resourceName: string;
  detail: string;
  status: string;
  estimatedHourlyUsd: number;
  estimatedMonthlyUsd: number;
  note: string;
}

export interface CreditsAndBillingReport {
  periodStart: string;
  periodEnd: string;
  currency: string;
  costExplorerAvailable: boolean;
  costExplorerMessage?: string;
  grossUsageUsd: number;
  creditsUsedMtdUsd: number;
  netCostMtdUsd: number;
  serviceBreakdown: ServiceSpendItem[];
  budgetsAvailable: boolean;
  budgetsMessage?: string;
  budgets: AwsBudgetSummary[];
  activeResourceBurn: ActiveResourceBurnItem[];
  estimatedActiveMonthlyUsd: number;
  creditBalanceApiNote: string;
}

export interface IamSummary {
  identity: AwsCallerIdentity;
  principalType: string;
  userName?: string;
  attachedPolicies: Array<{ policyName: string; policyArn: string }>;
  groups: Array<{ groupName: string; arn: string }>;
  rolesCount: number;
}
