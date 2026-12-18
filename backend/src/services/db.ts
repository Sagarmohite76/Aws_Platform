import { Pool } from 'pg';

let pool: Pool | null = null;
let tableInitialized = false;
let pemTableInitialized = false;
let jenkinsTableInitialized = false;

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function getDbPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured on the backend.');
  }

  if (!pool) {
    const requiresSsl =
      connectionString.includes('sslmode=require') ||
      connectionString.includes('ssl=true');

    pool = new Pool({
      connectionString,
      ssl: requiresSsl ? { rejectUnauthorized: false } : false,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }

  return pool;
}

export async function ensureVaultTable(): Promise<void> {
  if (tableInitialized) return;

  const db = getDbPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS aws_credential_vaults (
      id UUID PRIMARY KEY,
      profile_name TEXT NOT NULL,
      profile_name_lower TEXT NOT NULL,
      account_id TEXT NOT NULL,
      arn TEXT NOT NULL,
      region TEXT NOT NULL,
      default_bucket TEXT,
      password_hash TEXT NOT NULL,
      kdf_salt TEXT NOT NULL,
      encrypted_credentials TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (account_id, profile_name_lower)
    );
  `);
  tableInitialized = true;
}

export async function ensureEc2PemTable(): Promise<void> {
  if (pemTableInitialized) return;

  await ensureVaultTable();
  const db = getDbPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS aws_ec2_pem_keys (
      id UUID PRIMARY KEY,
      vault_id UUID NOT NULL REFERENCES aws_credential_vaults(id) ON DELETE CASCADE,
      scope_type TEXT NOT NULL,
      scope_value TEXT NOT NULL,
      key_label TEXT NOT NULL,
      file_name TEXT NOT NULL,
      encrypted_pem TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (vault_id, scope_type, scope_value)
    );
  `);
  pemTableInitialized = true;
}

export async function ensureJenkinsPipelineTable(): Promise<void> {
  if (jenkinsTableInitialized) return;

  await ensureVaultTable();
  const db = getDbPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS aws_vault_jenkins_pipelines (
      id UUID PRIMARY KEY,
      vault_id UUID NOT NULL REFERENCES aws_credential_vaults(id) ON DELETE CASCADE,
      pipeline_name TEXT NOT NULL,
      repo_url TEXT,
      branch TEXT NOT NULL DEFAULT 'main',
      notes TEXT,
      encrypted_script TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  jenkinsTableInitialized = true;
}
