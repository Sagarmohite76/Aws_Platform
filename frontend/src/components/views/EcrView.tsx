import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Box,
  Check,
  Copy,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  createEcrRepository,
  deleteEcrImage,
  deleteEcrRepository,
  getEcrImageScanFindings,
  listEcrImages,
  listEcrRepositories,
  updateEcrRepositorySettings,
} from '../../api/client';
import type {
  AwsSessionInfo,
  EcrImageSummary,
  EcrRepositorySummary,
  EcrScanSummary,
} from '../../types/aws';

interface EcrViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function EcrView({ session, onSessionExpired }: EcrViewProps) {
  const [repos, setRepos] = useState<EcrRepositorySummary[]>([]);
  const [selected, setSelected] = useState<EcrRepositorySummary | null>(null);
  const [images, setImages] = useState<EcrImageSummary[]>([]);
  const [scanMap, setScanMap] = useState<Record<string, EcrScanSummary>>({});
  const [loading, setLoading] = useState(true);
  const [loadingImages, setLoadingImages] = useState(false);

  const [newRepoName, setNewRepoName] = useState('');
  const [scanOnPush, setScanOnPush] = useState(true);
  const [creating, setCreating] = useState(false);
  const [confirmDeleteImage, setConfirmDeleteImage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleAuth = useCallback(
    (err: unknown) => {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return true;
      }
      return false;
    },
    [onSessionExpired],
  );

  const loadRepos = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listEcrRepositories(session.sessionId);
      setRepos(list);
      setSelected((prev) => {
        if (prev) {
          return list.find((r) => r.repositoryName === prev.repositoryName) ?? list[0] ?? null;
        }
        return list[0] ?? null;
      });
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to list ECR repositories.');
      }
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, handleAuth]);

  const loadImages = useCallback(
    async (repoName: string) => {
      setLoadingImages(true);
      setScanMap({});
      setConfirmDeleteImage(null);
      try {
        const imgs = await listEcrImages(session.sessionId, repoName);
        setImages(imgs);
      } catch (err) {
        if (!handleAuth(err)) {
          setError(err instanceof Error ? err.message : 'Failed to load ECR images.');
        }
      } finally {
        setLoadingImages(false);
      }
    },
    [session.sessionId, handleAuth],
  );

  useEffect(() => {
    loadRepos();
  }, [loadRepos, session.region]);

  useEffect(() => {
    if (selected) {
      loadImages(selected.repositoryName);
    } else {
      setImages([]);
    }
  }, [selected, loadImages]);

  async function handleCreateRepo(e: FormEvent) {
    e.preventDefault();
    if (!newRepoName.trim()) return;
    setCreating(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const created = await createEcrRepository(
        session.sessionId,
        newRepoName.trim(),
        scanOnPush,
      );
      setSuccessMsg(`Created ECR repository "${created.repositoryName}".`);
      setNewRepoName('');
      await loadRepos();
      setSelected(created);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to create repository.');
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteRepo(repoName: string) {
    setError(null);
    setSuccessMsg(null);
    try {
      await deleteEcrRepository(session.sessionId, repoName, true);
      setSuccessMsg(`Deleted ECR repository "${repoName}".`);
      setSelected(null);
      await loadRepos();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to delete repository.');
      }
    }
  }

  async function handleToggleRepoSettings(patch: {
    scanOnPush?: boolean;
    imageTagMutability?: 'MUTABLE' | 'IMMUTABLE';
  }) {
    if (!selected) return;
    setError(null);
    try {
      await updateEcrRepositorySettings(
        session.sessionId,
        selected.repositoryName,
        patch,
      );
      setSuccessMsg(`Updated ECR settings for "${selected.repositoryName}".`);
      await loadRepos();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to update repository settings.');
      }
    }
  }

  async function handleDeleteImage(digest: string) {
    if (!selected) return;
    setError(null);
    try {
      await deleteEcrImage(session.sessionId, selected.repositoryName, digest);
      setSuccessMsg(`Deleted image ${digest.slice(0, 18)}...`);
      setConfirmDeleteImage(null);
      await loadImages(selected.repositoryName);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to delete image.');
      }
    }
  }

  async function handleScanFindings(digest: string) {
    if (!selected) return;
    setError(null);
    try {
      const scan = await getEcrImageScanFindings(
        session.sessionId,
        selected.repositoryName,
        digest,
      );
      setScanMap((prev) => ({ ...prev, [digest]: scan }));
    } catch (err) {
      if (!handleAuth(err)) {
        setError(
          err instanceof Error
            ? err.message
            : 'No scan findings recorded yet (push or trigger a scan first).',
        );
      }
    }
  }

  async function copyText(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1800);
    } catch {
      // ignore
    }
  }

  const dockerCommands = selected
    ? [
        `aws ecr get-login-password --region ${session.region} | docker login --username AWS --password-stdin ${selected.repositoryUri.split('/')[0]}`,
        `docker build -t ${selected.repositoryName} .`,
        `docker tag ${selected.repositoryName}:latest ${selected.repositoryUri}:latest`,
        `docker push ${selected.repositoryUri}:latest`,
      ].join('\n')
    : '';

  return (
    <div className="view-stack">
      <section className="card toolbar-card">
        <div>
          <h3>Amazon ECR Container Repositories ({repos.length})</h3>
          <p className="muted">
            Manage container repositories, tag immutability, vulnerability scan findings, and image cleanup in {session.region}.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={loadRepos}
          disabled={loading}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          Refresh
        </button>
      </section>

      {successMsg && (
        <div className="alert alert-success dismissible">
          <span>{successMsg}</span>
          <button type="button" className="icon-btn" onClick={() => setSuccessMsg(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      {error && (
        <div className="alert alert-error">
          <XCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      <div className="master-detail">
        <section className="card">
          <h3>Repositories</h3>

          <form onSubmit={handleCreateRepo} className="form-grid" style={{ marginTop: '0.75rem' }}>
            <input
              type="text"
              placeholder="new-app-repo"
              value={newRepoName}
              onChange={(e) => setNewRepoName(e.target.value)}
            />
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={scanOnPush}
                onChange={(e) => setScanOnPush(e.target.checked)}
              />
              <span>Scan images on push</span>
            </label>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={creating || !newRepoName.trim()}
            >
              <Plus size={14} /> {creating ? 'Creating...' : 'Create Repository'}
            </button>
          </form>

          {loading ? (
            <div className="empty-box-sm">
              <Loader2 size={24} className="spin" />
            </div>
          ) : repos.length === 0 ? (
            <div className="empty-box-sm">
              <Box size={28} />
              <p>No ECR repositories in {session.region}.</p>
            </div>
          ) : (
            <ul className="resource-list">
              {repos.map((r) => (
                <li key={r.repositoryArn}>
                  <button
                    type="button"
                    className={`resource-item ${
                      selected?.repositoryName === r.repositoryName ? 'active' : ''
                    }`}
                    onClick={() => setSelected(r)}
                  >
                    <div className="resource-item-title">{r.repositoryName}</div>
                    <div className="resource-item-meta">
                      <span className="tag">{r.imageTagMutability}</span>
                      <span>{r.scanOnPush ? 'Scan on push' : 'No auto scan'}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          {!selected ? (
            <div className="empty-box-sm">
              <Box size={30} />
              <p>Select or create an ECR repository to inspect images and Docker push commands.</p>
            </div>
          ) : (
            <div className="detail-stack">
              <div className="detail-header">
                <div>
                  <h3>{selected.repositoryName}</h3>
                  <p className="muted mono">{selected.repositoryUri}</p>
                </div>
                <div className="toolbar-right">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      handleToggleRepoSettings({ scanOnPush: !selected.scanOnPush })
                    }
                  >
                    Scan: {selected.scanOnPush ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      handleToggleRepoSettings({
                        imageTagMutability:
                          selected.imageTagMutability === 'MUTABLE'
                            ? 'IMMUTABLE'
                            : 'MUTABLE',
                      })
                    }
                  >
                    {selected.imageTagMutability}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => copyText(selected.repositoryUri, 'uri')}
                  >
                    {copiedId === 'uri' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedId === 'uri' ? 'Copied URI' : 'Copy URI'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() => handleDeleteRepo(selected.repositoryName)}
                  >
                    <Trash2 size={14} /> Delete Repo
                  </button>
                </div>
              </div>

              <div className="code-panel">
                <div className="code-panel-bar">
                  <span>
                    <Terminal size={13} /> Docker Login, Build & Push Commands
                  </span>
                  <button
                    type="button"
                    className="btn-chip"
                    onClick={() => copyText(dockerCommands, 'docker')}
                  >
                    {copiedId === 'docker' ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === 'docker' ? 'Copied' : 'Copy Commands'}
                  </button>
                </div>
                <pre>{dockerCommands}</pre>
              </div>

              <div>
                <div className="section-head" style={{ marginBottom: '0.6rem' }}>
                  <h4>Container Images ({images.length})</h4>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => loadImages(selected.repositoryName)}
                    disabled={loadingImages}
                  >
                    <RefreshCw size={13} className={loadingImages ? 'spin' : ''} />
                    Reload
                  </button>
                </div>

                {loadingImages ? (
                  <div className="empty-box-sm">
                    <Loader2 size={22} className="spin" />
                  </div>
                ) : images.length === 0 ? (
                  <p className="muted">No container images pushed to this repository yet.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Tags</th>
                          <th>Size</th>
                          <th>Digest</th>
                          <th>Scan / Pushed</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {images.map((img) => {
                          const scan = scanMap[img.imageDigest];
                          return (
                            <tr key={img.imageDigest}>
                              <td>
                                <div className="tag-row" style={{ marginTop: 0 }}>
                                  {img.imageTags.map((t) => (
                                    <span key={t} className="tag">
                                      {t}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td>{formatMb(img.imageSizeInBytes)}</td>
                              <td className="mono">{img.imageDigest.slice(0, 20)}...</td>
                              <td>
                                {scan ? (
                                  <div className="muted-xs">
                                    <strong>{scan.status}</strong>:{' '}
                                    {Object.keys(scan.findingSeverityCounts).length > 0
                                      ? Object.entries(scan.findingSeverityCounts)
                                          .map(([k, v]) => `${k}:${v}`)
                                          .join(', ')
                                      : '0 findings'}
                                  </div>
                                ) : (
                                  <span className="muted-xs">
                                    {img.imagePushedAt
                                      ? new Date(img.imagePushedAt).toLocaleDateString()
                                      : '-'}
                                  </span>
                                )}
                              </td>
                              <td>
                                <div className="toolbar-right">
                                  <button
                                    type="button"
                                    className="btn-chip"
                                    onClick={() => handleScanFindings(img.imageDigest)}
                                    title="Inspect vulnerability findings"
                                  >
                                    <ShieldAlert size={13} /> Scan Report
                                  </button>
                                  {confirmDeleteImage === img.imageDigest ? (
                                    <div className="confirm-delete">
                                      <button
                                        type="button"
                                        className="btn-chip danger"
                                        onClick={() => handleDeleteImage(img.imageDigest)}
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        className="btn-chip"
                                        onClick={() => setConfirmDeleteImage(null)}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      className="btn-chip danger-ghost"
                                      onClick={() => setConfirmDeleteImage(img.imageDigest)}
                                      title="Delete image"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
