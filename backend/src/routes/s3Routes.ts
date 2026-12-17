import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  createS3Bucket,
  deleteImageFromS3,
  listS3Buckets,
  listStoredImages,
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

  app.get<{ Querystring: { bucket?: string; prefix?: string } }>(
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

      try {
        const images = await listStoredImages(
          session.credentials,
          parsedBucket.data,
          request.query?.prefix,
        );
        return reply.code(200).send({ images });
      } catch (err) {
        return sendAwsError(reply, err, `s3:ListBucket (${parsedBucket.data})`);
      }
    },
  );

  app.post<{ Querystring: { bucket?: string; prefix?: string } }>(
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

      const uploaded: StoredImageItem[] = [];
      const errors: Array<{ filename: string; reason: string }> = [];

      try {
        const parts = request.parts();
        for await (const part of parts) {
          if (part.type !== 'file') continue;

          const filename = part.filename || 'unnamed-image';
          const mimeType = part.mimetype;

          if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
            await part.toBuffer();
            errors.push({
              filename,
              reason: `Unsupported type "${mimeType}". Allowed: JPEG, PNG, GIF, WebP, AVIF, SVG.`,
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
            message: 'No image files were included in the upload request.',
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
