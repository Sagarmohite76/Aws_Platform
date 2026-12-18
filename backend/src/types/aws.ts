import { z } from 'zod';

export const awsRegionRegex = /^[a-z]{2}(-[a-z]+)+-\d+$/;

export const awsCredentialsSchema = z.object({
  accessKeyId: z.string().trim().min(16, 'Access Key ID must be at least 16 characters').max(128),
  secretAccessKey: z.string().trim().min(16, 'Secret Access Key must be at least 16 characters').max(256),
  region: z
    .string()
    .trim()
    .min(2, 'AWS Region is required')
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'Invalid AWS region format (e.g., us-east-1)'),
  sessionToken: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  endpoint: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .refine(
      (v) => {
        if (!v) return true;
        try {
          const parsed = new URL(v);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'Custom endpoint must be a valid http:// or https:// URL' },
    ),
  forcePathStyle: z.boolean().optional().default(false),
  defaultBucket: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .refine(
      (v) => {
        if (!v) return true;
        return v.length >= 3 && v.length <= 63 && /^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(v);
      },
      { message: 'Default S3 bucket name must be 3-63 lowercase letters, numbers, dots, or hyphens' },
    ),
});

export type AwsCredentialsInput = z.infer<typeof awsCredentialsSchema>;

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
  vaultId?: string;
  iamValid?: boolean;
  iamWarning?: string;
  region: string;
  endpoint?: string;
  defaultBucket?: string;
  identity: AwsCallerIdentity;
  connectedAt: string;
}
