import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  Sliders,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  createEksCluster,
  createEksNodegroup,
  deleteEksCluster,
  deleteEksNodegroup,
  getEksCreationMetadata,
  installEksAddon,
  listEksClusters,
  removeEksAddon,
  scaleEksNodegroup,
  updateEksClusterConfig,
} from '../../api/client';
import { CustomSelect, type CustomSelectOption } from '../CustomSelect';
import type {
  AwsSessionInfo,
  EksClusterSummary,
  EksCreationMetadata,
  EksNodegroupSummary,
} from '../../types/aws';

interface EksViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

const K8S_VERSION_OPTIONS: CustomSelectOption[] = [
  { value: '1.31', label: 'Kubernetes 1.31', badge: 'Latest' },
  { value: '1.30', label: 'Kubernetes 1.30' },
  { value: '1.29', label: 'Kubernetes 1.29' },
  { value: '1.28', label: 'Kubernetes 1.28' },
];

const NODE_INSTANCE_OPTIONS: CustomSelectOption[] = [
  { value: 't3.small', label: 't3.small', badge: '2 vCPU · 2 GB' },
  { value: 't3.medium', label: 't3.medium', badge: '2 vCPU · 4 GB' },
  { value: 't3.large', label: 't3.large', badge: '2 vCPU · 8 GB' },
  { value: 't3a.small', label: 't3a.small', badge: 'AMD · 2 GB' },
  { value: 't3a.medium', label: 't3a.medium', badge: 'AMD · 4 GB' },
  { value: 'm5.large', label: 'm5.large', badge: '2 vCPU · 8 GB' },
  { value: 'c5.large', label: 'c5.large', badge: 'Compute · 4 GB' },
];

const CAPACITY_TYPE_OPTIONS: CustomSelectOption[] = [
  { value: 'ON_DEMAND', label: 'On-Demand', subtitle: 'Standard predictable pricing' },
  { value: 'SPOT', label: 'Spot Instances', subtitle: 'Up to 70% savings, interruptible' },
];

const EKS_ADDON_CATALOG: Array<{ value: string; label: string; subtitle: string }> = [
  { value: 'vpc-cni', label: 'Amazon VPC CNI', subtitle: 'Pod VPC networking (vpc-cni)' },
  { value: 'coredns', label: 'CoreDNS', subtitle: 'Cluster DNS service discovery' },
  { value: 'kube-proxy', label: 'kube-proxy', subtitle: 'Kubernetes network service proxy' },
  { value: 'aws-ebs-csi-driver', label: 'Amazon EBS CSI Driver', subtitle: 'Persistent EBS volumes' },
  { value: 'eks-pod-identity-agent', label: 'EKS Pod Identity Agent', subtitle: 'IAM credentials for pods' },
  { value: 'amazon-cloudwatch-observability', label: 'CloudWatch Observability', subtitle: 'Container Insights metrics & logs' },
];

function getDefaultSubnets(subnets: EksCreationMetadata['subnets'], preferredVpcId?: string): string[] {
  const pool = preferredVpcId
    ? subnets.filter((s) => s.vpcId === preferredVpcId)
    : subnets;
  if (pool.length === 0) return [];
  const targetVpc = pool[0].vpcId;
  const vpcSubnets = pool.filter((s) => s.vpcId === targetVpc);
  const picked: string[] = [];
  const seenAz = new Set<string>();
  for (const s of vpcSubnets) {
    if (!seenAz.has(s.availabilityZone)) {
      picked.push(s.subnetId);
      seenAz.add(s.availabilityZone);
    }
    if (picked.length === 2) break;
  }
  if (picked.length < 2) {
    for (const s of vpcSubnets) {
      if (!picked.includes(s.subnetId)) {
        picked.push(s.subnetId);
      }
      if (picked.length === 2) break;
    }
  }
  return picked;
}

export function EksView({ session, onSessionExpired }: EksViewProps) {
  const [clusters, setClusters] = useState<EksClusterSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedName, setCopiedName] = useState<string | null>(null);
  const [scalingKey, setScalingKey] = useState<string | null>(null);
  const [scaleDrafts, setScaleDrafts] = useState<
    Record<string, { min: number; desired: number; max: number }>
  >({});
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Shared EKS creation metadata (IAM roles & VPC subnets)
  const [metadata, setMetadata] = useState<EksCreationMetadata | null>(null);
  const [metadataLoading, setMetadataLoading] = useState(false);

  // Create cluster modal
  const [showCreateCluster, setShowCreateCluster] = useState(false);
  const [newClusterName, setNewClusterName] = useState('');
  const [newClusterVersion, setNewClusterVersion] = useState('1.31');
  const [newClusterRoleArn, setNewClusterRoleArn] = useState('');
  const [newClusterSubnets, setNewClusterSubnets] = useState<string[]>([]);
  const [newClusterPublic, setNewClusterPublic] = useState(true);
  const [newClusterPrivate, setNewClusterPrivate] = useState(false);

  // Configure cluster modal
  const [configCluster, setConfigCluster] = useState<EksClusterSummary | null>(null);
  const [cfgVersion, setCfgVersion] = useState('1.31');
  const [cfgPublic, setCfgPublic] = useState(true);
  const [cfgPrivate, setCfgPrivate] = useState(false);
  const [cfgLogging, setCfgLogging] = useState(false);

  // Add nodegroup modal
  const [ngTargetCluster, setNgTargetCluster] = useState<EksClusterSummary | null>(null);
  const [ngName, setNgName] = useState('');
  const [ngRoleArn, setNgRoleArn] = useState('');
  const [ngInstanceType, setNgInstanceType] = useState('t3.small');
  const [ngCapacityType, setNgCapacityType] = useState<'ON_DEMAND' | 'SPOT'>('ON_DEMAND');
  const [ngMin, setNgMin] = useState(1);
  const [ngDesired, setNgDesired] = useState(1);
  const [ngMax, setNgMax] = useState(3);
  const [ngSubnets, setNgSubnets] = useState<string[]>([]);

  // Per-cluster add-on picker selection
  const [addonSelection, setAddonSelection] = useState<Record<string, string>>({});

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

  const ensureMetadata = useCallback(async (): Promise<EksCreationMetadata | null> => {
    if (metadata) return metadata;
    setMetadataLoading(true);
    try {
      const fetched = await getEksCreationMetadata(session.sessionId);
      setMetadata(fetched);
      return fetched;
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return null;
      }
      setError(err instanceof Error ? err.message : 'Failed to load IAM roles and VPC subnets.');
      return null;
    } finally {
      setMetadataLoading(false);
    }
  }, [metadata, session.sessionId, onSessionExpired]);

  const roleOptions: CustomSelectOption[] = useMemo(() => {
    if (!metadata) return [];
    return metadata.roles.map((r) => ({
      value: r.arn,
      label: r.roleName,
      subtitle: r.arn,
    }));
  }, [metadata]);

  async function openCreateClusterModal() {
    setError(null);
    setShowCreateCluster(true);
    const meta = await ensureMetadata();
    if (!meta) return;
    if (!newClusterRoleArn && meta.roles.length > 0) {
      const preferred =
        meta.roles.find((r) => /eks.*cluster/i.test(r.roleName)) ?? meta.roles[0];
      setNewClusterRoleArn(preferred.arn);
    }
    if (newClusterSubnets.length === 0 && meta.subnets.length > 0) {
      setNewClusterSubnets(getDefaultSubnets(meta.subnets));
    }
  }

  async function openAddNodegroupModal(cluster: EksClusterSummary) {
    setError(null);
    setNgTargetCluster(cluster);
    setNgName(`ng-${cluster.nodegroups.length + 1}`);
    setNgMin(1);
    setNgDesired(1);
    setNgMax(3);
    const meta = await ensureMetadata();
    if (meta) {
      if (!ngRoleArn && meta.roles.length > 0) {
        const preferred =
          meta.roles.find((r) => /eks.*node/i.test(r.roleName)) ?? meta.roles[0];
        setNgRoleArn(preferred.arn);
      }
      setNgSubnets(
        cluster.subnetIds.length > 0
          ? cluster.subnetIds
          : getDefaultSubnets(meta.subnets, cluster.vpcId),
      );
    } else {
      setNgSubnets(cluster.subnetIds);
    }
  }

  function openConfigureModal(cluster: EksClusterSummary) {
    setError(null);
    setConfigCluster(cluster);
    setCfgVersion(cluster.version || '1.31');
    setCfgPublic(cluster.endpointPublicAccess ?? true);
    setCfgPrivate(cluster.endpointPrivateAccess ?? false);
    setCfgLogging((cluster.loggingTypes?.length ?? 0) > 0);
  }

  async function handleCreateCluster(e: FormEvent) {
    e.preventDefault();
    if (!newClusterName.trim() || !newClusterRoleArn || newClusterSubnets.length < 2) {
      setError('Cluster name, IAM role, and at least 2 VPC subnets across AZs are required.');
      return;
    }

    setBusyAction('create-cluster');
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await createEksCluster(session.sessionId, {
        name: newClusterName.trim(),
        version: newClusterVersion,
        roleArn: newClusterRoleArn,
        subnetIds: newClusterSubnets,
        endpointPublicAccess: newClusterPublic,
        endpointPrivateAccess: newClusterPrivate,
      });
      setSuccessMsg(
        `Creating EKS cluster "${res.name}" (Status: ${res.status}). Control plane provisioning takes ~10 minutes in AWS.`,
      );
      setShowCreateCluster(false);
      setNewClusterName('');
      await loadEks();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to create EKS cluster.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteCluster(cluster: EksClusterSummary) {
    const ngNote =
      cluster.nodegroups.length > 0
        ? `\n\nNote: This cluster still has ${cluster.nodegroups.length} managed node group(s). Delete node groups first if AWS rejects deletion.`
        : '';
    if (
      !window.confirm(
        `Delete EKS cluster "${cluster.name}"? Control plane billing stops once deleted.${ngNote}`,
      )
    ) {
      return;
    }

    setBusyAction(`delete-cluster:${cluster.name}`);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await deleteEksCluster(session.sessionId, cluster.name);
      setSuccessMsg(`Cluster "${cluster.name}" deletion initiated (Status: ${res.status}).`);
      await loadEks();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to delete EKS cluster.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveClusterConfig(e: FormEvent) {
    e.preventDefault();
    if (!configCluster) return;

    setBusyAction(`config:${configCluster.name}`);
    setError(null);
    setSuccessMsg(null);
    try {
      const payload: {
        version?: string;
        endpointPublicAccess?: boolean;
        endpointPrivateAccess?: boolean;
        enableControlPlaneLogging?: boolean;
      } = {
        endpointPublicAccess: cfgPublic,
        endpointPrivateAccess: cfgPrivate,
        enableControlPlaneLogging: cfgLogging,
      };
      if (cfgVersion !== configCluster.version) {
        payload.version = cfgVersion;
      }
      const res = await updateEksClusterConfig(session.sessionId, configCluster.name, payload);
      setSuccessMsg(
        `Submitted configuration update for "${configCluster.name}" (Status: ${res.status}).`,
      );
      setConfigCluster(null);
      await loadEks();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to update EKS cluster configuration.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateNodegroup(e: FormEvent) {
    e.preventDefault();
    if (!ngTargetCluster) return;
    if (!ngName.trim() || !ngRoleArn || ngSubnets.length === 0) {
      setError('Node group name, Node IAM Role, and at least 1 subnet are required.');
      return;
    }

    setBusyAction('create-ng');
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await createEksNodegroup(session.sessionId, ngTargetCluster.name, {
        nodegroupName: ngName.trim(),
        nodeRole: ngRoleArn,
        subnetIds: ngSubnets,
        instanceType: ngInstanceType,
        capacityType: ngCapacityType,
        minSize: ngMin,
        desiredSize: ngDesired,
        maxSize: ngMax,
      });
      setSuccessMsg(
        `Creating managed node group "${res.nodegroupName}" in "${ngTargetCluster.name}" (Status: ${res.status}).`,
      );
      setNgTargetCluster(null);
      await loadEks();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to create managed node group.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteNodegroup(clusterName: string, nodegroupName: string) {
    if (
      !window.confirm(
        `Delete managed node group "${nodegroupName}" from "${clusterName}"? Running pods will be drained and EC2 nodes terminated.`,
      )
    ) {
      return;
    }

    const key = `delete-ng:${clusterName}:${nodegroupName}`;
    setBusyAction(key);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await deleteEksNodegroup(session.sessionId, clusterName, nodegroupName);
      setSuccessMsg(`Node group "${nodegroupName}" deletion initiated (Status: ${res.status}).`);
      await loadEks();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to delete EKS node group.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleInstallAddon(clusterName: string) {
    const addonName = addonSelection[clusterName];
    if (!addonName) return;

    const key = `addon-install:${clusterName}`;
    setBusyAction(key);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await installEksAddon(session.sessionId, clusterName, addonName);
      setSuccessMsg(`Installed add-on "${res.addonName}" on "${clusterName}" (Status: ${res.status}).`);
      setAddonSelection((prev) => ({ ...prev, [clusterName]: '' }));
      await loadEks();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to install EKS add-on.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRemoveAddon(clusterName: string, addonName: string) {
    if (!window.confirm(`Remove add-on "${addonName}" from cluster "${clusterName}"?`)) {
      return;
    }

    const key = `addon-rm:${clusterName}:${addonName}`;
    setBusyAction(key);
    setError(null);
    setSuccessMsg(null);
    try {
      await removeEksAddon(session.sessionId, clusterName, addonName);
      setSuccessMsg(`Removed add-on "${addonName}" from "${clusterName}".`);
      await loadEks();
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to remove EKS add-on.');
    } finally {
      setBusyAction(null);
    }
  }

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

  function toggleSubnet(list: string[], subnetId: string): string[] {
    return list.includes(subnetId)
      ? list.filter((s) => s !== subnetId)
      : [...list, subnetId];
  }

  return (
    <div className="view-stack">
      <section className="card toolbar-card">
        <div>
          <h3>Amazon EKS Kubernetes Clusters ({clusters.length})</h3>
          <p className="muted">
            Create and configure control planes, manage add-ons, add or scale node groups, and copy{' '}
            <code>kubectl</code> setup commands.
          </p>
        </div>
        <div className="toolbar-right">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={loadEks}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={openCreateClusterModal}
          >
            <Plus size={14} />
            Create Cluster
          </button>
        </div>
      </section>

      <div className="alert alert-warning">
        <AlertTriangle size={18} />
        <span>
          <strong>Cost Warning:</strong> An EKS control plane bills{' '}
          <strong>$0.10/hour (~$73/month)</strong> continuously while it exists. Scale nodegroups to 0
          when idle and delete lab clusters when done.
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
        <div className="alert alert-error dismissible">
          <XCircle size={18} />
          <span>{error}</span>
          <button type="button" className="icon-btn" onClick={() => setError(null)}>
            <X size={16} />
          </button>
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
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={openCreateClusterModal}
          >
            <Plus size={14} />
            Create First Cluster
          </button>
        </div>
      ) : (
        <div className="view-stack">
          {clusters.map((cluster) => {
            const kubeCmd = `aws eks update-kubeconfig --region ${session.region} --name ${cluster.name}`;
            const availableAddons = EKS_ADDON_CATALOG.filter(
              (a) => !(cluster.addons ?? []).includes(a.value),
            );
            const accessLabel =
              cluster.endpointPublicAccess && cluster.endpointPrivateAccess
                ? 'Public + Private API'
                : cluster.endpointPrivateAccess
                  ? 'Private API'
                  : 'Public API';

            return (
              <article key={cluster.arn || cluster.name} className="card detail-stack">
                <div className="detail-header">
                  <div>
                    <h3>{cluster.name}</h3>
                    <p className="muted mono">{cluster.arn}</p>
                  </div>
                  <div className="badge-group">
                    <span className="tag">k8s v{cluster.version}</span>
                    <span className="tag">{accessLabel}</span>
                    {(cluster.loggingTypes?.length ?? 0) > 0 && (
                      <span className="tag">Control Plane Logs</span>
                    )}
                    <span
                      className={`badge ${
                        cluster.status === 'ACTIVE' ? 'badge-accessible' : 'badge-warning'
                      }`}
                    >
                      {cluster.status}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openConfigureModal(cluster)}
                    >
                      <Settings size={13} />
                      Configure
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      disabled={busyAction === `delete-cluster:${cluster.name}`}
                      onClick={() => handleDeleteCluster(cluster)}
                    >
                      <Trash2 size={13} />
                      {busyAction === `delete-cluster:${cluster.name}` ? 'Deleting...' : 'Delete'}
                    </button>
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
                    <span className="muted-xs">VPC & Networking</span>
                    <strong className="mono">
                      {cluster.vpcId || '-'} · {cluster.subnetIds?.length ?? 0} subnets
                    </strong>
                  </div>
                  <div className="spec-box">
                    <span className="muted-xs">API Server Endpoint</span>
                    <strong className="mono">{cluster.endpoint || '-'}</strong>
                  </div>
                </div>

                <div className="two-col">
                  <div>
                    <span className="muted-xs">EKS Add-ons ({cluster.addons?.length ?? 0})</span>
                    <div className="tag-row" style={{ marginTop: '0.35rem', alignItems: 'center' }}>
                      {(cluster.addons ?? []).length === 0 ? (
                        <span className="muted-xs">No add-ons installed yet.</span>
                      ) : (
                        cluster.addons.map((addon) => (
                          <span
                            key={addon}
                            className="tag"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                          >
                            {addon}
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ padding: '1px' }}
                              title={`Remove ${addon}`}
                              disabled={busyAction === `addon-rm:${cluster.name}:${addon}`}
                              onClick={() => handleRemoveAddon(cluster.name, addon)}
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))
                      )}
                    </div>
                    {availableAddons.length > 0 && (
                      <div
                        style={{
                          display: 'flex',
                          gap: '0.5rem',
                          alignItems: 'center',
                          marginTop: '0.6rem',
                          maxWidth: '420px',
                        }}
                      >
                        <CustomSelect
                          compact
                          value={addonSelection[cluster.name] || ''}
                          options={availableAddons}
                          placeholder="Select EKS add-on to install..."
                          onChange={(val) =>
                            setAddonSelection((prev) => ({ ...prev, [cluster.name]: val }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={
                            !addonSelection[cluster.name] ||
                            busyAction === `addon-install:${cluster.name}`
                          }
                          onClick={() => handleInstallAddon(cluster.name)}
                        >
                          <Plus size={13} />
                          {busyAction === `addon-install:${cluster.name}` ? 'Installing...' : 'Install'}
                        </button>
                      </div>
                    )}
                  </div>

                  {cluster.fargateProfiles?.length > 0 && (
                    <div>
                      <span className="muted-xs">Fargate Profiles</span>
                      <div className="tag-row" style={{ marginTop: '0.35rem' }}>
                        {cluster.fargateProfiles.map((fp) => (
                          <span key={fp} className="tag">
                            {fp}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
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
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '0.55rem',
                    }}
                  >
                    <h4>Managed Node Groups ({cluster.nodegroups.length})</h4>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openAddNodegroupModal(cluster)}
                    >
                      <Plus size={13} />
                      Add Node Group
                    </button>
                  </div>
                  {cluster.nodegroups.length === 0 ? (
                    <p className="muted">
                      No managed node groups attached. Add a node group to run pods on EC2 worker nodes.
                    </p>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Node Group</th>
                            <th>Status</th>
                            <th>Instance Types</th>
                            <th>Scaling (Min / Desired / Max)</th>
                            <th>Actions</th>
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
                            const delKey = `delete-ng:${cluster.name}:${ng.nodegroupName}`;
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
                                  <div className="table-actions">
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      disabled={scalingKey === key}
                                      onClick={() => handleScale(cluster.name, ng)}
                                    >
                                      <Sliders size={13} />
                                      {scalingKey === key ? 'Scaling...' : 'Apply'}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-danger-outline btn-sm"
                                      disabled={busyAction === delKey}
                                      title="Delete Node Group"
                                      onClick={() =>
                                        handleDeleteNodegroup(cluster.name, ng.nodegroupName)
                                      }
                                    >
                                      <Trash2 size={13} />
                                    </button>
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
              </article>
            );
          })}
        </div>
      )}

      {/* Create EKS Cluster Modal */}
      {showCreateCluster && (
        <div className="modal-backdrop" onClick={() => setShowCreateCluster(false)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Create Amazon EKS Cluster</h3>
                <p className="muted-xs">
                  Region: {session.region} · Billing: $0.10/hr control plane
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowCreateCluster(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form className="modal-form" onSubmit={handleCreateCluster}>
              <div className="two-col">
                <div className="field">
                  <label>Cluster Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. aws-lab-eks"
                    value={newClusterName}
                    onChange={(e) => setNewClusterName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Kubernetes Version</label>
                  <CustomSelect
                    value={newClusterVersion}
                    options={K8S_VERSION_OPTIONS}
                    onChange={setNewClusterVersion}
                  />
                </div>
              </div>

              <div className="field">
                <label>Cluster Service IAM Role *</label>
                {metadataLoading ? (
                  <p className="muted-xs">Loading IAM roles...</p>
                ) : (
                  <CustomSelect
                    searchable
                    searchPlaceholder="Filter IAM roles..."
                    value={newClusterRoleArn}
                    options={roleOptions}
                    placeholder="Select EKS Cluster IAM Role"
                    onChange={setNewClusterRoleArn}
                  />
                )}
              </div>

              <div className="field">
                <label>VPC Subnets ({newClusterSubnets.length} selected — min 2 AZs) *</label>
                {metadataLoading ? (
                  <p className="muted-xs">Loading VPC subnets...</p>
                ) : !metadata?.subnets.length ? (
                  <p className="field-error">No VPC subnets found in {session.region}.</p>
                ) : (
                  <div
                    style={{
                      maxHeight: '150px',
                      overflowY: 'auto',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '0.55rem 0.75rem',
                      background: 'var(--bg-soft)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.4rem',
                    }}
                  >
                    {metadata.subnets.map((sub) => (
                      <label key={sub.subnetId} className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={newClusterSubnets.includes(sub.subnetId)}
                          onChange={() =>
                            setNewClusterSubnets((prev) => toggleSubnet(prev, sub.subnetId))
                          }
                        />
                        <span className="mono">{sub.subnetId}</span>
                        <span className="muted-xs">
                          {sub.availabilityZone} · {sub.cidrBlock} · {sub.vpcId}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="two-col">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={newClusterPublic}
                    onChange={(e) => setNewClusterPublic(e.target.checked)}
                  />
                  Public API Server Access
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={newClusterPrivate}
                    onChange={(e) => setNewClusterPrivate(e.target.checked)}
                  />
                  Private VPC API Access
                </label>
              </div>

              <div className="modal-footer" style={{ padding: '0.75rem 0 0' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowCreateCluster(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={busyAction === 'create-cluster' || newClusterSubnets.length < 2}
                >
                  {busyAction === 'create-cluster' ? 'Creating...' : 'Create Cluster'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Configure EKS Cluster Modal */}
      {configCluster && (
        <div className="modal-backdrop" onClick={() => setConfigCluster(null)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Configure Cluster: {configCluster.name}</h3>
                <p className="muted-xs">
                  Upgrade Kubernetes version, API endpoint access, and CloudWatch logging.
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setConfigCluster(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form className="modal-form" onSubmit={handleSaveClusterConfig}>
              <div className="field">
                <label>Kubernetes Version (Upgrades Only)</label>
                <CustomSelect
                  value={cfgVersion}
                  options={K8S_VERSION_OPTIONS}
                  onChange={setCfgVersion}
                />
              </div>

              <div className="two-col">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={cfgPublic}
                    onChange={(e) => setCfgPublic(e.target.checked)}
                  />
                  Public API Endpoint
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={cfgPrivate}
                    onChange={(e) => setCfgPrivate(e.target.checked)}
                  />
                  Private VPC Endpoint
                </label>
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={cfgLogging}
                  onChange={(e) => setCfgLogging(e.target.checked)}
                />
                Enable Control Plane CloudWatch Logs (api, audit, authenticator, scheduler)
              </label>

              <div className="modal-footer" style={{ padding: '0.75rem 0 0' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setConfigCluster(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={busyAction === `config:${configCluster.name}`}
                >
                  {busyAction === `config:${configCluster.name}` ? 'Updating...' : 'Save Configuration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Managed Node Group Modal */}
      {ngTargetCluster && (
        <div className="modal-backdrop" onClick={() => setNgTargetCluster(null)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Add Node Group to {ngTargetCluster.name}</h3>
                <p className="muted-xs">Launch managed EC2 worker nodes attached to this cluster.</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setNgTargetCluster(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form className="modal-form" onSubmit={handleCreateNodegroup}>
              <div className="field">
                <label>Node Group Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. ng-workers-1"
                  value={ngName}
                  onChange={(e) => setNgName(e.target.value)}
                />
              </div>

              <div className="field">
                <label>Node IAM Instance Role *</label>
                {metadataLoading ? (
                  <p className="muted-xs">Loading IAM roles...</p>
                ) : (
                  <CustomSelect
                    searchable
                    searchPlaceholder="Filter IAM roles..."
                    value={ngRoleArn}
                    options={roleOptions}
                    placeholder="Select EKS Node IAM Role"
                    onChange={setNgRoleArn}
                  />
                )}
              </div>

              <div className="two-col">
                <div className="field">
                  <label>Instance Type</label>
                  <CustomSelect
                    value={ngInstanceType}
                    options={NODE_INSTANCE_OPTIONS}
                    onChange={setNgInstanceType}
                  />
                </div>
                <div className="field">
                  <label>Capacity Type</label>
                  <CustomSelect
                    value={ngCapacityType}
                    options={CAPACITY_TYPE_OPTIONS}
                    onChange={(val) => setNgCapacityType(val as 'ON_DEMAND' | 'SPOT')}
                  />
                </div>
              </div>

              <div className="field">
                <label>Initial Scaling (Min / Desired / Max)</label>
                <div className="scale-inputs-row">
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={ngMin}
                    onChange={(e) => setNgMin(Number(e.target.value))}
                    title="Min Size"
                  />
                  <span>/</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={ngDesired}
                    onChange={(e) => setNgDesired(Number(e.target.value))}
                    title="Desired Size"
                  />
                  <span>/</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={ngMax}
                    onChange={(e) => setNgMax(Number(e.target.value))}
                    title="Max Size"
                  />
                </div>
              </div>

              <div className="field">
                <label>Worker Subnets ({ngSubnets.length} selected) *</label>
                {metadataLoading ? (
                  <p className="muted-xs">Loading subnets...</p>
                ) : (
                  <div
                    style={{
                      maxHeight: '125px',
                      overflowY: 'auto',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '0.5rem 0.75rem',
                      background: 'var(--bg-soft)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.35rem',
                    }}
                  >
                    {(metadata?.subnets ?? [])
                      .filter(
                        (s) => !ngTargetCluster.vpcId || s.vpcId === ngTargetCluster.vpcId,
                      )
                      .map((sub) => (
                        <label key={sub.subnetId} className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={ngSubnets.includes(sub.subnetId)}
                            onChange={() =>
                              setNgSubnets((prev) => toggleSubnet(prev, sub.subnetId))
                            }
                          />
                          <span className="mono">{sub.subnetId}</span>
                          <span className="muted-xs">
                            {sub.availabilityZone} · {sub.cidrBlock}
                          </span>
                        </label>
                      ))}
                  </div>
                )}
              </div>

              <div className="modal-footer" style={{ padding: '0.75rem 0 0' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setNgTargetCluster(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={busyAction === 'create-ng' || ngSubnets.length === 0}
                >
                  {busyAction === 'create-ng' ? 'Launching...' : 'Add Node Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
