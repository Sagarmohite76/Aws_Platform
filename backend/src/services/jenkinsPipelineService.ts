import crypto from 'node:crypto';
import { ensureJenkinsPipelineTable, getDbPool } from './db.js';
import { decryptForVault, encryptForVault } from './vaultCrypto.js';

const JENKINS_CRYPTO_DOMAIN = 'aws-platform-jenkins-v1';

export interface JenkinsPipelineItem {
  id: string;
  pipelineName: string;
  repoUrl?: string;
  branch: string;
  notes?: string;
  scriptContent: string;
  createdAt: string;
  updatedAt: string;
}

interface JenkinsPipelineRow {
  id: string;
  vault_id: string;
  pipeline_name: string;
  repo_url: string | null;
  branch: string;
  notes: string | null;
  encrypted_script: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export function encryptJenkinsPipelineScript(
  scriptContent: string,
  vaultId: string,
): string {
  return encryptForVault(scriptContent, vaultId, JENKINS_CRYPTO_DOMAIN);
}

export function decryptJenkinsPipelineScript(
  encryptedBlob: string,
  vaultId: string,
): string | null {
  return decryptForVault(encryptedBlob, vaultId, JENKINS_CRYPTO_DOMAIN);
}

function mapRow(row: JenkinsPipelineRow): JenkinsPipelineItem {
  const decrypted = decryptJenkinsPipelineScript(row.encrypted_script, row.vault_id);
  return {
    id: row.id,
    pipelineName: row.pipeline_name,
    repoUrl: row.repo_url ?? undefined,
    branch: row.branch || 'main',
    notes: row.notes ?? undefined,
    scriptContent: decrypted ?? '// Unable to decrypt stored Jenkinsfile',
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listJenkinsPipelinesForVault(
  vaultId: string,
): Promise<JenkinsPipelineItem[]> {
  await ensureJenkinsPipelineTable();
  const db = getDbPool();
  const res = await db.query<JenkinsPipelineRow>(
    `
      SELECT id, vault_id, pipeline_name, repo_url, branch, notes, encrypted_script, created_at, updated_at
      FROM aws_vault_jenkins_pipelines
      WHERE vault_id = $1
      ORDER BY updated_at DESC;
    `,
    [vaultId],
  );
  return res.rows.map(mapRow);
}

export async function saveJenkinsPipelineForVault(params: {
  vaultId: string;
  id?: string;
  pipelineName: string;
  repoUrl?: string;
  branch?: string;
  notes?: string;
  scriptContent: string;
}): Promise<JenkinsPipelineItem> {
  await ensureJenkinsPipelineTable();
  const db = getDbPool();

  const encryptedScript = encryptJenkinsPipelineScript(
    params.scriptContent,
    params.vaultId,
  );
  const targetId = params.id?.trim() || crypto.randomUUID();
  const cleanName = params.pipelineName.trim();
  const cleanRepo = params.repoUrl?.trim() || null;
  const cleanBranch = params.branch?.trim() || 'main';
  const cleanNotes = params.notes?.trim() || null;

  if (params.id?.trim()) {
    const upd = await db.query<JenkinsPipelineRow>(
      `
        UPDATE aws_vault_jenkins_pipelines
        SET
          pipeline_name = $3,
          repo_url = $4,
          branch = $5,
          notes = $6,
          encrypted_script = $7,
          updated_at = NOW()
        WHERE id = $1 AND vault_id = $2
        RETURNING id, vault_id, pipeline_name, repo_url, branch, notes, encrypted_script, created_at, updated_at;
      `,
      [
        targetId,
        params.vaultId,
        cleanName,
        cleanRepo,
        cleanBranch,
        cleanNotes,
        encryptedScript,
      ],
    );
    if (upd.rows[0]) {
      return mapRow(upd.rows[0]);
    }
  }

  const ins = await db.query<JenkinsPipelineRow>(
    `
      INSERT INTO aws_vault_jenkins_pipelines (
        id,
        vault_id,
        pipeline_name,
        repo_url,
        branch,
        notes,
        encrypted_script,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
      RETURNING id, vault_id, pipeline_name, repo_url, branch, notes, encrypted_script, created_at, updated_at;
    `,
    [
      targetId,
      params.vaultId,
      cleanName,
      cleanRepo,
      cleanBranch,
      cleanNotes,
      encryptedScript,
    ],
  );
  return mapRow(ins.rows[0]);
}

export async function deleteJenkinsPipelineForVault(params: {
  vaultId: string;
  pipelineId: string;
}): Promise<boolean> {
  await ensureJenkinsPipelineTable();
  const db = getDbPool();
  const res = await db.query(
    `DELETE FROM aws_vault_jenkins_pipelines WHERE id = $1 AND vault_id = $2`,
    [params.pipelineId, params.vaultId],
  );
  return (res.rowCount ?? 0) > 0;
}
