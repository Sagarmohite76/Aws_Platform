import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
  Workflow,
  X,
  XCircle,
} from 'lucide-react';
import {
  deleteJenkinsPipeline,
  listJenkinsPipelines,
  saveJenkinsPipeline,
} from '../../api/client';
import type { AwsSessionInfo, JenkinsPipelineItem } from '../../types/aws';

interface JenkinsPipelinesViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

const DEFAULT_JENKINSFILE = `pipeline {
  agent any
  stages {
    stage('Build') {
      steps { sh 'echo "Building..."' }
    }
  }
}
`;

export function JenkinsPipelinesView({
  session,
  onSessionExpired,
}: JenkinsPipelinesViewProps) {
  const [pipelines, setPipelines] = useState<JenkinsPipelineItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | 'new' | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Form fields
  const [pipelineName, setPipelineName] = useState('');
  const [scriptContent, setScriptContent] = useState(DEFAULT_JENKINSFILE);
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const populateForm = useCallback((item: JenkinsPipelineItem | null) => {
    setConfirmDelete(false);
    if (!item) {
      setSelectedId('new');
      setPipelineName('');
      setScriptContent(DEFAULT_JENKINSFILE);
      setLoadedFileName(null);
      return;
    }
    setSelectedId(item.id);
    setPipelineName(item.pipelineName);
    setScriptContent(item.scriptContent);
    setLoadedFileName(null);
  }, []);

  const loadPipelines = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listJenkinsPipelines(session.sessionId);
      setPipelines(list);
      setSelectedId((prevId) => {
        if (prevId && prevId !== 'new') {
          const match = list.find((p) => p.id === prevId);
          if (match) {
            populateForm(match);
            return match.id;
          }
          return null;
        }
        return prevId;
      });
    } catch (err) {
      if (!handleAuth(err)) {
        setError(
          err instanceof Error ? err.message : 'Failed to load stored Jenkins pipelines.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, handleAuth, populateForm]);

  useEffect(() => {
    loadPipelines();
  }, [loadPipelines]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!pipelineName.trim() || !scriptContent.trim()) return;

    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const saved = await saveJenkinsPipeline(session.sessionId, {
        id: !selectedId || selectedId === 'new' ? undefined : selectedId,
        pipelineName: pipelineName.trim(),
        scriptContent,
      });
      setPipelines((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      setSelectedId(saved.id);
      setSuccessMsg(`Saved encrypted Jenkins pipeline "${saved.pipelineName}" to Vault.`);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to save pipeline.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!selectedId || selectedId === 'new') return;
    setDeleting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await deleteJenkinsPipeline(session.sessionId, selectedId);
      const remaining = pipelines.filter((p) => p.id !== selectedId);
      setPipelines(remaining);
      setConfirmDelete(false);
      setSelectedId(null);
      setSuccessMsg('Deleted stored Jenkins pipeline from Vault.');
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to delete pipeline.');
      }
    } finally {
      setDeleting(false);
    }
  }

  async function handleCopyScript() {
    try {
      await navigator.clipboard.writeText(scriptContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not copy Jenkinsfile to clipboard.');
    }
  }

  function handleDownloadJenkinsfile() {
    const blob = new Blob([scriptContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeName = pipelineName.trim().replace(/[^\w.-]+/g, '_') || 'Jenkinsfile';
    link.download = safeName.toLowerCase().includes('jenkinsfile')
      ? safeName
      : `${safeName}.Jenkinsfile`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setScriptContent(text);
    setLoadedFileName(file.name);
    if (!pipelineName.trim()) {
      setPipelineName(file.name.replace(/\.Jenkinsfile$/i, ''));
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  const filteredPipelines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return pipelines;
    return pipelines.filter((p) =>
      p.pipelineName.toLowerCase().includes(q),
    );
  }, [pipelines, searchQuery]);

  if (!session.vaultId) {
    return (
      <section className="card gallery-empty">
        <Lock size={34} />
        <h3>Vault Session Required</h3>
        <p className="muted">
          Jenkins Pipeline storage is available only for Vault users, not temporary sessions.
        </p>
      </section>
    );
  }

  return (
    <div className="view-stack">
      <section className="card toolbar-card">
        <div>
          <div className="ec2-title-row">
            <h3>Jenkins Pipelines Vault ({pipelines.length})</h3>
            <span className="badge badge-accessible">
              <Lock size={11} style={{ marginRight: 4 }} />
              AES-256-GCM Vault Isolated
            </span>
          </div>
          <p className="muted">
            Store your Jenkinsfiles encrypted per Vault user—accessible anytime via Vault login, even if your AWS IAM keys expire.
          </p>
        </div>

        <div className="toolbar-right">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={loadPipelines}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => populateForm(null)}
          >
            <Plus size={14} /> New Pipeline
          </button>
        </div>
      </section>

      {session.iamValid === false && (
        <div className="alert alert-warning">
          <AlertTriangle size={18} />
          <span>
            <strong>IAM Keys Expired / Offline Mode:</strong> AWS live services are paused ({session.iamWarning || 'STS failed'}), but your Vault Jenkins Pipelines remain unlocked and ready to copy or download.
          </span>
        </div>
      )}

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
          <div className="section-head" style={{ marginBottom: 10 }}>
            <h3>Saved Pipelines</h3>
          </div>

          {pipelines.length > 0 && (
            <div className="search-box" style={{ marginBottom: 10 }}>
              <Search size={14} />
              <input
                type="text"
                placeholder="Filter pipelines..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          )}

          {loading ? (
            <div className="empty-box-sm">
              <Loader2 size={24} className="spin" />
              <p>Decrypting Vault pipelines...</p>
            </div>
          ) : filteredPipelines.length === 0 ? (
            <div className="empty-box-sm">
              <Workflow size={28} />
              <p>No Jenkins pipelines stored for this Vault user yet.</p>
            </div>
          ) : (
            <ul className="resource-list">
              {filteredPipelines.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={`resource-item ${selectedId === p.id ? 'active' : ''}`}
                    onClick={() => populateForm(p)}
                  >
                    <div className="resource-item-title">{p.pipelineName}</div>
                    <div className="resource-item-meta">
                      <span>Updated {new Date(p.updatedAt).toLocaleDateString()}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          {!selectedId ? (
            <div className="empty-box-sm">
              <Workflow size={32} />
              <p>Select a saved pipeline to view or edit it, or create a new pipeline.</p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => populateForm(null)}
              >
                <Plus size={14} /> New Pipeline
              </button>
            </div>
          ) : (
            <form onSubmit={handleSave} className="detail-stack">
            <div className="detail-header">
              <div>
                <h3>
                  {selectedId === 'new'
                    ? 'Create New Jenkins Pipeline'
                    : pipelineName || 'Edit Pipeline'}
                </h3>
                <p className="muted">
                  Encrypted and scoped exclusively to your Vault profile.
                </p>
              </div>
              <div className="toolbar-right">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCopyScript}
                >
                  {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleDownloadJenkinsfile}
                >
                  <Download size={14} /> Download
                </button>
                {selectedId !== 'new' &&
                  (confirmDelete ? (
                    <div className="confirm-delete">
                      <button
                        type="button"
                        className="btn-chip danger"
                        disabled={deleting}
                        onClick={handleDelete}
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        className="btn-chip"
                        onClick={() => setConfirmDelete(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => setConfirmDelete(true)}
                      title="Delete pipeline"
                    >
                      <Trash2 size={14} />
                    </button>
                  ))}
              </div>
            </div>

            <div className="field">
              <label htmlFor="jnkName">Pipeline Name *</label>
              <input
                id="jnkName"
                type="text"
                placeholder="e.g. Gao_Gotha"
                value={pipelineName}
                onChange={(e) => setPipelineName(e.target.value)}
                required
              />
            </div>

            <div className="invoker-box">
              <div className="invoker-head">
                <div>
                  <h4>Jenkinsfile Script (Groovy Declarative)</h4>
                  {loadedFileName && (
                    <span className="muted-xs">Loaded from: {loadedFileName}</span>
                  )}
                </div>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden-input"
                    onChange={(e) => handleFileUpload(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={14} /> Upload Jenkinsfile
                  </button>
                </div>
              </div>

              <textarea
                className="json-editor"
                rows={9}
                value={scriptContent}
                onChange={(e) => setScriptContent(e.target.value)}
                spellCheck={false}
                required
              />
            </div>

            <div className="toolbar-right">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={15} />
                {saving
                  ? 'Encrypting & Saving...'
                  : selectedId === 'new'
                    ? 'Save Pipeline to Vault'
                    : 'Update Stored Pipeline'}
              </button>
            </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
