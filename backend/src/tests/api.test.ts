import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildApp } from '../createApp.js';
import {
  activateVerificationToken,
  createActiveSession,
  createPendingVerification,
  getActiveSession,
  revokeSession,
  updateSessionRegion,
} from '../services/sessionStore.js';
import {
  decryptPemForVault,
  encryptPemForVault,
} from '../services/ec2PemService.js';
import {
  decryptJenkinsPipelineScript,
  encryptJenkinsPipelineScript,
} from '../services/jenkinsPipelineService.js';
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
    const protectedEndpoints: Array<{
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      url: string;
    }> = [
      { method: 'GET', url: '/api/aws/overview' },
      { method: 'GET', url: '/api/s3/buckets' },
      { method: 'DELETE', url: '/api/s3/buckets/test-bucket' },
      { method: 'GET', url: '/api/s3/buckets/test-bucket/settings' },
      { method: 'PATCH', url: '/api/s3/buckets/test-bucket/versioning' },
      { method: 'GET', url: '/api/s3/images?bucket=test-bucket' },
      { method: 'GET', url: '/api/lambda/functions' },
      { method: 'POST', url: '/api/lambda/functions' },
      { method: 'PATCH', url: '/api/lambda/functions/my-fn/config' },
      { method: 'PUT', url: '/api/lambda/functions/my-fn/code' },
      { method: 'DELETE', url: '/api/lambda/functions/my-fn' },
      { method: 'POST', url: '/api/lambda/functions/my-fn/invoke' },
      { method: 'GET', url: '/api/rds/resources' },
      { method: 'POST', url: '/api/rds/instances/my-db/snapshots' },
      { method: 'GET', url: '/api/dynamodb/tables' },
      { method: 'POST', url: '/api/dynamodb/tables/my-tbl/query' },
      { method: 'DELETE', url: '/api/dynamodb/tables/my-tbl' },
      { method: 'GET', url: '/api/ec2/instances' },
      { method: 'GET', url: '/api/ec2/metadata' },
      { method: 'POST', url: '/api/ec2/instances' },
      { method: 'POST', url: '/api/ec2/security-groups/sg-123/rules' },
      { method: 'DELETE', url: '/api/ec2/security-groups/sg-123/rules' },
      { method: 'POST', url: '/api/ec2/elastic-ips' },
      { method: 'POST', url: '/api/ec2/elastic-ips/eipalloc-123/associate' },
      { method: 'POST', url: '/api/ec2/elastic-ips/disassociate' },
      { method: 'DELETE', url: '/api/ec2/elastic-ips/eipalloc-123' },
      { method: 'GET', url: '/api/ec2/pem-keys' },
      { method: 'POST', url: '/api/ec2/pem-keys' },
      { method: 'GET', url: '/api/ecr/repositories' },
      { method: 'PATCH', url: '/api/ecr/repositories/my-repo/settings' },
      { method: 'DELETE', url: '/api/ecr/repositories/my-repo/images?digest=sha256:abc' },
      { method: 'GET', url: '/api/ecr/repositories/my-repo/scan-findings?digest=sha256:abc' },
      { method: 'GET', url: '/api/eks/metadata' },
      { method: 'GET', url: '/api/eks/clusters' },
      { method: 'POST', url: '/api/eks/clusters' },
      { method: 'DELETE', url: '/api/eks/clusters/c1' },
      { method: 'PATCH', url: '/api/eks/clusters/c1/config' },
      { method: 'POST', url: '/api/eks/clusters/c1/nodegroups' },
      { method: 'DELETE', url: '/api/eks/clusters/c1/nodegroups/ng1' },
      { method: 'PATCH', url: '/api/eks/clusters/c1/nodegroups/ng1/scale' },
      { method: 'POST', url: '/api/eks/clusters/c1/addons' },
      { method: 'DELETE', url: '/api/eks/clusters/c1/addons/vpc-cni' },
      { method: 'GET', url: '/api/billing/credits' },
      { method: 'GET', url: '/api/jenkins/pipelines' },
      { method: 'POST', url: '/api/jenkins/pipelines' },
      { method: 'GET', url: '/api/messaging/sqs/queues' },
      { method: 'POST', url: '/api/messaging/sqs/queues' },
      { method: 'DELETE', url: '/api/messaging/sqs/queues?queueUrl=https://sqs.us-east-1.amazonaws.com/1/q' },
      { method: 'POST', url: '/api/messaging/sqs/purge' },
      { method: 'POST', url: '/api/messaging/sqs/delete-message' },
      { method: 'GET', url: '/api/messaging/sns/topics' },
      { method: 'POST', url: '/api/messaging/sns/topics' },
      { method: 'DELETE', url: '/api/messaging/sns/topics?topicArn=arn:aws:sns:us-east-1:1:t' },
      { method: 'GET', url: '/api/messaging/sns/subscriptions?topicArn=arn:aws:sns:us-east-1:1:t' },
      { method: 'POST', url: '/api/messaging/sns/subscribe' },
      { method: 'GET', url: '/api/logs/groups' },
      { method: 'POST', url: '/api/logs/groups' },
      { method: 'DELETE', url: '/api/logs/groups?groupName=/aws/test' },
      { method: 'PUT', url: '/api/logs/retention' },
      { method: 'GET', url: '/api/logs/filter?groupName=/aws/test' },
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
    assert.equal(spec.info.title, 'AWS Platform API');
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

  it('rejects temporary sessions from EC2 PEM vault storage and encrypts PEMs per vault', async () => {
    const app = await buildApp({ logger: false });
    const tempSession = createActiveSession(
      {
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        region: 'us-east-1',
        forcePathStyle: false,
      },
      {
        accountId: '123456789012',
        arn: 'arn:aws:iam::123456789012:user/TempUser',
        userId: 'AIDAEXAMPLE',
      },
    );
    assert.equal(tempSession.vaultId, undefined);

    const getRes = await app.inject({
      method: 'GET',
      url: '/api/ec2/pem-keys',
      headers: { 'x-aws-session': tempSession.sessionId },
    });
    assert.equal(getRes.statusCode, 403);
    assert.equal(getRes.json().error, 'VaultSessionRequired');

    const postRes = await app.inject({
      method: 'POST',
      url: '/api/ec2/pem-keys',
      headers: { 'x-aws-session': tempSession.sessionId },
      payload: {
        scopeType: 'instance_id',
        scopeValue: 'i-123456',
        fileName: 'lab.pem',
        pemContent: '-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----',
      },
    });
    assert.equal(postRes.statusCode, 403);
    assert.equal(postRes.json().error, 'VaultSessionRequired');

    // Vault PEM encryption & vault-binding check
    const samplePem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----';
    const vaultA = '11111111-1111-4111-8111-111111111111';
    const vaultB = '22222222-2222-4222-8222-222222222222';
    const cipher = encryptPemForVault(samplePem, vaultA);
    assert.ok(cipher.startsWith('v1.'));
    assert.equal(cipher.includes('BEGIN RSA PRIVATE KEY'), false);
    assert.equal(decryptPemForVault(cipher, vaultA), samplePem);
    assert.equal(decryptPemForVault(cipher, vaultB), null);

    // Vault-only Jenkins pipelines gate + encryption + expired IAM session metadata
    const jenkinsTempRes = await app.inject({
      method: 'GET',
      url: '/api/jenkins/pipelines',
      headers: { 'x-aws-session': tempSession.sessionId },
    });
    assert.equal(jenkinsTempRes.statusCode, 403);
    assert.equal(jenkinsTempRes.json().error, 'VaultSessionRequired');

    const jenkinsScript = 'pipeline { agent any stages { stage("Build") { steps { sh "npm test" } } } }';
    const jenkinsCipher = encryptJenkinsPipelineScript(jenkinsScript, vaultA);
    assert.ok(jenkinsCipher.startsWith('v1.'));
    assert.equal(jenkinsCipher.includes('pipeline'), false);
    assert.equal(decryptJenkinsPipelineScript(jenkinsCipher, vaultA), jenkinsScript);
    assert.equal(decryptJenkinsPipelineScript(jenkinsCipher, vaultB), null);

    const expiredIamVaultSession = createActiveSession(
      {
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        region: 'us-east-1',
        forcePathStyle: false,
      },
      {
        accountId: '123456789012',
        arn: 'arn:aws:iam::123456789012:user/VaultUser',
        userId: 'VaultCached',
      },
      vaultA,
      { iamValid: false, iamWarning: 'InvalidClientTokenId: security token expired' },
    );
    assert.equal(expiredIamVaultSession.vaultId, vaultA);
    assert.equal(expiredIamVaultSession.iamValid, false);
    const switchedExpired = updateSessionRegion(expiredIamVaultSession.sessionId, 'ap-south-1');
    assert.ok(switchedExpired);
    assert.equal(switchedExpired.vaultId, vaultA);
    assert.equal(switchedExpired.iamValid, false);

    await app.close();
  });
});
