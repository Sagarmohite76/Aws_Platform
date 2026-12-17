import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Database,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import {
  controlRdsInstance,
  createFreeTierRdsInstance,
  listRdsResources,
} from '../../api/client';
import type {
  AwsSessionInfo,
  RdsClusterSummary,
  RdsInstanceSummary,
} from '../../types/aws';

interface RdsViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

export function RdsView({ session, onSessionExpired }: RdsViewProps) {
  const [instances, setInstances] = useState<RdsInstanceSummary[]>([]);
  const [clusters, setClusters] = useState<RdsClusterSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [dbId, setDbId] = useState('student-lab-db');
  const [engine, setEngine] = useState<'postgres' | 'mysql' | 'mariadb'>('postgres');
  const [username, setUsername] = useState('studentadmin');
  const [password, setPassword] = useState('');
  const [dbName, setDbName] = useState('appdb');
  const [publicAccess, setPublicAccess] = useState(true);

  const loadRds = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listRdsResources(session.sessionId);
      setInstances(data.instances);
      setClusters(data.clusters);
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load RDS databases.');
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, onSessionExpired]);

  useEffect(() => {
    loadRds();
  }, [loadRds, session.region]);

  async function handleControl(id: string, action: 'start' | 'stop') {
    setBusyId(id);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await controlRdsInstance(session.sessionId, id, action);
      setSuccessMsg(`RDS instance "${id}" is now ${res.status}.`);
      await loadRds();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : `Failed to ${action} DB instance.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateDb(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await createFreeTierRdsInstance(session.sessionId, {
        dbInstanceIdentifier: dbId,
        engine,
        masterUsername: username,
        masterUserPassword: password,
        dbName: dbName || undefined,
        publiclyAccessible: publicAccess,
      });
      setSuccessMsg(
        `Creating Free-Tier RDS instance "${dbId}" (db.t3.micro). Provisioning takes 3-6 minutes.`,
      );
      setShowCreateModal(false);
      setPassword('');
      await loadRds();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to create RDS instance.');
    } finally {
      setCreating(false);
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

  return (
    <div className="view-stack">
      <section className="card toolbar-card">
        <div>
          <h3>Amazon RDS Instances ({instances.length})</h3>
          <p className="muted">
            Inspect endpoints, copy connection templates, start/stop instances to save credits, or launch a Free-Tier lab DB.
          </p>
        </div>
        <div className="toolbar-right">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={loadRds}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowCreateModal(true)}
          >
            <Plus size={15} />
            Launch Free-Tier Lab DB
          </button>
        </div>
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

      {loading ? (
        <div className="card loading-card">
          <Loader2 size={26} className="spin" />
          <p>Loading RDS databases in {session.region}...</p>
        </div>
      ) : instances.length === 0 && clusters.length === 0 ? (
        <div className="card gallery-empty">
          <Database size={36} />
          <p>No RDS instances or Aurora clusters found in {session.region}.</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowCreateModal(true)}
          >
            <Plus size={15} /> Create Free-Tier Lab Database
          </button>
        </div>
      ) : (
        <div className="rds-grid">
          {instances.map((db) => (
            <article key={db.dbInstanceIdentifier} className="card rds-card">
              <div className="rds-card-top">
                <div>
                  <h4>{db.dbInstanceIdentifier}</h4>
                  <span className="muted-xs">
                    {db.engine} {db.engineVersion} • {db.dbInstanceClass}
                  </span>
                </div>
                <div className="badge-group">
                  {db.freeTierEligibleClass && (
                    <span className="badge badge-accessible">Free Tier Class</span>
                  )}
                  <span
                    className={`badge ${
                      db.status === 'available'
                        ? 'badge-accessible'
                        : db.status === 'stopped'
                          ? 'badge-denied'
                          : 'badge-warning'
                    }`}
                  >
                    {db.status}
                  </span>
                </div>
              </div>

              <div className="spec-grid">
                <div className="spec-box">
                  <span className="muted-xs">Endpoint</span>
                  <strong className="mono">
                    {db.endpointAddress
                      ? `${db.endpointAddress}:${db.endpointPort}`
                      : 'Provisioning...'}
                  </strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">Storage</span>
                  <strong>
                    {db.allocatedStorageGb} GB ({db.storageType || 'gp2'})
                  </strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">Public Access</span>
                  <strong>{db.publiclyAccessible ? 'Yes (Check SG)' : 'Private VPC'}</strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">AZ / Multi-AZ</span>
                  <strong>
                    {db.availabilityZone || '-'} {db.multiAZ ? '(Multi-AZ)' : '(Single-AZ)'}
                  </strong>
                </div>
              </div>

              {db.connectionTemplate && (
                <div className="conn-template">
                  <code>{db.connectionTemplate}</code>
                  <button
                    type="button"
                    className="btn-chip"
                    onClick={() =>
                      copyText(db.connectionTemplate!, `rds:${db.dbInstanceIdentifier}`)
                    }
                  >
                    {copiedId === `rds:${db.dbInstanceIdentifier}` ? (
                      <>
                        <Check size={13} /> Copied
                      </>
                    ) : (
                      <>
                        <Copy size={13} /> Copy URI
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="rds-actions">
                {db.status === 'stopped' && (
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    disabled={busyId === db.dbInstanceIdentifier}
                    onClick={() => handleControl(db.dbInstanceIdentifier, 'start')}
                  >
                    <Play size={14} /> Start DB
                  </button>
                )}
                {db.status === 'available' && (
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    disabled={busyId === db.dbInstanceIdentifier}
                    onClick={() => handleControl(db.dbInstanceIdentifier, 'stop')}
                  >
                    <Square size={14} /> Stop DB (Save Credits)
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {clusters.length > 0 && (
        <section className="card">
          <h3>Aurora / RDS Clusters ({clusters.length})</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Cluster</th>
                  <th>Engine</th>
                  <th>Status</th>
                  <th>Writer Endpoint</th>
                </tr>
              </thead>
              <tbody>
                {clusters.map((c) => (
                  <tr key={c.dbClusterIdentifier}>
                    <td>{c.dbClusterIdentifier}</td>
                    <td>
                      {c.engine} {c.engineVersion}
                    </td>
                    <td>{c.status}</td>
                    <td className="mono">{c.endpoint ? `${c.endpoint}:${c.port}` : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {showCreateModal && (
        <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Launch Free-Tier RDS Lab Instance</h3>
                <p className="muted">Configured safely with db.t3.micro, 20 GB gp2, Single-AZ.</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowCreateModal(false)}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleCreateDb} className="modal-form">
              <div className="field">
                <label htmlFor="dbId">DB Instance Identifier</label>
                <input
                  id="dbId"
                  type="text"
                  value={dbId}
                  onChange={(e) => setDbId(e.target.value)}
                  required
                />
              </div>
              <div className="two-col">
                <div className="field">
                  <label htmlFor="dbEngine">Engine</label>
                  <select
                    id="dbEngine"
                    value={engine}
                    onChange={(e) =>
                      setEngine(e.target.value as 'postgres' | 'mysql' | 'mariadb')
                    }
                  >
                    <option value="postgres">PostgreSQL</option>
                    <option value="mysql">MySQL</option>
                    <option value="mariadb">MariaDB</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="dbName">Initial Database Name</label>
                  <input
                    id="dbName"
                    type="text"
                    value={dbName}
                    onChange={(e) => setDbName(e.target.value)}
                  />
                </div>
              </div>
              <div className="two-col">
                <div className="field">
                  <label htmlFor="dbUser">Master Username</label>
                  <input
                    id="dbUser"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="dbPass">Master Password (min 8 chars)</label>
                  <input
                    id="dbPass"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={8}
                    required
                  />
                </div>
              </div>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={publicAccess}
                  onChange={(e) => setPublicAccess(e.target.checked)}
                />
                <span>Publicly accessible (remember to allow your IP in the VPC Security Group)</span>
              </label>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? 'Creating...' : 'Create Lab Database'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
