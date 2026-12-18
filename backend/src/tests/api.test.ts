import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildApp } from '../createApp.js';
import {
  activateVerificationToken,
  createPendingVerification,
  getActiveSession,
  revokeSession,
  updateSessionRegion,
} from '../services/sessionStore.js';
import {
  decryptCredentialsWithPassword,
  encryptCredentialsWithPassword,
  hashVaultPassword,
  verifyVaultPassword,
} from '../services/vaultService.js';

describe('AWS Student Console Backend API', () => {
  it('returns health status on GET /api/health', async () => {
    const app = await buildApp({ logger: false });
    const res = await app.inject({
      method: 'GET',
      url: '/api/health',
    });

    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'aws-student-console-backend');
    await app.close();
  });

  it('validates AWS credential fields on POST /api/aws/verify', async () => {
    const app = await buildApp({ logger: false });
    const res = await app.inject({
      method: 'POST',
      url: '/api/aws/verify',
      payload: {
        accessKeyId: 'short',
        secretAccessKey: 'short',
        region: 'INVALID REGION',
        defaultBucket: 'A',
      },
    });

    assert.equal(res.statusCode, 400);
    const body = res.json();
    assert.equal(body.success, false);
    assert.ok(body.fieldErrors.accessKeyId);
    assert.ok(body.fieldErrors.secretAccessKey);
    assert.ok(body.fieldErrors.region);
    assert.ok(body.fieldErrors.defaultBucket);
    await app.close();
  });

  it('blocks activating an invalid verification token on POST /api/aws/activate', async () => {
    const app = await buildApp({ logger: false });
    const res = await app.inject({
      method: 'POST',
      url: '/api/aws/activate',
      payload: {
        verificationToken: 'non-existent-token',
      },
    });

    assert.equal(res.statusCode, 400);
    const body = res.json();
    assert.equal(body.error, 'InvalidOrExpiredToken');
    await app.close();
  });

  it('rejects unauthenticated access across all AWS service routes', async () => {
    const app = await buildApp({ logger: false });
    const protectedEndpoints: Array<{ method: 'GET' | 'POST' | 'DELETE'; url: string }> = [
      { method: 'GET', url: '/api/aws/overview' },
      { method: 'GET', url: '/api/s3/buckets' },
      { method: 'GET', url: '/api/s3/images?bucket=test-bucket' },
      { method: 'GET', url: '/api/lambda/functions' },
      { method: 'POST', url: '/api/lambda/functions/my-fn/invoke' },
      { method: 'GET', url: '/api/rds/resources' },
      { method: 'GET', url: '/api/dynamodb/tables' },
      { method: 'GET', url: '/api/ec2/instances' },
      { method: 'GET', url: '/api/ecr/repositories' },
      { method: 'GET', url: '/api/eks/clusters' },
      { method: 'GET', url: '/api/billing/credits' },
      { method: 'GET', url: '/api/messaging/sqs/queues' },
      { method: 'GET', url: '/api/messaging/sns/topics' },
      { method: 'GET', url: '/api/logs/groups' },
      { method: 'GET', url: '/api/iam/summary' },
    ];

    for (const ep of protectedEndpoints) {
      const res = await app.inject({ method: ep.method, url: ep.url });
      assert.equal(res.statusCode, 401, `Expected 401 for ${ep.method} ${ep.url}`);
    }

    await app.close();
  });

  it('handles unreachable endpoint cleanly during POST /api/aws/verify', async () => {
    const app = await buildApp({ logger: false });
    const res = await app.inject({
      method: 'POST',
      url: '/api/aws/verify',
      payload: {
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        region: 'us-east-1',
        endpoint: 'http://127.0.0.1:59999',
        forcePathStyle: true,
      },
    });

    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.success, false);
    assert.equal(body.verificationToken, undefined);
    assert.equal(body.probes[0].service, 'sts');
    assert.equal(body.probes[0].status, 'error');
    await app.close();
  });

  it('seals, activates, switches region, and revokes encrypted sessions', () => {
    const verifyToken = createPendingVerification(
      {
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        region: 'us-east-1',
        forcePathStyle: false,
      },
      {
        accountId: '123456789012',
        arn: 'arn:aws:iam::123456789012:user/Student',
        userId: 'AIDAEXAMPLE',
      },
    );

    const session = activateVerificationToken(verifyToken);
    assert.ok(session);
    assert.equal(session.region, 'us-east-1');
    assert.equal(activateVerificationToken(verifyToken), null);

    const active = getActiveSession(session.sessionId);
    assert.ok(active);
    assert.equal(active.identity.accountId, '123456789012');

    const updated = updateSessionRegion(session.sessionId, 'ap-south-1');
    assert.ok(updated);
    assert.equal(updated.region, 'ap-south-1');

    assert.equal(revokeSession(updated.sessionId), true);
    assert.equal(getActiveSession(updated.sessionId), null);
  });

  it('serves Swagger UI and OpenAPI specification at /docs and /docs/json', async () => {
    const app = await buildApp({ logger: false });
    await app.ready();

    const uiRes = await app.inject({ method: 'GET', url: '/docs' });
    assert.ok(
      uiRes.statusCode === 200 || uiRes.statusCode === 302,
      `Expected 200 or 302 for /docs, got ${uiRes.statusCode}`,
    );

    const specRes = await app.inject({ method: 'GET', url: '/docs/json' });
    assert.equal(specRes.statusCode, 200);
    const spec = specRes.json();
    assert.equal(spec.info.title, 'AWS Student Studio API');
    assert.ok(spec.paths['/api/health']);
    assert.ok(spec.paths['/api/aws/verify']);
    assert.ok(spec.paths['/api/ecr/repositories']);
    assert.ok(spec.paths['/api/eks/clusters']);
    assert.ok(spec.paths['/api/billing/credits']);
    assert.ok(spec.paths['/api/vault/status']);
    assert.ok(spec.paths['/api/vault/save']);
    assert.ok(spec.paths['/api/vault/login']);
    assert.deepEqual(spec.paths['/api/s3/buckets'].get.tags, ['Amazon S3']);

    await app.close();
  });

  it('hashes passwords and encrypts/decrypts IAM keys with AES-256-GCM', () => {
    const hash = hashVaultPassword('MyStrongPass123');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(verifyVaultPassword('MyStrongPass123', hash), true);
    assert.equal(verifyVaultPassword('WrongPass', hash), false);

    const sampleCreds = {
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      region: 'us-east-1',
      forcePathStyle: false,
    };
    const kdfSalt = '0123456789abcdef0123456789abcdef';
    const encrypted = encryptCredentialsWithPassword(
      sampleCreds,
      'MyStrongPass123',
      kdfSalt,
    );

    assert.ok(encrypted.startsWith('v1.'));
    assert.equal(encrypted.includes('AKIAIOSFODNN7EXAMPLE'), false);
    assert.equal(encrypted.includes('wJalrXUtnFEMI'), false);

    const decrypted = decryptCredentialsWithPassword(
      encrypted,
      'MyStrongPass123',
      kdfSalt,
    );
    assert.deepEqual(decrypted, sampleCreds);
    assert.equal(
      decryptCredentialsWithPassword(encrypted, 'WrongPass', kdfSalt),
      null,
    );
  });

  it('validates vault routes on GET /api/vault/status and POST /api/vault/login', async () => {
    const app = await buildApp({ logger: false });

    const statusRes = await app.inject({ method: 'GET', url: '/api/vault/status' });
    assert.equal(statusRes.statusCode, 200);
    assert.equal(typeof statusRes.json().configured, 'boolean');

    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/vault/login',
      payload: { password: 'only-password-no-profile' },
    });
    assert.ok(badLogin.statusCode === 400 || badLogin.statusCode === 503);

    await app.close();
  });
});
