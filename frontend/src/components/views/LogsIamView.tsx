import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Terminal,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { CustomSelect } from '../CustomSelect';
import {
  createLogGroup,
  deleteLogGroup,
  filterLogEvents,
  getIamSummary,
  getLogEvents,
  listLogGroups,
  setLogGroupRetention,
} from '../../api/client';
import type {
  AwsSessionInfo,
  IamSummary,
  LogEventEntry,
  LogGroupSummary,
  LogStreamSummary,
} from '../../types/aws';

interface LogsIamViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

export function LogsIamView({ session, onSessionExpired }: LogsIamViewProps) {
  const [groups, setGroups] = useState<LogGroupSummary[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [streams, setStreams] = useState<LogStreamSummary[]>([]);
  const [streamName, setStreamName] = useState<string | undefined>();
  const [events, setEvents] = useState<LogEventEntry[]>([]);
  const [iam, setIam] = useState<IamSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingEvents, setLoadingEvents] = useState(false);

  const [newGroupName, setNewGroupName] = useState('');
  const [filterPattern, setFilterPattern] = useState('');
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

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [grpList, iamData] = await Promise.all([
        listLogGroups(session.sessionId).catch(() => []),
        getIamSummary(session.sessionId).catch(() => null),
      ]);
      setGroups(grpList);
      setIam(iamData);
      setSelectedGroup((prev) =>
        prev ? grpList.find((g) => g.logGroupName === prev)?.logGroupName ?? grpList[0]?.logGroupName ?? null : grpList[0]?.logGroupName ?? null,
      );
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to load logs/IAM info.');
      }
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, handleAuth]);

  const loadEvents = useCallback(
    async (groupName: string, requestedStream?: string) => {
      setLoadingEvents(true);
      try {
        const res = await getLogEvents(session.sessionId, groupName, requestedStream);
        setStreamName(res.streamName);
        setStreams(res.streams ?? []);
        setEvents(res.events);
      } catch (err) {
        if (!handleAuth(err)) {
          setError(err instanceof Error ? err.message : 'Failed to fetch log events.');
        }
      } finally {
        setLoadingEvents(false);
      }
    },
    [session.sessionId, handleAuth],
  );

  useEffect(() => {
    loadData();
  }, [loadData, session.region]);

  useEffect(() => {
    if (selectedGroup) {
      setFilterPattern('');
      loadEvents(selectedGroup);
    }
  }, [selectedGroup, loadEvents]);

  async function handleFilterSearch(e: FormEvent) {
    e.preventDefault();
    if (!selectedGroup) return;
    setLoadingEvents(true);
    setError(null);
    try {
      const res = await filterLogEvents(
        session.sessionId,
        selectedGroup,
        filterPattern.trim(),
      );
      setEvents(res.events);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to search log events.');
      }
    } finally {
      setLoadingEvents(false);
    }
  }

  async function handleCreateGroup(e: FormEvent) {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    setError(null);
    try {
      await createLogGroup(session.sessionId, newGroupName.trim());
      setSuccessMsg(`Created CloudWatch Log Group "${newGroupName.trim()}".`);
      setNewGroupName('');
      await loadData();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to create log group.');
      }
    }
  }

  async function handleDeleteGroup() {
    if (!selectedGroup) return;
    setError(null);
    try {
      await deleteLogGroup(session.sessionId, selectedGroup);
      setSuccessMsg(`Deleted log group "${selectedGroup}".`);
      setSelectedGroup(null);
      await loadData();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to delete log group.');
      }
    }
  }

  async function handleRetentionChange(daysStr: string) {
    if (!selectedGroup) return;
    const retention = daysStr === 'never' ? null : Number(daysStr);
    setError(null);
    try {
      await setLogGroupRetention(session.sessionId, selectedGroup, retention);
      setSuccessMsg(
        retention
          ? `Set log retention to ${retention} days on "${selectedGroup}".`
          : `Set log retention to Never Expire on "${selectedGroup}".`,
      );
      await loadData();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to update retention.');
      }
    }
  }

  const activeGroupMeta = groups.find((g) => g.logGroupName === selectedGroup);

  return (
    <div className="view-stack">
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

      {/* IAM Identity Summary */}
      <section className="card">
        <div className="section-head">
          <div className="guide-title">
            <Shield size={20} className="text-blue" />
            <div>
              <h3>IAM Caller Identity & Directory Summary</h3>
              <p className="muted">Verified via AWS STS & IAM APIs</p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={loadData}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Refresh
          </button>
        </div>

        <div className="spec-grid">
          <div className="spec-box">
            <span className="muted-xs">Account ID</span>
            <strong>{session.identity.accountId}</strong>
          </div>
          <div className="spec-box">
            <span className="muted-xs">Principal Type</span>
            <strong>{iam?.principalType ?? 'IAM Principal'}</strong>
          </div>
          <div className="spec-box">
            <span className="muted-xs">User / Role ARN</span>
            <strong className="mono">{session.identity.arn}</strong>
          </div>
          <div className="spec-box">
            <span className="muted-xs">Attached Policies</span>
            <strong>
              {iam && iam.attachedPolicies.length > 0
                ? iam.attachedPolicies.map((p) => p.policyName).join(', ')
                : 'None / Inline or Restricted'}
            </strong>
          </div>
        </div>

        {iam && ((iam.users && iam.users.length > 0) || (iam.roles && iam.roles.length > 0)) && (
          <div className="two-col-equal" style={{ marginTop: 14 }}>
            {iam.users && iam.users.length > 0 && (
              <div>
                <h4 style={{ marginBottom: 6 }}>
                  <Users size={14} style={{ verticalAlign: '-2px' }} /> IAM Users ({iam.users.length})
                </h4>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>User</th>
                        <th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {iam.users.slice(0, 10).map((u) => (
                        <tr key={u.arn}>
                          <td>
                            <strong>{u.userName}</strong>
                          </td>
                          <td className="mono">
                            {u.createDate ? new Date(u.createDate).toLocaleDateString() : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {iam.roles && iam.roles.length > 0 && (
              <div>
                <h4 style={{ marginBottom: 6 }}>IAM Roles ({iam.rolesCount})</h4>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Role Name</th>
                        <th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {iam.roles.slice(0, 10).map((r) => (
                        <tr key={r.arn}>
                          <td className="truncate">{r.roleName}</td>
                          <td className="mono">
                            {r.createDate ? new Date(r.createDate).toLocaleDateString() : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* CloudWatch Logs */}
      <div className="master-detail">
        <section className="card">
          <h3>CloudWatch Log Groups ({groups.length})</h3>
          <form onSubmit={handleCreateGroup} className="inline-create-form">
            <input
              type="text"
              placeholder="/aws/student/app"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={!newGroupName.trim()}
            >
              <Plus size={14} /> Create
            </button>
          </form>

          {loading ? (
            <div className="empty-box-sm">
              <Loader2 size={22} className="spin" />
            </div>
          ) : groups.length === 0 ? (
            <div className="empty-box-sm">
              <Activity size={26} />
              <p>No log groups visible in {session.region}.</p>
            </div>
          ) : (
            <ul className="resource-list">
              {groups.map((g) => (
                <li key={g.logGroupName}>
                  <button
                    type="button"
                    className={`resource-item ${
                      selectedGroup === g.logGroupName ? 'active' : ''
                    }`}
                    onClick={() => setSelectedGroup(g.logGroupName)}
                  >
                    <div className="resource-item-title truncate">{g.logGroupName}</div>
                    <div className="resource-item-meta">
                      <span>{(g.storedBytes / 1024).toFixed(1)} KB</span>
                      <span>
                        {g.retentionInDays ? `${g.retentionInDays}d retention` : 'Never expire'}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          {!selectedGroup ? (
            <div className="empty-box-sm">
              <Terminal size={28} />
              <p>Select a CloudWatch Log Group to search, stream, or set retention.</p>
            </div>
          ) : (
            <div className="detail-stack">
              <div className="detail-header">
                <div>
                  <h3>{selectedGroup}</h3>
                  <p className="muted mono">
                    Stream: {streamName || 'No streams recorded yet'}
                  </p>
                </div>
                <div className="toolbar-right">
                  <CustomSelect
                    compact
                    value={activeGroupMeta?.retentionInDays ? String(activeGroupMeta.retentionInDays) : 'never'}
                    onChange={handleRetentionChange}
                    options={[
                      { value: 'never', label: 'Never Expire' },
                      { value: '7', label: '7 Days', badge: '7d' },
                      { value: '14', label: '14 Days', badge: '14d' },
                      { value: '30', label: '30 Days', badge: '30d' },
                      { value: '90', label: '90 Days', badge: '90d' },
                    ]}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => loadEvents(selectedGroup, streamName)}
                    disabled={loadingEvents}
                  >
                    <RefreshCw size={14} className={loadingEvents ? 'spin' : ''} />
                    Reload
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={handleDeleteGroup}
                    title="Delete Log Group"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {streams.length > 1 && (
                <div className="field">
                  <label htmlFor="streamSelect">Switch Log Stream ({streams.length} recent)</label>
                  <CustomSelect
                    id="streamSelect"
                    value={streamName || ''}
                    searchable={streams.length > 5}
                    searchPlaceholder="Filter log streams..."
                    onChange={(val) => loadEvents(selectedGroup, val)}
                    options={streams.map((s) => ({
                      value: s.logStreamName,
                      label: s.logStreamName,
                      subtitle: s.lastEventTimestamp
                        ? `Last event: ${new Date(s.lastEventTimestamp).toLocaleString()}`
                        : undefined,
                    }))}
                  />
                </div>
              )}

              <form onSubmit={handleFilterSearch} className="inline-create-form" style={{ marginTop: 0 }}>
                <input
                  type="text"
                  placeholder="Filter pattern across all streams (e.g. ERROR, timeout, userId)..."
                  value={filterPattern}
                  onChange={(e) => setFilterPattern(e.target.value)}
                />
                <button type="submit" className="btn btn-secondary btn-sm" disabled={loadingEvents}>
                  <Search size={14} /> Search Logs
                </button>
              </form>

              {loadingEvents ? (
                <div className="empty-box-sm">
                  <Loader2 size={22} className="spin" />
                </div>
              ) : events.length === 0 ? (
                <p className="muted">No matching log events found in this log group.</p>
              ) : (
                <div className="code-panel">
                  <div className="code-panel-bar">Log Events ({events.length})</div>
                  <pre className="log-stream-pre">
                    {events
                      .map((ev) => `[${ev.timestamp}] ${ev.message}`)
                      .join('\n')}
                  </pre>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
