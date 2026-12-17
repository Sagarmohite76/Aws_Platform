import { useCallback, useEffect, useState } from 'react';
import {
  Loader2,
  Play,
  RefreshCw,
  RotateCw,
  Server,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import { controlEc2Instance, listEc2Instances } from '../../api/client';
import type { AwsSessionInfo, Ec2InstanceSummary } from '../../types/aws';

interface Ec2ViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

export function Ec2View({ session, onSessionExpired }: Ec2ViewProps) {
  const [instances, setInstances] = useState<Ec2InstanceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadEc2 = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listEc2Instances(session.sessionId);
      setInstances(list);
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to list EC2 instances.');
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, onSessionExpired]);

  useEffect(() => {
    loadEc2();
  }, [loadEc2, session.region]);

  async function handleAction(id: string, action: 'start' | 'stop' | 'reboot') {
    setBusyId(id);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await controlEc2Instance(session.sessionId, id, action);
      setSuccessMsg(`Instance ${id} state updated to "${res.state}".`);
      await loadEc2();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : `Failed to ${action} EC2 instance.`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="view-stack">
      <section className="card toolbar-card">
        <div>
          <h3>Amazon EC2 Instances ({instances.length})</h3>
          <p className="muted">
            Monitor running virtual machines and stop idle lab instances to save AWS credits.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={loadEc2}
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

      {loading ? (
        <div className="card loading-card">
          <Loader2 size={26} className="spin" />
          <p>Loading EC2 instances in {session.region}...</p>
        </div>
      ) : instances.length === 0 ? (
        <div className="card gallery-empty">
          <Server size={36} />
          <p>No EC2 instances found in {session.region}.</p>
        </div>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name / ID</th>
                  <th>Type</th>
                  <th>State</th>
                  <th>Public IP</th>
                  <th>Private IP</th>
                  <th>AZ</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {instances.map((inst) => (
                  <tr key={inst.instanceId}>
                    <td>
                      <strong>{inst.name}</strong>
                      <div className="muted-xs mono">{inst.instanceId}</div>
                    </td>
                    <td>
                      <span className="tag">{inst.instanceType}</span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          inst.state === 'running'
                            ? 'badge-accessible'
                            : inst.state === 'stopped'
                              ? 'badge-denied'
                              : 'badge-warning'
                        }`}
                      >
                        {inst.state}
                      </span>
                    </td>
                    <td className="mono">{inst.publicIpAddress || '-'}</td>
                    <td className="mono">{inst.privateIpAddress || '-'}</td>
                    <td>{inst.availabilityZone || '-'}</td>
                    <td>
                      <div className="table-actions">
                        {inst.state === 'stopped' && (
                          <button
                            type="button"
                            className="btn-chip"
                            disabled={busyId === inst.instanceId}
                            onClick={() => handleAction(inst.instanceId, 'start')}
                          >
                            <Play size={13} /> Start
                          </button>
                        )}
                        {inst.state === 'running' && (
                          <>
                            <button
                              type="button"
                              className="btn-chip"
                              disabled={busyId === inst.instanceId}
                              onClick={() => handleAction(inst.instanceId, 'reboot')}
                            >
                              <RotateCw size={13} /> Reboot
                            </button>
                            <button
                              type="button"
                              className="btn-chip danger"
                              disabled={busyId === inst.instanceId}
                              onClick={() => handleAction(inst.instanceId, 'stop')}
                            >
                              <Square size={13} /> Stop
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
