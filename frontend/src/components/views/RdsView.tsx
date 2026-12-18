import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Camera,
  Check,
  Copy,
  Database,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Square,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { CustomSelect } from '../CustomSelect';
import {
  controlRdsInstance,
  createFreeTierRdsInstance,
  createRdsSnapshot,
  listRdsResources,
} from '../../api/client';
import type {
  AwsSessionInfo,
  RdsClusterSummary,
  RdsInstanceSummary,
  RdsSnapshotSummary,
} from '../../types/aws';

interface RdsViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

export function RdsView({ session, onSessionExpired }: RdsViewProps) {
  const [instances, setInstances] = useState<RdsInstanceSummary[]>([]);
  const [clusters, setClusters] = useState<RdsClusterSummary[]>([]);
  const [snapshots, setSnapshots] = useState<RdsSnapshotSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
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

  // Snapshot modal
  const [snapshotTarget, setSnapshotTarget] = useState<string | null>(null);
  const [snapshotName, setSnapshotName] = useState('');
  const [creatingSnap, setCreatingSnap] = useState(false);

  const loadRds = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listRdsResources(session.sessionId);
      setInstances(data.instances);
      setClusters(data.clusters);
      setSnapshots(data.snapshots ?? []);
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

  async function handleControl(
    id: string,
    action: 'start' | 'stop' | 'reboot' | 'delete',
  ) {
    setBusyId(id);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await controlRdsInstance(session.sessionId, id, action);
      setSuccessMsg(`RDS instance "${id}" is now ${res.status}.`);
      setConfirmDeleteId(null);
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

  async function handleCreateSnapshot(e: FormEvent) {
    e.preventDefault();
    if (!snapshotTarget) return;
    setCreatingSnap(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const snap = await createRdsSnapshot(
        session.sessionId,
        snapshotTarget,
        snapshotName.trim(),
      );
      setSuccessMsg(
        `Creating DB snapshot "${snap.dbSnapshotIdentifier}" (${snap.status}).`,
      );
      setSnapshotTarget(null);
      await loadRds();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to create snapshot.');
    } finally {
      setCreatingSnap(false);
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
            Inspect endpoints, VPC security groups, take manual snapshots, or start/stop/reboot/delete instances.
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
                  <span className="muted-xs">Public / Parameter Group</span>
                  <strong>
                    {db.publiclyAccessible ? 'Public' : 'Private VPC'}
                    {db.parameterGroup ? ` • ${db.parameterGroup}` : ''}
                  </strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">Security Groups</span>
                  <strong className="mono">
                    {db.vpcSecurityGroupIds.length > 0
                      ? db.vpcSecurityGroupIds.join(', ')
                      : db.availabilityZone || '-'}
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
                    className="ec2-btn start"
                    disabled={busyId === db.dbInstanceIdentifier}
                    onClick={() => handleControl(db.dbInstanceIdentifier, 'start')}
                  >
                    <Play size={13} /> Start
                  </button>
                )}
                {db.status === 'available' && (
                  <>
                    <button
                      type="button"
                      className="ec2-btn reboot"
                      disabled={busyId === db.dbInstanceIdentifier}
                      onClick={() => handleControl(db.dbInstanceIdentifier, 'reboot')}
                    >
                      <RotateCw size={13} /> Reboot
                    </button>
                    <button
                      type="button"
                      className="ec2-btn stop"
                      disabled={busyId === db.dbInstanceIdentifier}
                      onClick={() => handleControl(db.dbInstanceIdentifier, 'stop')}
                    >
                      <Square size={13} /> Stop
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="ec2-btn reboot"
                  onClick={() => {
                    setSnapshotTarget(db.dbInstanceIdentifier);
                    setSnapshotName(`${db.dbInstanceIdentifier}-snap-${Date.now().toString().slice(-4)}`);
                  }}
                >
                  <Camera size={13} /> Snapshot
                </button>
                {confirmDeleteId === db.dbInstanceIdentifier ? (
                  <div className="confirm-delete">
                    <button
                      type="button"
                      className="btn-chip danger"
                      disabled={busyId === db.dbInstanceIdentifier}
                      onClick={() => handleControl(db.dbInstanceIdentifier, 'delete')}
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="ec2-btn stop"
                    disabled={busyId === db.dbInstanceIdentifier || db.status === 'deleting'}
                    onClick={() => setConfirmDeleteId(db.dbInstanceIdentifier)}
                  >
                    <Trash2 size={13} /> Delete
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {snapshots.length > 0 && (
        <section className="card">
          <h3>Manual DB Snapshots ({snapshots.length})</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Snapshot</th>
                  <th>Source DB</th>
                  <th>Engine</th>
                  <th>Status</th>
                  <th>Storage</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {snapshots.map((s) => (
                  <tr key={s.dbSnapshotIdentifier}>
                    <td>{s.dbSnapshotIdentifier}</td>
                    <td>{s.dbInstanceIdentifier}</td>
                    <td>{s.engine}</td>
                    <td>{s.status}</td>
                    <td>{s.allocatedStorageGb} GB</td>
                    <td className="mono">
                      {s.snapshotCreateTime
                        ? new Date(s.snapshotCreateTime).toLocaleDateString()
                        : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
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

      {snapshotTarget && (
        <div className="modal-backdrop" onClick={() => setSnapshotTarget(null)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Create Manual Snapshot</h3>
                <p className="muted">Source instance: {snapshotTarget}</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setSnapshotTarget(null)}>
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleCreateSnapshot} className="modal-form">
              <div className="field">
                <label htmlFor="snapName">Snapshot Identifier</label>
                <input
                  id="snapName"
                  type="text"
                  value={snapshotName}
                  onChange={(e) => setSnapshotName(e.target.value)}
                  required
                />
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setSnapshotTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creatingSnap}>
                  {creatingSnap ? 'Creating...' : 'Create Snapshot'}
                </button>
              </div>
            </form>
          </div>
        </div>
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
                  <CustomSelect
                    id="dbEngine"
                    icon={<Database size={14} />}
                    value={engine}
                    onChange={(val) =>
                      setEngine(val as 'postgres' | 'mysql' | 'mariadb')
                    }
                    options={[
                      { value: 'postgres', label: 'PostgreSQL', badge: '5432' },
                      { value: 'mysql', label: 'MySQL', badge: '3306' },
                      { value: 'mariadb', label: 'MariaDB', badge: '3306' },
                    ]}
                  />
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
