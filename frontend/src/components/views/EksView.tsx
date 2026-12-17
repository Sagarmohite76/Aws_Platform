import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Layers,
  Loader2,
  RefreshCw,
  Terminal,
  XCircle,
} from 'lucide-react';
import { listEksClusters } from '../../api/client';
import type { AwsSessionInfo, EksClusterSummary } from '../../types/aws';

interface EksViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

export function EksView({ session, onSessionExpired }: EksViewProps) {
  const [clusters, setClusters] = useState<EksClusterSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedName, setCopiedName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadEks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listEksClusters(session.sessionId);
      setClusters(list);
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
            Inspect control plane versions, API endpoints, managed node groups, and copy <code>kubectl</code> setup commands.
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
          <strong>Student Cost Warning:</strong> Unlike EC2 or RDS, an EKS control plane cannot be paused and bills <strong>$0.10/hour (~$73/month)</strong> continuously (plus worker node EC2 costs). Always delete EKS lab clusters when finished!
        </span>
      </div>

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
                            <th>Capacity Type</th>
                            <th>Scaling (Min / Desired / Max)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cluster.nodegroups.map((ng) => (
                            <tr key={ng.nodegroupName}>
                              <td>
                                <strong>{ng.nodegroupName}</strong>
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
                                <span className="tag">{ng.capacityType || 'ON_DEMAND'}</span>
                              </td>
                              <td>
                                {ng.minSize} / <strong>{ng.desiredSize}</strong> / {ng.maxSize}
                              </td>
                            </tr>
                          ))}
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
