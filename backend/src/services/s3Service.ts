import crypto from 'node:crypto';
import path from 'node:path';
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  GetBucketEncryptionCommand,
  GetBucketVersioningCommand,
  GetObjectCommand,
  GetPublicAccessBlockCommand,
  HeadBucketCommand,
  ListBucketsCommand,
  ListObjectsV2Command,
  PutBucketVersioningCommand,
  PutObjectCommand,
  S3Client,
  type BucketLocationConstraint,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { buildAwsClientConfig, formatAwsError } from './awsClientFactory.js';
import type { AwsCredentialsInput } from '../types/aws.js';

const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.avif',
  '.svg',
]);

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/svg+xml',
]);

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
  isImage?: boolean;
}

export interface S3BucketSettings {
  bucket: string;
  versioning: 'Enabled' | 'Suspended' | 'Disabled' | 'Unknown';
  blockPublicAccess: boolean | null;
  encryptionAlgorithm?: string;
}

export function createS3Client(credentials: AwsCredentialsInput): S3Client {
  return new S3Client({
    ...buildAwsClientConfig(credentials),
    forcePathStyle: Boolean(credentials.forcePathStyle),
  });
}

export function normalizePrefix(prefix?: string): string {
  if (!prefix) return '';
  const cleaned = prefix.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  return cleaned ? `${cleaned}/` : '';
}

export async function listS3Buckets(
  credentials: AwsCredentialsInput,
): Promise<S3BucketSummary[]> {
  const client = createS3Client(credentials);
  const res = await client.send(new ListBucketsCommand({}));
  return (res.Buckets ?? [])
    .filter((b) => Boolean(b.Name))
    .map((b) => ({
      name: b.Name as string,
      creationDate: b.CreationDate ? b.CreationDate.toISOString() : undefined,
    }));
}

export async function createS3Bucket(
  credentials: AwsCredentialsInput,
  bucketName: string,
): Promise<{ bucket: string; region: string }> {
  const client = createS3Client(credentials);
  const createConfig =
    credentials.region === 'us-east-1'
      ? undefined
      : { LocationConstraint: credentials.region as BucketLocationConstraint };

  await client.send(
    new CreateBucketCommand({
      Bucket: bucketName,
      ...(createConfig ? { CreateBucketConfiguration: createConfig } : {}),
    }),
  );

  return { bucket: bucketName, region: credentials.region };
}

export async function testS3BucketAccess(
  credentials: AwsCredentialsInput,
  bucket: string,
  rawPrefix?: string,
): Promise<S3BucketTestResult> {
  const client = createS3Client(credentials);
  const prefix = normalizePrefix(rawPrefix);
  const checks: S3BucketTestCheck[] = [];

  let headPassed = false;
  {
    const start = Date.now();
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
      headPassed = true;
      checks.push({
        id: 'headBucket',
        label: 'Bucket Reachability (s3:HeadBucket)',
        status: 'passed',
        message: `Bucket "${bucket}" is reachable in ${credentials.region}.`,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      checks.push({
        id: 'headBucket',
        label: 'Bucket Reachability (s3:HeadBucket)',
        status: 'failed',
        message: formatAwsError(err, `S3 bucket ${bucket}`).message,
        durationMs: Date.now() - start,
      });
    }
  }

  if (!headPassed) {
    checks.push(
      {
        id: 'listObjects',
        label: 'List Objects (s3:ListBucket)',
        status: 'skipped',
        message: 'Skipped because bucket was not reachable.',
        durationMs: 0,
      },
      {
        id: 'putObject',
        label: 'Upload Image (s3:PutObject)',
        status: 'skipped',
        message: 'Skipped because bucket was not reachable.',
        durationMs: 0,
      },
      {
        id: 'deleteObject',
        label: 'Delete Image (s3:DeleteObject)',
        status: 'skipped',
        message: 'Skipped because bucket was not reachable.',
        durationMs: 0,
      },
    );

    return {
      success: false,
      bucket,
      prefix,
      summary: checks[0].message,
      checks,
    };
  }

  let listPassed = false;
  {
    const start = Date.now();
    try {
      await client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix || undefined,
          MaxKeys: 1,
        }),
      );
      listPassed = true;
      checks.push({
        id: 'listObjects',
        label: 'List Objects (s3:ListBucket)',
        status: 'passed',
        message: 'Bucket listing succeeded.',
        durationMs: Date.now() - start,
      });
    } catch (err) {
      checks.push({
        id: 'listObjects',
        label: 'List Objects (s3:ListBucket)',
        status: 'failed',
        message: formatAwsError(err, 's3:ListBucket').message,
        durationMs: Date.now() - start,
      });
    }
  }

  const probeKey = `${prefix}.s3-connection-test-${crypto.randomUUID()}.txt`;
  let putPassed = false;
  {
    const start = Date.now();
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: probeKey,
          Body: Buffer.from('aws-student-console-probe', 'utf-8'),
          ContentType: 'text/plain',
        }),
      );
      putPassed = true;
      checks.push({
        id: 'putObject',
        label: 'Upload Image (s3:PutObject)',
        status: 'passed',
        message: 'Probe write succeeded.',
        durationMs: Date.now() - start,
      });
    } catch (err) {
      checks.push({
        id: 'putObject',
        label: 'Upload Image (s3:PutObject)',
        status: 'failed',
        message: formatAwsError(err, 's3:PutObject').message,
        durationMs: Date.now() - start,
      });
    }
  }

  {
    const start = Date.now();
    if (!putPassed) {
      checks.push({
        id: 'deleteObject',
        label: 'Delete Image (s3:DeleteObject)',
        status: 'skipped',
        message: 'Skipped because probe upload did not succeed.',
        durationMs: 0,
      });
    } else {
      try {
        await client.send(
          new DeleteObjectCommand({
            Bucket: bucket,
            Key: probeKey,
          }),
        );
        checks.push({
          id: 'deleteObject',
          label: 'Delete Image (s3:DeleteObject)',
          status: 'passed',
          message: 'Probe cleanup succeeded.',
          durationMs: Date.now() - start,
        });
      } catch (err) {
        checks.push({
          id: 'deleteObject',
          label: 'Delete Image (s3:DeleteObject)',
          status: 'warning',
          message: `Upload worked, but cleanup failed: ${formatAwsError(err, 's3:DeleteObject').message}`,
          durationMs: Date.now() - start,
        });
      }
    }
  }

  const success = headPassed && listPassed && putPassed;
  return {
    success,
    bucket,
    prefix,
    summary: success
      ? `Bucket "${bucket}" passed all required image storage checks.`
      : `Bucket "${bucket}" failed one or more required permission checks.`,
    checks,
  };
}

function isImageKey(key: string): boolean {
  if (key.endsWith('/')) return false;
  return IMAGE_EXTENSIONS.has(path.extname(key).toLowerCase());
}

function sanitizeFileName(originalName: string): string {
  const base = path.basename(originalName).replace(/[^a-zA-Z0-9._-]/g, '-');
  return base.replace(/-+/g, '-').replace(/^-|-$/g, '') || 'image';
}

export async function deleteS3Bucket(
  credentials: AwsCredentialsInput,
  bucketName: string,
): Promise<void> {
  const client = createS3Client(credentials);
  await client.send(new DeleteBucketCommand({ Bucket: bucketName }));
}

export async function getS3BucketSettings(
  credentials: AwsCredentialsInput,
  bucket: string,
): Promise<S3BucketSettings> {
  const client = createS3Client(credentials);

  const [verRes, pabRes, encRes] = await Promise.all([
    client.send(new GetBucketVersioningCommand({ Bucket: bucket })).catch(() => null),
    client.send(new GetPublicAccessBlockCommand({ Bucket: bucket })).catch(() => null),
    client.send(new GetBucketEncryptionCommand({ Bucket: bucket })).catch(() => null),
  ]);

  const pab = pabRes?.PublicAccessBlockConfiguration;
  const blockPublicAccess = pab
    ? Boolean(
        pab.BlockPublicAcls &&
          pab.IgnorePublicAcls &&
          pab.BlockPublicPolicy &&
          pab.RestrictPublicBuckets,
      )
    : null;

  const encRule = encRes?.ServerSideEncryptionConfiguration?.Rules?.[0];
  const encryptionAlgorithm =
    encRule?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm;

  return {
    bucket,
    versioning:
      (verRes?.Status as S3BucketSettings['versioning']) || 'Disabled',
    blockPublicAccess,
    encryptionAlgorithm,
  };
}

export async function setS3BucketVersioning(
  credentials: AwsCredentialsInput,
  bucket: string,
  enabled: boolean,
): Promise<{ versioning: 'Enabled' | 'Suspended' }> {
  const client = createS3Client(credentials);
  const status = enabled ? 'Enabled' : 'Suspended';
  await client.send(
    new PutBucketVersioningCommand({
      Bucket: bucket,
      VersioningConfiguration: { Status: status },
    }),
  );
  return { versioning: status };
}

export async function listStoredImages(
  credentials: AwsCredentialsInput,
  bucket: string,
  rawPrefix?: string,
  imagesOnly = true,
): Promise<StoredImageItem[]> {
  const client = createS3Client(credentials);
  const prefix = normalizePrefix(rawPrefix);

  const response = await client.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: prefix || undefined,
      MaxKeys: 200,
    }),
  );

  const contents = (response.Contents ?? [])
    .filter((obj) => {
      if (!obj.Key || obj.Key.endsWith('/')) return false;
      return imagesOnly ? isImageKey(obj.Key) : true;
    })
    .sort((a, b) => {
      const timeA = a.LastModified ? a.LastModified.getTime() : 0;
      const timeB = b.LastModified ? b.LastModified.getTime() : 0;
      return timeB - timeA;
    });

  return Promise.all(
    contents.map(async (obj) => {
      const key = obj.Key as string;
      const url = await getSignedUrl(
        client,
        new GetObjectCommand({ Bucket: bucket, Key: key }),
        { expiresIn: 3600 },
      );

      const fileName =
        prefix && key.startsWith(prefix) ? key.slice(prefix.length) : path.basename(key);

      return {
        key,
        fileName,
        size: obj.Size ?? 0,
        lastModified: obj.LastModified
          ? obj.LastModified.toISOString()
          : new Date().toISOString(),
        eTag: obj.ETag?.replace(/"/g, ''),
        url,
        s3Uri: `s3://${bucket}/${key}`,
        isImage: isImageKey(key),
      };
    }),
  );
}

export async function uploadImageToS3(
  credentials: AwsCredentialsInput,
  bucket: string,
  rawPrefix: string | undefined,
  buffer: Buffer,
  originalFilename: string,
  mimeType: string,
): Promise<StoredImageItem> {
  const client = createS3Client(credentials);
  const prefix = normalizePrefix(rawPrefix);
  const safeName = sanitizeFileName(originalFilename);
  const uniquePrefix = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const key = `${prefix}${uniquePrefix}-${safeName}`;

  const putResult = await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: mimeType,
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );

  const url = await getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: bucket, Key: key }),
    { expiresIn: 3600 },
  );

  return {
    key,
    fileName: `${uniquePrefix}-${safeName}`,
    size: buffer.byteLength,
    lastModified: new Date().toISOString(),
    eTag: putResult.ETag?.replace(/"/g, ''),
    url,
    s3Uri: `s3://${bucket}/${key}`,
  };
}

export async function deleteImageFromS3(
  credentials: AwsCredentialsInput,
  bucket: string,
  key: string,
  rawPrefix?: string,
): Promise<void> {
  const prefix = normalizePrefix(rawPrefix);
  if (prefix && !key.startsWith(prefix)) {
    throw new Error('Cannot delete object outside the configured prefix.');
  }
  const client = createS3Client(credentials);
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}
