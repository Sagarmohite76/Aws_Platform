import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Layers,
  Loader2,
  RefreshCw,
  Sliders,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import { listEksClusters, scaleEksNodegroup } from '../../api/client';
import type { AwsSessionInfo, EksClusterSummary, EksNodegroupSummary } from '../../types/aws';

interface EksViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

export function EksView({ session, onSessionExpired }: EksViewProps) {
  const [clusters, setClusters] = useState<EksClusterSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedName, setCopiedName] = useState<string | null>(null);
  const [scalingKey, setScalingKey] = useState<string | null>(null);
  const [scaleDrafts, setScaleDrafts] = useState<
    Record<string, { min: number; desired: number; max: number }>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadEks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listEksClusters(session.sessionId);
      setClusters(list);
      const drafts: Record<string, { min: number; desired: number; max: number }> = {};
      for (const c of list) {
        for (const ng of c.nodegroups) {
          drafts[`${c.name}:${ng.nodegroupName}`] = {
            min: ng.minSize,
            desired: ng.desiredSize,
            max: ng.maxSize,
          };
        }
      }
      setScaleDrafts(drafts);
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to list EKS clusters.');
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, onSessionExpired]);

  useEffect(() => {
    loadEks();
  }, [loadEks, session.region]);

  async function handleScale(clusterName: string, ng: EksNodegroupSummary) {
    const key = `${clusterName}:${ng.nodegroupName}`;
    const draft = scaleDrafts[key];
    if (!draft) return;

    setScalingKey(key);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await scaleEksNodegroup(
        session.sessionId,
        clusterName,
        ng.nodegroupName,
        {
          minSize: draft.min,
          desiredSize: draft.desired,
          maxSize: draft.max,
        },
      );
      setSuccessMsg(
        `Submitted nodegroup scaling for "${ng.nodegroupName}" (Update status: ${res.status}).`,
      );
      await loadEks();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to scale EKS nodegroup.');
    } finally {
      setScalingKey(null);
    }
  }

  async function copyKubeconfig(clusterName: string) {
    const cmd = `aws eks update-kubeconfig --region ${session.region} --name ${clusterName}`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedName(clusterName);
      setTimeout(() => setCopiedName((c) => (c === clusterName ? null : c)), 1800);
    } catch {
      // ignore
    }
  }

  return (
    <div className="view-stack">
      <section className="card toolbar-card">
        <div>
          <h3>Amazon EKS Kubernetes Clusters ({clusters.length})</h3>
          <p className="muted">
            Inspect control planes, add-ons, Fargate profiles, scale managed node groups, and copy <code>kubectl</code> setup commands.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={loadEks}
          disabled={loading}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          Refresh
        </button>
      </section>

      <div className="alert alert-warning">
        <AlertTriangle size={18} />
        <span>
          <strong>Cost Warning:</strong> An EKS control plane bills <strong>$0.10/hour (~$73/month)</strong> continuously while it exists. Scale nodegroups to 0 when idle and delete lab clusters when done.
        </span>
      </div>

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
          <p>Loading EKS clusters in {session.region}...</p>
        </div>
      ) : clusters.length === 0 ? (
        <div className="card gallery-empty">
          <Layers size={36} />
          <p>No Amazon EKS clusters found in {session.region}.</p>
        </div>
      ) : (
        <div className="view-stack">
          {clusters.map((cluster) => {
            const kubeCmd = `aws eks update-kubeconfig --region ${session.region} --name ${cluster.name}`;
            return (
              <article key={cluster.arn || cluster.name} className="card detail-stack">
                <div className="detail-header">
                  <div>
                    <h3>{cluster.name}</h3>
                    <p className="muted mono">{cluster.arn}</p>
                  </div>
                  <div className="badge-group">
                    <span className="tag">k8s v{cluster.version}</span>
                    <span
                      className={`badge ${
                        cluster.status === 'ACTIVE'
                          ? 'badge-accessible'
                          : 'badge-warning'
                      }`}
                    >
                      {cluster.status}
                    </span>
                  </div>
                </div>

                <div className="spec-grid">
                  <div className="spec-box">
                    <span className="muted-xs">Kubernetes Version</span>
                    <strong>
                      {cluster.version} ({cluster.platformVersion || '-'})
                    </strong>
                  </div>
                  <div className="spec-box">
                    <span className="muted-xs">VPC ID</span>
                    <strong className="mono">{cluster.vpcId || '-'}</strong>
                  </div>
                  <div className="spec-box">
                    <span className="muted-xs">API Server Endpoint</span>
                    <strong className="mono">{cluster.endpoint || '-'}</strong>
                  </div>
                </div>

                {(cluster.addons?.length > 0 || cluster.fargateProfiles?.length > 0) && (
                  <div className="two-col">
                    {cluster.addons?.length > 0 && (
                      <div>
                        <span className="muted-xs">Installed EKS Add-ons:</span>
                        <div className="tag-row">
                          {cluster.addons.map((a) => (
                            <span key={a} className="tag">
                              {a}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {cluster.fargateProfiles?.length > 0 && (
                      <div>
                        <span className="muted-xs">Fargate Profiles:</span>
                        <div className="tag-row">
                          {cluster.fargateProfiles.map((fp) => (
                            <span key={fp} className="tag">
                              {fp}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="code-panel">
                  <div className="code-panel-bar">
                    <span>
                      <Terminal size={13} /> Connect kubectl to Cluster
                    </span>
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => copyKubeconfig(cluster.name)}
                    >
                      {copiedName === cluster.name ? (
                        <>
                          <Check size={13} /> Copied
                        </>
                      ) : (
                        <>
                          <Copy size={13} /> Copy Command
                        </>
                      )}
                    </button>
                  </div>
                  <pre>{kubeCmd}</pre>
                </div>

                <div>
                  <h4 style={{ marginBottom: '0.5rem' }}>
                    Managed Node Groups ({cluster.nodegroups.length})
                  </h4>
                  {cluster.nodegroups.length === 0 ? (
                    <p className="muted">No managed node groups attached.</p>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Node Group</th>
                            <th>Status</th>
                            <th>Instance Types</th>
                            <th>Scaling (Min / Desired / Max)</th>
                            <th>Apply Scale</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cluster.nodegroups.map((ng) => {
                            const key = `${cluster.name}:${ng.nodegroupName}`;
                            const draft = scaleDrafts[key] ?? {
                              min: ng.minSize,
                              desired: ng.desiredSize,
                              max: ng.maxSize,
                            };
                            return (
                              <tr key={ng.nodegroupName}>
                                <td>
                                  <strong>{ng.nodegroupName}</strong>
                                  <div className="muted-xs">{ng.capacityType || 'ON_DEMAND'}</div>
                                </td>
                                <td>
                                  <span
                                    className={`badge ${
                                      ng.status === 'ACTIVE'
                                        ? 'badge-accessible'
                                        : 'badge-warning'
                                    }`}
                                  >
                                    {ng.status}
                                  </span>
                                </td>
                                <td>{ng.instanceTypes.join(', ') || '-'}</td>
                                <td>
                                  <div className="scale-inputs-row">
                                    <input
                                      type="number"
                                      min={0}
                                      max={50}
                                      value={draft.min}
                                      onChange={(e) =>
                                        setScaleDrafts((prev) => ({
                                          ...prev,
                                          [key]: { ...draft, min: Number(e.target.value) },
                                        }))
                                      }
                                      title="Min Size"
                                    />
                                    <span>/</span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={50}
                                      value={draft.desired}
                                      onChange={(e) =>
                                        setScaleDrafts((prev) => ({
                                          ...prev,
                                          [key]: { ...draft, desired: Number(e.target.value) },
                                        }))
                                      }
                                      title="Desired Size"
                                    />
                                    <span>/</span>
                                    <input
                                      type="number"
                                      min={1}
                                      max={100}
                                      value={draft.max}
                                      onChange={(e) =>
                                        setScaleDrafts((prev) => ({
                                          ...prev,
                                          [key]: { ...draft, max: Number(e.target.value) },
                                        }))
                                      }
                                      title="Max Size"
                                    />
                                  </div>
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    disabled={scalingKey === key}
                                    onClick={() => handleScale(cluster.name, ng)}
                                  >
                                    <Sliders size={13} />
                                    {scalingKey === key ? 'Scaling...' : 'Apply'}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
