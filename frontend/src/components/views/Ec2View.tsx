import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  Check,
  Copy,
  Cpu,
  Download,
  FileKey2,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Server,
  Shield,
  Square,
  Terminal,
  Trash2,
  Unlink,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { CustomSelect } from '../CustomSelect';
import {
  addSecurityGroupRule,
  allocateElasticIp,
  associateElasticIp,
  controlEc2Instance,
  deleteEc2PemKey,
  disassociateElasticIp,
  downloadEc2PemKey,
  getEc2NetworkingMetadata,
  launchLabEc2Instance,
  listEc2Instances,
  listEc2PemKeys,
  releaseElasticIp,
  removeSecurityGroupRule,
  saveEc2PemKey,
} from '../../api/client';
import type {
  AwsSessionInfo,
  Ec2ElasticIpSummary,
  Ec2InstanceSummary,
  Ec2KeyPairSummary,
  Ec2PemKeyMetadata,
  Ec2SecurityGroupSummary,
  PemScopeType,
  SecurityGroupRuleItem,
} from '../../types/aws';

interface Ec2ViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

export function Ec2View({ session, onSessionExpired }: Ec2ViewProps) {
  const isVaultUser = Boolean(session.vaultId);

  const [instances, setInstances] = useState<Ec2InstanceSummary[]>([]);
  const [securityGroups, setSecurityGroups] = useState<Ec2SecurityGroupSummary[]>([]);
  const [keyPairs, setKeyPairs] = useState<Ec2KeyPairSummary[]>([]);
  const [elasticIps, setElasticIps] = useState<Ec2ElasticIpSummary[]>([]);
  const [pemKeys, setPemKeys] = useState<Ec2PemKeyMetadata[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<{
    id: string;
    action: 'start' | 'stop' | 'reboot' | 'terminate';
  } | null>(null);
  const [confirmTerminateId, setConfirmTerminateId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Launch modal
  const [showLaunchModal, setShowLaunchModal] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchName, setLaunchName] = useState('student-lab-ec2');
  const [launchType, setLaunchType] = useState<'t2.micro' | 't3.micro' | 't3.small'>('t3.micro');
  const [launchKeyName, setLaunchKeyName] = useState('');
  const [launchSgId, setLaunchSgId] = useState('');

  // Vault-only PEM storage modal
  const [pemTarget, setPemTarget] = useState<
    | { kind: 'instance'; instance: Ec2InstanceSummary }
    | { kind: 'keypair'; keyName: string }
    | null
  >(null);
  const [pemScopeType, setPemScopeType] = useState<PemScopeType>('instance_id');
  const [pemFileName, setPemFileName] = useState('');
  const [pemContent, setPemContent] = useState('');
  const [savingPem, setSavingPem] = useState(false);
  const [pemActionBusyId, setPemActionBusyId] = useState<string | null>(null);
  const [pemModalError, setPemModalError] = useState<string | null>(null);
  const pemFileInputRef = useRef<HTMLInputElement | null>(null);

  // Security Group rules modal
  const [activeSgId, setActiveSgId] = useState<string | null>(null);
  const [sgDirection, setSgDirection] = useState<'inbound' | 'outbound'>('inbound');
  const [ruleProtocol, setRuleProtocol] = useState('tcp');
  const [rulePorts, setRulePorts] = useState('80');
  const [ruleTarget, setRuleTarget] = useState('0.0.0.0/0');
  const [ruleDesc, setRuleDesc] = useState('');
  const [sgRuleBusy, setSgRuleBusy] = useState(false);
  const [sgModalError, setSgModalError] = useState<string | null>(null);

  // Elastic IP management
  const [eipBusyId, setEipBusyId] = useState<string | null>(null);
  const [allocatingEip, setAllocatingEip] = useState(false);
  const [associateTargetEip, setAssociateTargetEip] = useState<Ec2ElasticIpSummary | null>(null);
  const [associateInstanceId, setAssociateInstanceId] = useState('');
  const [confirmReleaseId, setConfirmReleaseId] = useState<string | null>(null);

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

  const loadEc2 = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, meta, storedPems] = await Promise.all([
        listEc2Instances(session.sessionId),
        getEc2NetworkingMetadata(session.sessionId).catch(() => ({
          securityGroups: [],
          keyPairs: [],
          elasticIps: [],
        })),
        isVaultUser
          ? listEc2PemKeys(session.sessionId).catch(() => [])
          : Promise.resolve([] as Ec2PemKeyMetadata[]),
      ]);
      setInstances(list);
      setSecurityGroups(meta.securityGroups);
      setKeyPairs(meta.keyPairs);
      setElasticIps(meta.elasticIps ?? []);
      setPemKeys(storedPems);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to list EC2 instances.');
      }
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, isVaultUser, handleAuth]);

  useEffect(() => {
    loadEc2();
  }, [loadEc2, session.region]);

  async function handleAction(
    id: string,
    action: 'start' | 'stop' | 'reboot' | 'terminate',
  ) {
    setBusyAction({ id, action });
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await controlEc2Instance(session.sessionId, id, action);
      setSuccessMsg(`Instance ${id} state updated to "${res.state}".`);
      setConfirmTerminateId(null);
      await loadEc2();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : `Failed to ${action} EC2 instance.`);
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLaunch(e: FormEvent) {
    e.preventDefault();
    setLaunching(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await launchLabEc2Instance(session.sessionId, {
        name: launchName.trim(),
        instanceType: launchType,
        keyName: launchKeyName || undefined,
        securityGroupId: launchSgId || undefined,
      });
      setSuccessMsg(
        `Launched EC2 instance ${res.instanceId} (${res.state}) using Amazon Linux 2023 (${res.imageId}).`,
      );
      setShowLaunchModal(false);
      await loadEc2();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to launch EC2 instance.');
      }
    } finally {
      setLaunching(false);
    }
  }

  async function copyValue(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  function openKeyPairPemModal(keyName: string) {
    if (!isVaultUser) return;
    setPemScopeType('key_name');
    setPemFileName(`${keyName}.pem`);
    setPemContent('');
    setPemModalError(null);
    setPemTarget({ kind: 'keypair', keyName });
  }

  async function handlePemFileSelected(file: File | undefined) {
    if (!file) return;
    if (file.size > 65_536) {
      setPemModalError('Selected file exceeds 64 KB limit.');
      return;
    }
    try {
      const text = await file.text();
      setPemFileName(file.name);
      setPemContent(text);
      setPemModalError(null);
    } catch {
      setPemModalError('Could not read the selected .pem file.');
    }
  }

  async function handleSavePem(e: FormEvent) {
    e.preventDefault();
    if (!pemTarget || !isVaultUser) return;

    const scopeType: PemScopeType =
      pemTarget.kind === 'keypair' ? 'key_name' : pemScopeType;
    const scopeValue =
      pemTarget.kind === 'keypair'
        ? pemTarget.keyName
        : scopeType === 'instance_id'
          ? pemTarget.instance.instanceId
          : pemTarget.instance.keyName || pemTarget.instance.instanceId;

    if (!pemContent.trim()) {
      setPemModalError('Please upload a .pem file or paste the private key content.');
      return;
    }

    setSavingPem(true);
    setPemModalError(null);
    try {
      const saved = await saveEc2PemKey(session.sessionId, {
        scopeType,
        scopeValue,
        fileName: pemFileName.trim() || `${scopeValue}.pem`,
        keyLabel: pemFileName.trim() || `${scopeValue}.pem`,
        pemContent: pemContent.trim(),
      });
      setPemKeys((prev) => [
        saved,
        ...prev.filter(
          (k) => !(k.scopeType === saved.scopeType && k.scopeValue === saved.scopeValue),
        ),
      ]);
      setSuccessMsg(
        `Encrypted and saved "${saved.fileName}" in PostgreSQL Vault for ${
          saved.scopeType === 'instance_id'
            ? `instance ${saved.scopeValue}`
            : `KeyPair "${saved.scopeValue}"`
        }.`,
      );
      setPemContent('');
      if (pemFileInputRef.current) pemFileInputRef.current.value = '';
    } catch (err) {
      if (!handleAuth(err)) {
        setPemModalError(err instanceof Error ? err.message : 'Failed to save .pem key.');
      }
    } finally {
      setSavingPem(false);
    }
  }

  async function handleDownloadPem(pem: Ec2PemKeyMetadata) {
    setPemActionBusyId(pem.id);
    setPemModalError(null);
    try {
      const data = await downloadEc2PemKey(session.sessionId, pem.id);
      const blob = new Blob([data.pemContent], { type: 'application/x-pem-file' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = data.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setSuccessMsg(`Downloaded "${data.fileName}" from Vault.`);
    } catch (err) {
      if (!handleAuth(err)) {
        setPemModalError(err instanceof Error ? err.message : 'Failed to download .pem key.');
      }
    } finally {
      setPemActionBusyId(null);
    }
  }

  async function handleDeletePem(pem: Ec2PemKeyMetadata) {
    setPemActionBusyId(pem.id);
    setPemModalError(null);
    try {
      await deleteEc2PemKey(session.sessionId, pem.id);
      setPemKeys((prev) => prev.filter((k) => k.id !== pem.id));
      setSuccessMsg(`Removed stored key "${pem.fileName}" from Vault.`);
    } catch (err) {
      if (!handleAuth(err)) {
        setPemModalError(err instanceof Error ? err.message : 'Failed to remove .pem key.');
      }
    } finally {
      setPemActionBusyId(null);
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

  const activeSg = useMemo(
    () => securityGroups.find((sg) => sg.groupId === activeSgId) ?? null,
    [securityGroups, activeSgId],
  );

  function openSgRulesModal(groupId: string) {
    setActiveSgId(groupId);
    setSgDirection('inbound');
    setRuleProtocol('tcp');
    setRulePorts('80');
    setRuleTarget('0.0.0.0/0');
    setRuleDesc('');
    setSgModalError(null);
  }

  function applyRulePreset(protocol: string, ports: string) {
    setRuleProtocol(protocol);
    setRulePorts(ports);
    setSgModalError(null);
  }

  async function handleAddSgRule(e: FormEvent) {
    e.preventDefault();
    if (!activeSg) return;

    const target = ruleTarget.trim();
    if (!target) {
      setSgModalError('Source / Destination CIDR or Security Group ID is required.');
      return;
    }

    let fromPort: number | undefined;
    let toPort: number | undefined;
    if (ruleProtocol !== '-1') {
      const cleaned = rulePorts.trim();
      if (cleaned.includes('-')) {
        const [a, b] = cleaned.split('-').map((s) => Number(s.trim()));
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b > 65535 || a > b) {
          setSgModalError('Port range must be like 3000-3010 (0-65535).');
          return;
        }
        fromPort = a;
        toPort = b;
      } else if (cleaned) {
        const p = Number(cleaned);
        if (!Number.isInteger(p) || p < 0 || p > 65535) {
          setSgModalError('Port must be a number between 0 and 65535.');
          return;
        }
        fromPort = p;
        toPort = p;
      } else if (ruleProtocol === 'tcp' || ruleProtocol === 'udp') {
        setSgModalError('Port number or range is required for TCP/UDP rules.');
        return;
      }
    }

    const targetFields = target.startsWith('sg-')
      ? { referencedGroupId: target }
      : target.includes(':')
        ? { ipv6Cidr: target }
        : { cidrIp: target.includes('/') ? target : `${target}/32` };

    setSgRuleBusy(true);
    setSgModalError(null);
    try {
      await addSecurityGroupRule(session.sessionId, activeSg.groupId, {
        direction: sgDirection,
        protocol: ruleProtocol,
        fromPort,
        toPort,
        ...targetFields,
        description: ruleDesc.trim() || undefined,
      });
      setSuccessMsg(`Added ${sgDirection} rule to "${activeSg.groupName}" (${activeSg.groupId}).`);
      setRuleDesc('');
      await loadEc2();
    } catch (err) {
      if (!handleAuth(err)) {
        setSgModalError(err instanceof Error ? err.message : 'Failed to add Security Group rule.');
      }
    } finally {
      setSgRuleBusy(false);
    }
  }

  async function handleRemoveSgRule(
    direction: 'inbound' | 'outbound',
    rule: SecurityGroupRuleItem,
  ) {
    if (!activeSg) return;
    setSgRuleBusy(true);
    setSgModalError(null);
    try {
      await removeSecurityGroupRule(session.sessionId, activeSg.groupId, {
        direction,
        protocol: rule.protocol,
        fromPort: rule.fromPort,
        toPort: rule.toPort,
        cidrIp: rule.cidrIp,
        ipv6Cidr: rule.ipv6Cidr,
        referencedGroupId: rule.referencedGroupId,
      });
      setSuccessMsg(`Removed ${direction} rule from "${activeSg.groupName}".`);
      await loadEc2();
    } catch (err) {
      if (!handleAuth(err)) {
        setSgModalError(err instanceof Error ? err.message : 'Failed to remove rule.');
      }
    } finally {
      setSgRuleBusy(false);
    }
  }

  async function handleAllocateEip() {
    setAllocatingEip(true);
    setError(null);
    try {
      const created = await allocateElasticIp(session.sessionId);
      setSuccessMsg(`Allocated new Elastic IP ${created.publicIp} (${created.allocationId}).`);
      await loadEc2();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to allocate Elastic IP.');
      }
    } finally {
      setAllocatingEip(false);
    }
  }

  async function handleAssociateEip(e: FormEvent) {
    e.preventDefault();
    if (!associateTargetEip || !associateInstanceId) return;
    setEipBusyId(associateTargetEip.allocationId);
    setError(null);
    try {
      await associateElasticIp(
        session.sessionId,
        associateTargetEip.allocationId,
        associateInstanceId,
      );
      setSuccessMsg(
        `Associated Elastic IP ${associateTargetEip.publicIp} with ${associateInstanceId}.`,
      );
      setAssociateTargetEip(null);
      await loadEc2();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to associate Elastic IP.');
      }
    } finally {
      setEipBusyId(null);
    }
  }

  async function handleDisassociateEip(eip: Ec2ElasticIpSummary) {
    if (!eip.associationId) return;
    setEipBusyId(eip.allocationId);
    setError(null);
    try {
      await disassociateElasticIp(session.sessionId, eip.associationId);
      setSuccessMsg(`Disassociated Elastic IP ${eip.publicIp}.`);
      await loadEc2();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to disassociate Elastic IP.');
      }
    } finally {
      setEipBusyId(null);
    }
  }

  async function handleReleaseEip(eip: Ec2ElasticIpSummary) {
    setEipBusyId(eip.allocationId);
    setError(null);
    try {
      await releaseElasticIp(session.sessionId, eip.allocationId);
      setConfirmReleaseId(null);
      setSuccessMsg(`Released Elastic IP ${eip.publicIp} (${eip.allocationId}).`);
      await loadEc2();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to release Elastic IP.');
      }
    } finally {
      setEipBusyId(null);
    }
  }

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
            Launch Amazon Linux 2023 lab VMs, copy SSH commands, inspect security groups/EBS, and control instances.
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
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowLaunchModal(true)}
          >
            <Plus size={14} /> Launch Lab EC2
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
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowLaunchModal(true)}
          >
            <Plus size={14} /> Launch Free-Tier EC2 Instance
          </button>
        </div>
      ) : (
        <section className="card ec2-table-card">
          <div className="table-wrap">
            <table className="data-table ec2-table">
              <thead>
                <tr>
                  <th>Name / Details</th>
                  <th>Type</th>
                  <th>State</th>
                  <th>Public IP / SSH</th>
                  <th>Private IP</th>
                  <th>Security & EBS</th>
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

                  const instancePem = isVaultUser
                    ? pemKeys.find(
                        (k) =>
                          k.scopeType === 'instance_id' &&
                          k.scopeValue === inst.instanceId,
                      )
                    : undefined;
                  const keyPairPem =
                    isVaultUser && inst.keyName
                      ? pemKeys.find(
                          (k) =>
                            k.scopeType === 'key_name' && k.scopeValue === inst.keyName,
                        )
                      : undefined;
                  const resolvedPem = instancePem ?? keyPairPem;

                  const sshPemFile = resolvedPem?.fileName || `${inst.keyName || 'my-key'}.pem`;
                  const sshCmd = inst.publicIpAddress
                    ? `ssh -i "${sshPemFile}" ec2-user@${inst.publicIpAddress}`
                    : null;

                  return (
                    <tr key={inst.instanceId}>
                      <td>
                        <div className="ec2-name">{inst.name}</div>
                        <div className="ec2-id mono">
                          {inst.instanceId} • {inst.availabilityZone || '—'}
                        </div>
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
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="ip-copy-btn"
                              onClick={() =>
                                copyValue(inst.publicIpAddress!, `pub:${inst.instanceId}`)
                              }
                              title="Copy Public IP"
                            >
                              <span>{inst.publicIpAddress}</span>
                              {copiedKey === `pub:${inst.instanceId}` ? (
                                <Check size={12} className="text-success" />
                              ) : (
                                <Copy size={12} />
                              )}
                            </button>
                            {sshCmd && (
                              <button
                                type="button"
                                className="btn-chip"
                                onClick={() => copyValue(sshCmd, `ssh:${inst.instanceId}`)}
                                title={sshCmd}
                              >
                                {copiedKey === `ssh:${inst.instanceId}` ? (
                                  <>
                                    <Check size={12} className="text-success" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Terminal size={12} />
                                    <span>SSH</span>
                                  </>
                                )}
                              </button>
                            )}
                            {elasticIps.some((eip) => eip.instanceId === inst.instanceId) && (
                              <span className="tag" title="Static Elastic IP attached">
                                EIP
                              </span>
                            )}
                          </div>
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
                            title="Copy Private IP"
                          >
                            <span>{inst.privateIpAddress}</span>
                            {copiedKey === `priv:${inst.instanceId}` ? (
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
                        <div className="ec2-sec-line">
                          {inst.keyName ? `Key: ${inst.keyName}` : 'No KeyPair'}
                        </div>
                        <div className="ec2-sec-sub mono">
                          {inst.securityGroups.map((sg) => sg.groupName).join(', ') || 'Default SG'}
                          {inst.ebsVolumeIds.length > 0
                            ? ` • ${inst.ebsVolumeIds.length} EBS`
                            : ''}
                        </div>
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

                          {inst.state !== 'terminated' &&
                            (confirmTerminateId === inst.instanceId ? (
                              <div className="confirm-delete">
                                <button
                                  type="button"
                                  className="btn-chip danger"
                                  disabled={isBusy}
                                  onClick={() => handleAction(inst.instanceId, 'terminate')}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  className="btn-chip"
                                  onClick={() => setConfirmTerminateId(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="ec2-btn stop icon-only"
                                disabled={isBusy}
                                onClick={() => setConfirmTerminateId(inst.instanceId)}
                                title="Terminate instance permanently"
                              >
                                <Trash2 size={14} />
                              </button>
                            ))}

                          {inst.state !== 'running' &&
                            inst.state !== 'stopped' && (
                              <span className="ec2-transitioning">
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

      {(securityGroups.length > 0 || keyPairs.length > 0) && (
        <div className="two-col-equal">
          <section className="card">
            <div className="section-head">
              <div className="guide-title">
                <Shield size={18} className="text-blue" />
                <h3>VPC Security Groups ({securityGroups.length})</h3>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Group Name / ID</th>
                    <th>VPC</th>
                    <th>Rules</th>
                    <th>Manage</th>
                  </tr>
                </thead>
                <tbody>
                  {securityGroups.map((sg) => (
                    <tr key={sg.groupId}>
                      <td>
                        <strong>{sg.groupName}</strong>
                        <div className="muted-xs mono">{sg.groupId}</div>
                      </td>
                      <td className="mono">{sg.vpcId || '-'}</td>
                      <td className="muted-xs">
                        {sg.inboundRuleCount} in • {sg.outboundRuleCount} out
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn-chip"
                          onClick={() => openSgRulesModal(sg.groupId)}
                        >
                          <Shield size={12} /> Rules
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <div className="section-head">
              <div className="guide-title">
                <KeyRound size={18} className="text-blue" />
                <h3>EC2 Key Pairs ({keyPairs.length})</h3>
              </div>
            </div>
            {keyPairs.length === 0 ? (
              <p className="muted">No SSH key pairs found in {session.region}.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Key Name</th>
                      <th>Type</th>
                      <th>Key Pair ID</th>
                      {isVaultUser && <th>Vault .pem Key</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {keyPairs.map((kp) => {
                      const stored = isVaultUser
                        ? pemKeys.find(
                            (p) => p.scopeType === 'key_name' && p.scopeValue === kp.keyName,
                          )
                        : undefined;
                      return (
                        <tr key={kp.keyPairId}>
                          <td>
                            <strong>{kp.keyName}</strong>
                          </td>
                          <td>
                            <span className="tag">{kp.keyType || 'rsa'}</span>
                          </td>
                          <td className="mono">{kp.keyPairId}</td>
                          {isVaultUser && (
                            <td>
                              <button
                                type="button"
                                className={`btn-chip ${stored ? 'pem-stored-chip' : ''}`}
                                onClick={() => openKeyPairPemModal(kp.keyName)}
                              >
                                {stored ? (
                                  <>
                                    <FileKey2 size={12} className="text-success" />
                                    <span>{stored.fileName}</span>
                                  </>
                                ) : (
                                  <>
                                    <Upload size={11} />
                                    <span>Upload .pem</span>
                                  </>
                                )}
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Elastic IPs */}
      <section className="card">
        <div className="section-head">
          <div className="guide-title">
            <div className="icon-badge secondary">
              <Globe size={18} />
            </div>
            <div>
              <div className="ec2-title-row">
                <h3>Elastic IPs ({elasticIps.length})</h3>
                {elasticIps.length > 0 && (
                  <div className="badge-group">
                    <span className="badge badge-accessible">
                      {elasticIps.filter((e) => Boolean(e.instanceId)).length} attached
                    </span>
                    {elasticIps.some((e) => !e.instanceId) && (
                      <span className="badge badge-warning">
                        {elasticIps.filter((e) => !e.instanceId).length} unattached
                      </span>
                    )}
                  </div>
                )}
              </div>
              <p className="muted-xs">
                Static public IPv4 addresses in {session.region}. Unattached EIPs bill ~$0.005/hr.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={allocatingEip}
            onClick={handleAllocateEip}
          >
            <Plus size={14} />
            {allocatingEip ? 'Allocating...' : 'Allocate Elastic IP'}
          </button>
        </div>

        {elasticIps.length === 0 ? (
          <div className="empty-box-sm" style={{ marginTop: 10 }}>
            <Globe size={28} />
            <p>No Elastic IPs allocated in {session.region}.</p>
          </div>
        ) : (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data-table ec2-table">
              <thead>
                <tr>
                  <th>Public IP / Name</th>
                  <th>Allocation ID</th>
                  <th>Associated Instance</th>
                  <th>Private IP</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {elasticIps.map((eip) => {
                  const matchedInst = eip.instanceId
                    ? instances.find((i) => i.instanceId === eip.instanceId)
                    : undefined;
                  const busy = eipBusyId === eip.allocationId;
                  return (
                    <tr key={eip.allocationId}>
                      <td>
                        <button
                          type="button"
                          className="ip-copy-btn"
                          onClick={() => copyValue(eip.publicIp, `eip:${eip.allocationId}`)}
                          title="Copy Elastic IP"
                        >
                          <span>{eip.publicIp}</span>
                          {copiedKey === `eip:${eip.allocationId}` ? (
                            <Check size={12} className="text-success" />
                          ) : (
                            <Copy size={12} />
                          )}
                        </button>
                        {eip.name && <div className="ec2-id">{eip.name}</div>}
                      </td>
                      <td className="mono ec2-id" style={{ color: '#cbd5e1' }}>
                        {eip.allocationId}
                      </td>
                      <td>
                        {eip.instanceId ? (
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <strong style={{ fontSize: '0.88rem' }}>
                                {matchedInst?.name ?? 'EC2 Instance'}
                              </strong>
                              <span className="badge ec2-state-badge badge-accessible">
                                <span className="state-dot" />
                                attached
                              </span>
                            </div>
                            <div className="ec2-id mono">{eip.instanceId}</div>
                          </div>
                        ) : (
                          <div>
                            <span className="badge ec2-state-badge badge-warning">
                              <span className="state-dot" />
                              unattached
                            </span>
                            <div className="ec2-id">~$0.005/hr idle charge</div>
                          </div>
                        )}
                      </td>
                      <td>
                        {eip.privateIpAddress ? (
                          <button
                            type="button"
                            className="ip-copy-btn"
                            onClick={() =>
                              copyValue(eip.privateIpAddress!, `eip-priv:${eip.allocationId}`)
                            }
                            title="Copy Private IP"
                          >
                            <span>{eip.privateIpAddress}</span>
                            {copiedKey === `eip-priv:${eip.allocationId}` ? (
                              <Check size={12} className="text-success" />
                            ) : (
                              <Copy size={12} />
                            )}
                          </button>
                        ) : (
                          <span className="muted-xs">—</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="ec2-actions">
                          {eip.associationId ? (
                            <button
                              type="button"
                              className="ec2-btn reboot"
                              disabled={busy}
                              onClick={() => handleDisassociateEip(eip)}
                              title="Disassociate Elastic IP from instance"
                            >
                              <Unlink size={13} />
                              <span>Disassociate</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="ec2-btn start"
                                disabled={busy || instances.length === 0}
                                onClick={() => {
                                  setAssociateTargetEip(eip);
                                  setAssociateInstanceId(instances[0]?.instanceId ?? '');
                                }}
                                title="Associate Elastic IP with an EC2 instance"
                              >
                                <Link2 size={13} />
                                <span>Associate</span>
                              </button>
                              {confirmReleaseId === eip.allocationId ? (
                                <div className="confirm-delete">
                                  <button
                                    type="button"
                                    className="btn-chip danger"
                                    disabled={busy}
                                    onClick={() => handleReleaseEip(eip)}
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-chip"
                                    onClick={() => setConfirmReleaseId(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  className="ec2-btn stop"
                                  disabled={busy}
                                  onClick={() => setConfirmReleaseId(eip.allocationId)}
                                  title="Release Elastic IP back to AWS"
                                >
                                  <Trash2 size={13} />
                                  <span>Release</span>
                                </button>
                              )}
                            </>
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
      </section>

      {associateTargetEip && (
        <div className="modal-backdrop" onClick={() => setAssociateTargetEip(null)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Associate Elastic IP</h3>
                <p className="muted mono">
                  {associateTargetEip.publicIp} ({associateTargetEip.allocationId})
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setAssociateTargetEip(null)}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleAssociateEip} className="modal-form">
              <div className="field">
                <label htmlFor="eipInstSelect">Target EC2 Instance</label>
                <CustomSelect
                  id="eipInstSelect"
                  icon={<Server size={14} />}
                  value={associateInstanceId}
                  onChange={setAssociateInstanceId}
                  searchable={instances.length > 4}
                  options={instances.map((i) => ({
                    value: i.instanceId,
                    label: i.name,
                    badge: i.instanceId,
                    subtitle: `${i.instanceType} • ${i.state}`,
                  }))}
                />
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setAssociateTargetEip(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!associateInstanceId || eipBusyId === associateTargetEip.allocationId}
                >
                  <Link2 size={14} /> Associate Elastic IP
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showLaunchModal && (
        <div className="modal-backdrop" onClick={() => setShowLaunchModal(false)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Launch Lab EC2 Instance</h3>
                <p className="muted">Uses latest Amazon Linux 2023 AMI in {session.region}.</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowLaunchModal(false)}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleLaunch} className="modal-form">
              <div className="two-col">
                <div className="field">
                  <label htmlFor="ec2Name">Instance Name Tag</label>
                  <input
                    id="ec2Name"
                    type="text"
                    value={launchName}
                    onChange={(e) => setLaunchName(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="ec2Type">Instance Type</label>
                  <CustomSelect
                    id="ec2Type"
                    icon={<Cpu size={14} />}
                    value={launchType}
                    onChange={(val) =>
                      setLaunchType(val as 't2.micro' | 't3.micro' | 't3.small')
                    }
                    options={[
                      {
                        value: 't3.micro',
                        label: 't3.micro',
                        badge: 'Free-Tier',
                        subtitle: '2 vCPU, 1 GiB RAM (Burstable)',
                      },
                      {
                        value: 't2.micro',
                        label: 't2.micro',
                        badge: 'Free-Tier',
                        subtitle: '1 vCPU, 1 GiB RAM',
                      },
                      {
                        value: 't3.small',
                        label: 't3.small',
                        badge: '2 GiB RAM',
                        subtitle: '2 vCPU, 2 GiB RAM',
                      },
                    ]}
                  />
                </div>
              </div>
              <div className="two-col">
                <div className="field">
                  <label htmlFor="ec2Key">SSH Key Pair (Optional)</label>
                  <CustomSelect
                    id="ec2Key"
                    icon={<KeyRound size={14} />}
                    value={launchKeyName}
                    onChange={setLaunchKeyName}
                    searchable={keyPairs.length > 4}
                    searchPlaceholder="Search SSH keys..."
                    options={[
                      {
                        value: '',
                        label: 'None (No SSH key)',
                        subtitle: 'Launch without EC2 key pair',
                      },
                      ...keyPairs.map((kp) => ({
                        value: kp.keyName,
                        label: kp.keyName,
                        badge: (kp.keyType || 'rsa').toUpperCase(),
                      })),
                    ]}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ec2Sg">Security Group (Optional)</label>
                  <CustomSelect
                    id="ec2Sg"
                    icon={<Shield size={14} />}
                    value={launchSgId}
                    onChange={setLaunchSgId}
                    searchable={securityGroups.length > 4}
                    searchPlaceholder="Search security groups..."
                    options={[
                      {
                        value: '',
                        label: 'Default VPC Security Group',
                        subtitle: 'Use default group in active VPC',
                      },
                      ...securityGroups.map((sg) => ({
                        value: sg.groupId,
                        label: sg.groupName,
                        badge: sg.groupId,
                        subtitle: `${sg.inboundRuleCount} inbound rule${sg.inboundRuleCount === 1 ? '' : 's'}`,
                      })),
                    ]}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowLaunchModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={launching}>
                  {launching ? 'Launching...' : 'Launch Instance'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isVaultUser && pemTarget && (
        <div className="modal-backdrop" onClick={() => setPemTarget(null)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Lock size={17} className="text-blue" />
                  EC2 Private Key (.pem) Vault
                </h3>
                <p className="muted">
                  {pemTarget.kind === 'instance'
                    ? `${pemTarget.instance.name} (${pemTarget.instance.instanceId})`
                    : `KeyPair: ${pemTarget.keyName}`}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPemTarget(null)}
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-form" style={{ gap: '0.9rem' }}>
              {pemModalError && (
                <div className="alert alert-error">
                  <XCircle size={17} />
                  <span>{pemModalError}</span>
                </div>
              )}

              {(() => {
                const instanceMatch =
                  pemTarget.kind === 'instance'
                    ? pemKeys.find(
                        (k) =>
                          k.scopeType === 'instance_id' &&
                          k.scopeValue === pemTarget.instance.instanceId,
                      )
                    : undefined;
                const kpName =
                  pemTarget.kind === 'keypair'
                    ? pemTarget.keyName
                    : pemTarget.instance.keyName;
                const keyPairMatch = kpName
                  ? pemKeys.find(
                      (k) => k.scopeType === 'key_name' && k.scopeValue === kpName,
                    )
                  : undefined;

                const matches = [
                  ...(instanceMatch
                    ? [{ item: instanceMatch, badge: 'This Instance Override' }]
                    : []),
                  ...(keyPairMatch
                    ? [{ item: keyPairMatch, badge: `KeyPair: ${kpName}` }]
                    : []),
                ];

                if (matches.length === 0) {
                  return (
                    <div className="note-box">
                      No encrypted <code>.pem</code> file stored yet for this{' '}
                      {pemTarget.kind === 'instance' ? 'instance' : 'key pair'}. Upload one below to keep it encrypted inside your Vault profile.
                    </div>
                  );
                }

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    <span className="muted-xs">Stored Encrypted Keys</span>
                    {matches.map(({ item, badge }) => (
                      <div key={item.id} className="pem-stored-card">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <FileKey2 size={15} className="text-success" />
                            <strong className="truncate">{item.fileName}</strong>
                            <span className="tag">{badge}</span>
                          </div>
                          <div className="muted-xs">
                            AES-256-GCM Vault Encrypted • Updated{' '}
                            {new Date(item.updatedAt).toLocaleDateString()}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={pemActionBusyId === item.id}
                            onClick={() => handleDownloadPem(item)}
                          >
                            <Download size={13} />
                            Download
                          </button>
                          <button
                            type="button"
                            className="btn-chip danger-ghost"
                            disabled={pemActionBusyId === item.id}
                            onClick={() => handleDeletePem(item)}
                            title="Delete stored .pem key"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              <form onSubmit={handleSavePem} className="form-grid" style={{ marginTop: 0 }}>
                {pemTarget.kind === 'instance' && pemTarget.instance.keyName && (
                  <div className="field">
                    <label>Key Assignment Scope</label>
                    <div className="pill-toggle">
                      <button
                        type="button"
                        className={`pill-toggle-btn ${pemScopeType === 'instance_id' ? 'active' : ''}`}
                        onClick={() => setPemScopeType('instance_id')}
                      >
                        This Instance Only (Different Key)
                      </button>
                      <button
                        type="button"
                        className={`pill-toggle-btn ${pemScopeType === 'key_name' ? 'active' : ''}`}
                        onClick={() => setPemScopeType('key_name')}
                      >
                        KeyPair: {pemTarget.instance.keyName}
                      </button>
                    </div>
                  </div>
                )}

                <div className="field">
                  <label htmlFor="pemFileUpload">Upload .pem File</label>
                  <div className="pem-upload-row">
                    <input
                      ref={pemFileInputRef}
                      id="pemFileUpload"
                      type="file"
                      accept=".pem,.key,.cer,.txt"
                      className="hidden-input"
                      onChange={(e) => handlePemFileSelected(e.target.files?.[0])}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => pemFileInputRef.current?.click()}
                    >
                      <Upload size={14} /> Choose .pem File
                    </button>
                    <input
                      type="text"
                      placeholder="filename.pem"
                      value={pemFileName}
                      onChange={(e) => setPemFileName(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="pemTextArea">Private Key Contents (PEM)</label>
                  <textarea
                    id="pemTextArea"
                    className="json-editor"
                    rows={5}
                    placeholder="-----BEGIN RSA PRIVATE KEY-----&#10;...&#10;-----END RSA PRIVATE KEY-----"
                    value={pemContent}
                    onChange={(e) => setPemContent(e.target.value)}
                    spellCheck={false}
                    required
                  />
                </div>

                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setPemTarget(null)}
                  >
                    Close
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={savingPem}>
                    {savingPem ? (
                      <>
                        <Loader2 size={15} className="spin" /> Encrypting & Saving...
                      </>
                    ) : (
                      <>
                        <Lock size={15} /> Store Encrypted .pem
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {activeSg && (
        <div className="modal-backdrop" onClick={() => setActiveSgId(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Shield size={18} className="text-blue" />
                  Security Group Rules: {activeSg.groupName}
                </h3>
                <p className="muted mono">
                  {activeSg.groupId} {activeSg.vpcId ? `• ${activeSg.vpcId}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setActiveSgId(null)}
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-form" style={{ gap: '1rem' }}>
              {sgModalError && (
                <div className="alert alert-error">
                  <XCircle size={17} />
                  <span>{sgModalError}</span>
                </div>
              )}

              <div className="pill-toggle">
                <button
                  type="button"
                  className={`pill-toggle-btn ${sgDirection === 'inbound' ? 'active' : ''}`}
                  onClick={() => setSgDirection('inbound')}
                >
                  Inbound Rules ({activeSg.inboundRules.length})
                </button>
                <button
                  type="button"
                  className={`pill-toggle-btn ${sgDirection === 'outbound' ? 'active' : ''}`}
                  onClick={() => setSgDirection('outbound')}
                >
                  Outbound Rules ({activeSg.outboundRules.length})
                </button>
              </div>

              <div className="table-wrap" style={{ maxHeight: 240, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Protocol</th>
                      <th>Port Range</th>
                      <th>{sgDirection === 'inbound' ? 'Source' : 'Destination'}</th>
                      <th>Description</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(sgDirection === 'inbound'
                      ? activeSg.inboundRules
                      : activeSg.outboundRules
                    ).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="muted" style={{ textAlign: 'center' }}>
                          No {sgDirection} rules configured on this security group.
                        </td>
                      </tr>
                    ) : (
                      (sgDirection === 'inbound'
                        ? activeSg.inboundRules
                        : activeSg.outboundRules
                      ).map((r, idx) => {
                        const protoLabel =
                          r.protocol === '-1' ? 'All Traffic' : r.protocol.toUpperCase();
                        const portLabel =
                          r.protocol === '-1'
                            ? 'All'
                            : r.fromPort === -1
                              ? 'All'
                              : r.fromPort === undefined
                                ? 'All'
                                : r.toPort !== undefined && r.toPort !== r.fromPort
                                  ? `${r.fromPort} - ${r.toPort}`
                                  : String(r.fromPort);
                        const targetLabel =
                          r.cidrIp || r.ipv6Cidr || r.referencedGroupId || '-';

                        return (
                          <tr key={`${r.protocol}-${portLabel}-${targetLabel}-${idx}`}>
                            <td>
                              <span className="tag">{protoLabel}</span>
                            </td>
                            <td className="mono">{portLabel}</td>
                            <td className="mono">{targetLabel}</td>
                            <td className="muted-xs">{r.description || '—'}</td>
                            <td>
                              <button
                                type="button"
                                className="btn-chip danger-ghost"
                                disabled={sgRuleBusy}
                                onClick={() => handleRemoveSgRule(sgDirection, r)}
                                title={`Remove ${sgDirection} rule`}
                              >
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <form onSubmit={handleAddSgRule} className="invoker-box">
                <div className="invoker-head">
                  <h4>
                    Add {sgDirection === 'inbound' ? 'Inbound' : 'Outbound'} Rule
                  </h4>
                  <div className="preset-row">
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => applyRulePreset('tcp', '22')}
                    >
                      SSH (22)
                    </button>
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => applyRulePreset('tcp', '80')}
                    >
                      HTTP (80)
                    </button>
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => applyRulePreset('tcp', '443')}
                    >
                      HTTPS (443)
                    </button>
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => applyRulePreset('tcp', '5432')}
                    >
                      PostgreSQL (5432)
                    </button>
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => applyRulePreset('tcp', '3306')}
                    >
                      MySQL (3306)
                    </button>
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => applyRulePreset('-1', '')}
                    >
                      All Traffic
                    </button>
                  </div>
                </div>

                <div className="two-col">
                  <div className="field">
                    <label htmlFor="sgProto">Protocol</label>
                    <CustomSelect
                      id="sgProto"
                      value={ruleProtocol}
                      onChange={setRuleProtocol}
                      options={[
                        { value: 'tcp', label: 'TCP', badge: 'tcp' },
                        { value: 'udp', label: 'UDP', badge: 'udp' },
                        { value: 'icmp', label: 'ICMP', badge: 'icmp' },
                        { value: '-1', label: 'All Traffic', badge: '-1' },
                      ]}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="sgPorts">Port / Range</label>
                    <input
                      id="sgPorts"
                      type="text"
                      placeholder={ruleProtocol === '-1' ? 'All ports' : '80 or 3000-3010'}
                      value={ruleProtocol === '-1' ? '' : rulePorts}
                      onChange={(e) => setRulePorts(e.target.value)}
                      disabled={ruleProtocol === '-1'}
                    />
                  </div>
                </div>

                <div className="two-col">
                  <div className="field">
                    <div className="label-row">
                      <label htmlFor="sgTarget">
                        {sgDirection === 'inbound' ? 'Source' : 'Destination'} (CIDR / SG ID)
                      </label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => setRuleTarget('0.0.0.0/0')}
                        >
                          0.0.0.0/0
                        </button>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => setRuleTarget('::/0')}
                        >
                          ::/0
                        </button>
                      </div>
                    </div>
                    <input
                      id="sgTarget"
                      type="text"
                      placeholder="0.0.0.0/0 or 1.2.3.4/32 or sg-..."
                      value={ruleTarget}
                      onChange={(e) => setRuleTarget(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="sgDesc">Description (Optional)</label>
                    <input
                      id="sgDesc"
                      type="text"
                      placeholder="e.g. Allow web HTTP access"
                      value={ruleDesc}
                      onChange={(e) => setRuleDesc(e.target.value)}
                    />
                  </div>
                </div>

                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setActiveSgId(null)}
                  >
                    Close
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={sgRuleBusy}>
                    <Plus size={15} />
                    {sgRuleBusy
                      ? 'Saving...'
                      : `Add ${sgDirection === 'inbound' ? 'Inbound' : 'Outbound'} Rule`}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
