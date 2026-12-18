import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  createS3Bucket,
  deleteImageFromS3,
  deleteS3Bucket,
  getS3BucketSettings,
  listS3Buckets,
  listStoredImages,
  setS3BucketVersioning,
  testS3BucketAccess,
  uploadImageToS3,
  type StoredImageItem,
} from '../services/s3Service.js';
import { requireAwsSession, sendAwsError } from './authHelper.js';

const bucketNameSchema = z
  .string()
  .trim()
  .min(3, 'Bucket name must be 3-63 characters')
  .max(63, 'Bucket name must be 3-63 characters')
  .regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/, 'Invalid S3 bucket name format');

const testBucketSchema = z.object({
  bucket: bucketNameSchema,
  prefix: z.string().trim().optional(),
});

const createBucketSchema = z.object({
  bucket: bucketNameSchema,
});

export async function s3Routes(app: FastifyInstance): Promise<void> {
  app.get('/api/s3/buckets', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    try {
      const buckets = await listS3Buckets(session.credentials);
      return reply.code(200).send({ buckets });
    } catch (err) {
      return sendAwsError(reply, err, 's3:ListAllMyBuckets');
    }
  });

  app.post('/api/s3/buckets', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const parsed = createBucketSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid bucket name',
      });
    }

    try {
      const created = await createS3Bucket(session.credentials, parsed.data.bucket);
      return reply.code(201).send(created);
    } catch (err) {
      return sendAwsError(reply, err, 's3:CreateBucket');
    }
  });

  app.delete<{ Params: { bucket: string } }>(
    '/api/s3/buckets/:bucket',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const parsedBucket = bucketNameSchema.safeParse(request.params.bucket);
      if (!parsedBucket.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: parsedBucket.error.issues[0]?.message ?? 'Invalid bucket name',
        });
      }

      try {
        await deleteS3Bucket(session.credentials, parsedBucket.data);
        return reply.code(200).send({ deleted: true, bucket: parsedBucket.data });
      } catch (err) {
        return sendAwsError(reply, err, `s3:DeleteBucket (${parsedBucket.data})`);
      }
    },
  );

  app.get<{ Params: { bucket: string } }>(
    '/api/s3/buckets/:bucket/settings',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const parsedBucket = bucketNameSchema.safeParse(request.params.bucket);
      if (!parsedBucket.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Valid bucket name is required.',
        });
      }

      try {
        const settings = await getS3BucketSettings(
          session.credentials,
          parsedBucket.data,
        );
        return reply.code(200).send({ settings });
      } catch (err) {
        return sendAwsError(reply, err, `s3:GetBucketSettings (${parsedBucket.data})`);
      }
    },
  );

  app.patch<{ Params: { bucket: string } }>(
    '/api/s3/buckets/:bucket/versioning',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const parsedBucket = bucketNameSchema.safeParse(request.params.bucket);
      const schema = z.object({ enabled: z.boolean() });
      const parsedBody = schema.safeParse(request.body);
      if (!parsedBucket.success || !parsedBody.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Valid bucket name and boolean "enabled" flag are required.',
        });
      }

      try {
        const result = await setS3BucketVersioning(
          session.credentials,
          parsedBucket.data,
          parsedBody.data.enabled,
        );
        return reply.code(200).send(result);
      } catch (err) {
        return sendAwsError(reply, err, `s3:PutBucketVersioning (${parsedBucket.data})`);
      }
    },
  );

  app.post('/api/s3/test-bucket', async (request, reply) => {
    const session = requireAwsSession(request, reply);
    if (!session) return;

    const parsed = testBucketSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: parsed.error.issues[0]?.message ?? 'Invalid bucket configuration',
      });
    }

    const result = await testS3BucketAccess(
      session.credentials,
      parsed.data.bucket,
      parsed.data.prefix,
    );
    return reply.code(200).send(result);
  });

  app.get<{ Querystring: { bucket?: string; prefix?: string; mode?: string } }>(
    '/api/s3/images',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const parsedBucket = bucketNameSchema.safeParse(request.query?.bucket);
      if (!parsedBucket.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Valid "bucket" query parameter is required.',
        });
      }

      const imagesOnly = request.query?.mode !== 'all';

      try {
        const images = await listStoredImages(
          session.credentials,
          parsedBucket.data,
          request.query?.prefix,
          imagesOnly,
        );
        return reply.code(200).send({ images });
      } catch (err) {
        return sendAwsError(reply, err, `s3:ListBucket (${parsedBucket.data})`);
      }
    },
  );

  app.post<{ Querystring: { bucket?: string; prefix?: string; mode?: string } }>(
    '/api/s3/images',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const parsedBucket = bucketNameSchema.safeParse(request.query?.bucket);
      if (!parsedBucket.success) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Valid "bucket" query parameter is required.',
        });
      }

      if (!request.isMultipart()) {
        return reply.code(400).send({
          error: 'BadRequest',
          message: 'Expected multipart/form-data upload.',
        });
      }

      const allowAllFiles = request.query?.mode === 'all';
      const uploaded: StoredImageItem[] = [];
      const errors: Array<{ filename: string; reason: string }> = [];

      try {
        const parts = request.parts();
        for await (const part of parts) {
          if (part.type !== 'file') continue;

          const filename = part.filename || 'unnamed-file';
          const mimeType = part.mimetype || 'application/octet-stream';

          if (!allowAllFiles && !ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
            await part.toBuffer();
            errors.push({
              filename,
              reason: `Unsupported type "${mimeType}". Allowed: JPEG, PNG, GIF, WebP, AVIF, SVG (or switch to All Objects mode).`,
            });
            continue;
          }

          const buffer = await part.toBuffer();
          if (buffer.byteLength === 0) {
            errors.push({ filename, reason: 'File is empty.' });
            continue;
          }

          try {
            const item = await uploadImageToS3(
              session.credentials,
              parsedBucket.data,
              request.query?.prefix,
              buffer,
              filename,
              mimeType,
            );
            uploaded.push(item);
          } catch (err) {
            errors.push({
              filename,
              reason: err instanceof Error ? err.message : 'Upload failed',
            });
          }
        }

        if (uploaded.length === 0 && errors.length === 0) {
          return reply.code(400).send({
            error: 'NoFiles',
            message: 'No files were included in the upload request.',
          });
        }

        return reply.code(uploaded.length > 0 ? 201 : 400).send({ uploaded, errors });
      } catch (err) {
        return sendAwsError(reply, err, 's3:PutObject');
      }
    },
  );

  app.delete<{ Querystring: { bucket?: string; key?: string; prefix?: string } }>(
    '/api/s3/images',
    async (request, reply) => {
      const session = requireAwsSession(request, reply);
      if (!session) return;

      const parsedBucket = bucketNameSchema.safeParse(request.query?.bucket);
      const key = request.query?.key?.trim();
      if (!parsedBucket.success || !key) {
        return reply.code(400).send({
          error: 'ValidationError',
          message: 'Both "bucket" and "key" query parameters are required.',
        });
      }

      try {
        await deleteImageFromS3(
          session.credentials,
          parsedBucket.data,
          key,
          request.query?.prefix,
        );
        return reply.code(200).send({ deleted: true, key });
      } catch (err) {
        return sendAwsError(reply, err, 's3:DeleteObject');
      }
    },
  );
}
