import type { ServiceId } from '../types/aws';

export interface ServiceLearningGuide {
  id: ServiceId;
  title: string;
  tagline: string;
  concepts: string[];
  freeTierTip: string;
  iamPolicyJson: string;
  cliExamples: string[];
  labSteps: string[];
}

export const SERVICE_GUIDES: Record<Exclude<ServiceId, 'overview'>, ServiceLearningGuide> = {
  s3: {
    id: 's3',
    title: 'Amazon S3 (Simple Storage Service)',
    tagline: 'Object storage for website images, static assets, backups, and data lakes.',
    concepts: [
      'Buckets are globally unique namespaces; Objects live at Bucket + Key (e.g., website-images/logo.png).',
      'Keep "Block Public Access" enabled and serve private images via Presigned URLs or CloudFront OAC.',
      'Test Bucket Permissions before uploading so IAM/bucket-policy errors are caught early.',
    ],
    freeTierTip:
      'AWS Free Tier includes 5 GB of S3 Standard storage, 20,000 GET requests, and 2,000 PUT requests per month (12 months for new accounts).',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: ['s3:ListAllMyBuckets', 's3:CreateBucket'],
            Resource: '*',
          },
          {
            Effect: 'Allow',
            Action: ['s3:ListBucket', 's3:GetBucketLocation'],
            Resource: 'arn:aws:s3:::YOUR-BUCKET-NAME',
          },
          {
            Effect: 'Allow',
            Action: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
            Resource: 'arn:aws:s3:::YOUR-BUCKET-NAME/*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws s3 ls',
      'aws s3 cp ./photo.png s3://YOUR-BUCKET-NAME/website-images/',
      'aws s3 presign s3://YOUR-BUCKET-NAME/website-images/photo.png --expires-in 3600',
    ],
    labSteps: [
      'Select an existing bucket or create a new bucket in your active region.',
      'Click "Test Bucket Permissions" to verify HeadBucket, ListBucket, PutObject, and DeleteObject.',
      'Upload an image from your computer and copy its Presigned URL to render it securely.',
    ],
  },
  lambda: {
    id: 'lambda',
    title: 'AWS Lambda (Serverless Compute)',
    tagline: 'Run backend code without managing servers — pay only per invocation & duration.',
    concepts: [
      'Functions execute in response to triggers (API Gateway, S3 uploads, SQS messages, EventBridge).',
      'Each invocation receives an `event` JSON object and writes `console.log` output to CloudWatch Logs.',
      'Execution Role (IAM Role) grants Lambda permission to call other AWS services like S3 or DynamoDB.',
    ],
    freeTierTip:
      'AWS Lambda Always Free tier includes 1,000,000 requests and 400,000 GB-seconds of compute every month!',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: [
              'lambda:ListFunctions',
              'lambda:GetFunction',
              'lambda:InvokeFunction',
            ],
            Resource: '*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws lambda list-functions --region us-east-1',
      'aws lambda invoke --function-name my-fn --payload \'{"hello":"world"}\' out.json',
    ],
    labSteps: [
      'Select one of your Lambda functions from the left list.',
      'Choose a test event template (Hello World, S3 Put Event, or API Gateway) or edit the JSON payload.',
      'Click "Invoke Function" and inspect the response JSON plus decoded CloudWatch Tail logs.',
    ],
  },
  rds: {
    id: 'rds',
    title: 'Amazon RDS (Relational Database Service)',
    tagline: 'Managed PostgreSQL, MySQL, and MariaDB databases with automated backups.',
    concepts: [
      'RDS instances run inside a VPC; check "Publicly Accessible" and VPC Security Group inbound rules (port 5432/3306) to connect from your laptop.',
      'Stopping an unused RDS instance pauses compute charges (storage still bills, and AWS auto-restarts stopped DBs after 7 days).',
      'Never commit DB passwords — use connection templates with environment variables.',
    ],
    freeTierTip:
      'Free Tier covers 750 hours/month of Single-AZ `db.t3.micro` or `db.t4g.micro` with 20 GB gp2 storage. Avoid Multi-AZ or larger classes in student labs!',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: [
              'rds:DescribeDBInstances',
              'rds:DescribeDBClusters',
              'rds:StartDBInstance',
              'rds:StopDBInstance',
              'rds:CreateDBInstance',
            ],
            Resource: '*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws rds describe-db-instances --query "DBInstances[*].[DBInstanceIdentifier,DBInstanceStatus,Endpoint.Address]"',
      'aws rds stop-db-instance --db-instance-identifier my-lab-db',
    ],
    labSteps: [
      'Inspect existing RDS instances, engine versions, endpoints, and Free Tier eligibility.',
      'Copy the generated PostgreSQL/MySQL connection string template for your backend `.env`.',
      'Stop idle lab databases when finished studying to preserve your AWS credits.',
    ],
  },
  dynamodb: {
    id: 'dynamodb',
    title: 'Amazon DynamoDB (NoSQL Key-Value Store)',
    tagline: 'Single-digit millisecond serverless NoSQL database with On-Demand scaling.',
    concepts: [
      'Every table has a Partition Key (HASH) and an optional Sort Key (RANGE).',
      'Choose On-Demand (`PAY_PER_REQUEST`) for student projects so idle tables cost nearly zero.',
      'Querying by primary key is fast & cheap; full-table `Scan` reads every item.',
    ],
    freeTierTip:
      'DynamoDB Always Free tier provides 25 GB of storage and 25 WCUs / 25 RCUs (~200M requests/month).',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: [
              'dynamodb:ListTables',
              'dynamodb:DescribeTable',
              'dynamodb:CreateTable',
              'dynamodb:Scan',
              'dynamodb:PutItem',
              'dynamodb:DeleteItem',
            ],
            Resource: '*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws dynamodb list-tables',
      'aws dynamodb scan --table-name Users --max-items 10',
    ],
    labSteps: [
      'Create a Pay-Per-Request lab table with a partition key (e.g. `id`).',
      'Insert a JSON item containing that partition key and other attributes.',
      'Scan the table to inspect unmarshalled JSON records and practice deleting an item.',
    ],
  },
  ec2: {
    id: 'ec2',
    title: 'Amazon EC2 (Elastic Compute Cloud)',
    tagline: 'Virtual servers (VMs) in the cloud with full OS control.',
    concepts: [
      'Instances transition between `pending`, `running`, `stopping`, `stopped`, and `terminated`.',
      'A `stopped` instance incurs $0 compute charges (only small EBS disk storage costs apply).',
      'Public IPv4 addresses may change on Stop/Start unless you attach an Elastic IP.',
    ],
    freeTierTip:
      'Free Tier includes 750 hours/month of `t2.micro` or `t3.micro` (depending on region) for 12 months. Always stop lab VMs after class!',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: [
              'ec2:DescribeInstances',
              'ec2:StartInstances',
              'ec2:StopInstances',
              'ec2:RebootInstances',
            ],
            Resource: '*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws ec2 describe-instances --query "Reservations[*].Instances[*].[InstanceId,State.Name,PublicIpAddress]"',
      'aws ec2 stop-instances --instance-ids i-0123456789abcdef0',
    ],
    labSteps: [
      'Review running and stopped EC2 instances in your selected region.',
      'Check Public IP, Private IP, Instance Type, and Availability Zone.',
      'Use Start / Stop controls safely to manage lab VMs without opening the full AWS Console.',
    ],
  },
  messaging: {
    id: 'messaging',
    title: 'Amazon SQS & SNS (Event-Driven Messaging)',
    tagline: 'Decouple microservices with durable queues (SQS) and pub/sub topics (SNS).',
    concepts: [
      'SQS (Pull model): Producers send messages to a queue; workers poll and process them reliably.',
      'SNS (Push model): Publishers broadcast events to topics, fanning out to Email, SQS, or Lambda subscribers.',
      'The SNS -> SQS Fan-Out pattern is one of the most tested AWS Solutions Architect patterns!',
    ],
    freeTierTip:
      'Both SQS and SNS include 1,000,000 free requests/publishes per month under the AWS Always Free tier.',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: [
              'sqs:ListQueues',
              'sqs:GetQueueAttributes',
              'sqs:SendMessage',
              'sqs:ReceiveMessage',
              'sns:ListTopics',
              'sns:Publish',
            ],
            Resource: '*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws sqs list-queues',
      'aws sqs send-message --queue-url https://sqs... --message-body "hello"',
      'aws sns list-topics',
    ],
    labSteps: [
      'Select an SQS queue and send a JSON event message.',
      'Click "Peek / Receive Messages" to observe Visibility Timeout and message delivery.',
      'Switch to the SNS tab to publish a test notification to a topic.',
    ],
  },
  'logs-iam': {
    id: 'logs-iam',
    title: 'CloudWatch Logs & AWS IAM',
    tagline: 'Inspect live application/Lambda logs and verify least-privilege IAM permissions.',
    concepts: [
      'CloudWatch Log Groups organize logs by service (e.g., `/aws/lambda/my-function`).',
      'IAM follows Least Privilege: grant only the actions and resources a user or role needs.',
      'STS `GetCallerIdentity` always works for valid credentials and tells you who you are.',
    ],
    freeTierTip:
      'CloudWatch Always Free includes 5 GB of log ingestion and 5 GB of archived log storage per month.',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: [
              'logs:DescribeLogGroups',
              'logs:DescribeLogStreams',
              'logs:GetLogEvents',
              'iam:ListAttachedUserPolicies',
              'iam:ListGroupsForUser',
              'iam:ListRoles',
            ],
            Resource: '*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws sts get-caller-identity',
      'aws logs describe-log-groups --log-group-name-prefix /aws/lambda/',
    ],
    labSteps: [
      'Browse `/aws/lambda/` log groups to debug your serverless function invocations.',
      'Check your active IAM principal ARN, attached policies, and group memberships.',
    ],
  },
  ecr: {
    id: 'ecr',
    title: 'Amazon ECR (Elastic Container Registry)',
    tagline: 'Managed private Docker & OCI container image registry.',
    concepts: [
      'Each ECR repository has a unique URI (`<account>.dkr.ecr.<region>.amazonaws.com/<repo>`).',
      'Enable Scan on Push to automatically detect known OS/package CVEs in container images.',
      'Authenticate Docker with temporary ECR tokens via `aws ecr get-login-password`.',
    ],
    freeTierTip:
      'AWS Free Tier includes 500 MB/month of private repository storage for 12 months ($0.10/GB-month thereafter).',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: [
              'ecr:DescribeRepositories',
              'ecr:CreateRepository',
              'ecr:DeleteRepository',
              'ecr:DescribeImages',
              'ecr:GetAuthorizationToken',
            ],
            Resource: '*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws ecr describe-repositories',
      'aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com',
    ],
    labSteps: [
      'Create a private ECR repository with Scan on Push enabled.',
      'Copy the generated Docker login, build, and push commands for your app.',
      'Inspect pushed image tags, digests, and image sizes in the table.',
    ],
  },
  eks: {
    id: 'eks',
    title: 'Amazon EKS (Elastic Kubernetes Service)',
    tagline: 'Managed Kubernetes control plane and EC2 worker node groups.',
    concepts: [
      'AWS manages the Kubernetes API server & etcd control plane across multiple AZs.',
      'Managed Node Groups provision EC2 Auto Scaling worker nodes automatically.',
      'Use `aws eks update-kubeconfig` to configure `kubectl` against your cluster.',
    ],
    freeTierTip:
      'EKS is NOT included in the AWS Free Tier: the control plane costs $0.10/hour (~$73/month) while it exists. Delete lab clusters immediately after practice!',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: [
              'eks:ListClusters',
              'eks:DescribeCluster',
              'eks:ListNodegroups',
              'eks:DescribeNodegroup',
            ],
            Resource: '*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws eks list-clusters',
      'aws eks update-kubeconfig --region us-east-1 --name my-cluster',
      'kubectl get nodes',
    ],
    labSteps: [
      'Inspect active EKS cluster Kubernetes versions and VPC endpoints.',
      'Check node group scaling bounds (Min / Desired / Max) and instance types.',
      'Verify active EKS spend in the Credits & Billing view so credits are not drained.',
    ],
  },
  billing: {
    id: 'billing',
    title: 'AWS Cost Explorer, Budgets & Credit Tracking',
    tagline: 'Monitor Month-to-Date spend, promotional credits applied per service, and active resource burn.',
    concepts: [
      'AWS Cost Explorer tracks `Usage` vs `Credit` record types per service in `us-east-1`.',
      'Enabling Cost Explorer in the AWS Billing Console is required before `ce:GetCostAndUsage` returns data.',
      'Always monitor active compute (EC2, RDS, EKS) because idle resources still consume credits.',
    ],
    freeTierTip:
      'Set a $5 or $10 Zero-Spend / Monthly AWS Budget alert in the Billing Console so you get notified before unexpected charges occur.',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: ['ce:GetCostAndUsage', 'budgets:ViewBudget'],
            Resource: '*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws ce get-cost-and-usage --time-period Start=2026-12-01,End=2026-12-18 --granularity MONTHLY --metrics UnblendedCost --group-by Type=DIMENSION,Key=SERVICE',
    ],
    labSteps: [
      'Enter your total student AWS credit allowance (e.g. $100) to calculate remaining credits.',
      'Check which services have consumed credits Month-to-Date in the breakdown table.',
      'Review the Live Active Resources scanner to shut down idle EC2, RDS, or EKS labs.',
    ],
  },
  jenkins: {
    id: 'jenkins',
    title: 'Jenkins Pipelines Vault (Encrypted CI/CD Storage)',
    tagline: 'Store declarative Jenkinsfiles encrypted per Vault user—remains accessible even if AWS IAM keys expire.',
    concepts: [
      'Each Jenkinsfile is encrypted with AES-256-GCM bound to your specific Vault profile in PostgreSQL.',
      'Even if your AWS IAM access keys expire or are rotated, Vault login still unlocks your stored pipelines.',
      'Temporary AWS sessions do not have access to this private CI/CD pipeline vault.',
    ],
    freeTierTip:
      'Keep reusable ECR Docker build/push and EC2 SSH deploy Jenkinsfiles here so you never lose your CI/CD scripts across server rebuilds.',
    iamPolicyJson: JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: ['ecr:GetAuthorizationToken', 'ecr:BatchCheckLayerAvailability', 'ecr:PutImage'],
            Resource: '*',
          },
        ],
      },
      null,
      2,
    ),
    cliExamples: [
      'aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <account-id>.dkr.ecr.us-east-1.amazonaws.com',
    ],
    labSteps: [
      'Create or paste a Jenkinsfile pipeline and click Save to Vault.',
      'Copy or download the Jenkinsfile anytime from any machine using your Vault login.',
      'If IAM keys expire later, sign back in with Vault Login to retrieve or export your pipelines.',
    ],
  },
};
