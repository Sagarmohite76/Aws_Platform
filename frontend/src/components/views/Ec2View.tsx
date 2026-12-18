import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  Play,
  RefreshCw,
  RotateCw,
  Search,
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
  const [busyAction, setBusyAction] = useState<{
    id: string;
    action: 'start' | 'stop' | 'reboot';
  } | null>(null);
  const [copiedIp, setCopiedIp] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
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
    setBusyAction({ id, action });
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
      setBusyAction(null);
    }
  }

  async function copyValue(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedIp(key);
      setTimeout(() => setCopiedIp((c) => (c === key ? null : c)), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  const runningCount = useMemo(
    () => instances.filter((i) => i.state === 'running').length,
    [instances],
  );
  const stoppedCount = useMemo(
    () => instances.filter((i) => i.state === 'stopped').length,
    [instances],
  );

  const filteredInstances = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return instances;
    return instances.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.instanceId.toLowerCase().includes(q) ||
        (i.publicIpAddress ?? '').includes(q) ||
        (i.privateIpAddress ?? '').includes(q),
    );
  }, [instances, searchQuery]);

  return (
    <div className="view-stack">
      <section className="card toolbar-card">
        <div>
          <div className="ec2-title-row">
            <h3>Amazon EC2 Instances ({instances.length})</h3>
            {instances.length > 0 && (
              <div className="badge-group">
                <span className="badge badge-accessible">{runningCount} running</span>
                <span className="badge badge-denied">{stoppedCount} stopped</span>
              </div>
            )}
          </div>
          <p className="muted">
            Monitor running virtual machines and stop idle lab instances to save AWS credits.
          </p>
        </div>

        <div className="toolbar-right">
          {instances.length > 0 && (
            <div className="search-box">
              <Search size={14} />
              <input
                type="text"
                placeholder="Filter name, ID, IP..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={loadEc2}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Refresh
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
          <p>Loading EC2 instances in {session.region}...</p>
        </div>
      ) : instances.length === 0 ? (
        <div className="card gallery-empty">
          <Server size={36} />
          <p>No EC2 instances found in {session.region}.</p>
        </div>
      ) : (
        <section className="card ec2-table-card">
          <div className="table-wrap">
            <table className="data-table ec2-table">
              <thead>
                <tr>
                  <th>Name / ID</th>
                  <th>Type</th>
                  <th>State</th>
                  <th>Public IP</th>
                  <th>Private IP</th>
                  <th>AZ</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredInstances.map((inst) => {
                  const isBusy = busyAction?.id === inst.instanceId;
                  const stateClass =
                    inst.state === 'running'
                      ? 'badge-accessible'
                      : inst.state === 'stopped'
                        ? 'badge-denied'
                        : 'badge-warning';

                  return (
                    <tr key={inst.instanceId}>
                      <td>
                        <div className="ec2-name">{inst.name}</div>
                        <div className="ec2-id mono">{inst.instanceId}</div>
                      </td>
                      <td>
                        <span className="ec2-type-pill">{inst.instanceType}</span>
                      </td>
                      <td>
                        <span className={`badge ec2-state-badge ${stateClass}`}>
                          <span className="state-dot" />
                          {inst.state}
                        </span>
                      </td>
                      <td>
                        {inst.publicIpAddress ? (
                          <button
                            type="button"
                            className="ip-copy-btn"
                            onClick={() =>
                              copyValue(inst.publicIpAddress!, `pub:${inst.instanceId}`)
                            }
                            title="Click to copy Public IP"
                          >
                            <span>{inst.publicIpAddress}</span>
                            {copiedIp === `pub:${inst.instanceId}` ? (
                              <Check size={12} className="text-success" />
                            ) : (
                              <Copy size={12} />
                            )}
                          </button>
                        ) : (
                          <span className="muted-xs">—</span>
                        )}
                      </td>
                      <td>
                        {inst.privateIpAddress ? (
                          <button
                            type="button"
                            className="ip-copy-btn"
                            onClick={() =>
                              copyValue(inst.privateIpAddress!, `priv:${inst.instanceId}`)
                            }
                            title="Click to copy Private IP"
                          >
                            <span>{inst.privateIpAddress}</span>
                            {copiedIp === `priv:${inst.instanceId}` ? (
                              <Check size={12} className="text-success" />
                            ) : (
                              <Copy size={12} />
                            )}
                          </button>
                        ) : (
                          <span className="muted-xs">—</span>
                        )}
                      </td>
                      <td>
                        <span className="ec2-az">{inst.availabilityZone || '—'}</span>
                      </td>
                      <td className="col-actions">
                        <div className="ec2-actions">
                          {inst.state === 'stopped' && (
                            <button
                              type="button"
                              className="ec2-btn start"
                              disabled={isBusy}
                              onClick={() => handleAction(inst.instanceId, 'start')}
                            >
                              {isBusy && busyAction?.action === 'start' ? (
                                <Loader2 size={14} className="spin" />
                              ) : (
                                <Play size={13} />
                              )}
                              <span>Start</span>
                            </button>
                          )}

                          {inst.state === 'running' && (
                            <>
                              <button
                                type="button"
                                className="ec2-btn reboot"
                                disabled={isBusy}
                                onClick={() => handleAction(inst.instanceId, 'reboot')}
                              >
                                {isBusy && busyAction?.action === 'reboot' ? (
                                  <Loader2 size={14} className="spin" />
                                ) : (
                                  <RotateCw size={13} />
                                )}
                                <span>Reboot</span>
                              </button>
                              <button
                                type="button"
                                className="ec2-btn stop"
                                disabled={isBusy}
                                onClick={() => handleAction(inst.instanceId, 'stop')}
                              >
                                {isBusy && busyAction?.action === 'stop' ? (
                                  <Loader2 size={14} className="spin" />
                                ) : (
                                  <Square size={12} />
                                )}
                                <span>Stop</span>
                              </button>
                            </>
                          )}

                          {inst.state !== 'running' && inst.state !== 'stopped' && (
                            <span className="ec2-transitioning">
                              <Loader2 size={13} className="spin" />
                              <span>{inst.state}</span>
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
