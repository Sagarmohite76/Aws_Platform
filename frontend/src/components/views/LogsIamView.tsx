import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Loader2,
  RefreshCw,
  Shield,
  Terminal,
  XCircle,
} from 'lucide-react';
import { getIamSummary, getLogEvents, listLogGroups } from '../../api/client';
import type {
  AwsSessionInfo,
  IamSummary,
  LogEventEntry,
  LogGroupSummary,
} from '../../types/aws';

interface LogsIamViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

export function LogsIamView({ session, onSessionExpired }: LogsIamViewProps) {
  const [groups, setGroups] = useState<LogGroupSummary[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [streamName, setStreamName] = useState<string | undefined>();
  const [events, setEvents] = useState<LogEventEntry[]>([]);
  const [iam, setIam] = useState<IamSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setSelectedGroup((prev) => prev ?? grpList[0]?.logGroupName ?? null);
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load logs/IAM info.');
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, onSessionExpired]);

  const loadEvents = useCallback(
    async (groupName: string) => {
      setLoadingEvents(true);
      try {
        const res = await getLogEvents(session.sessionId, groupName);
        setStreamName(res.streamName);
        setEvents(res.events);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch log events.');
      } finally {
        setLoadingEvents(false);
      }
    },
    [session.sessionId],
  );

  useEffect(() => {
    loadData();
  }, [loadData, session.region]);

  useEffect(() => {
    if (selectedGroup) {
      loadEvents(selectedGroup);
    }
  }, [selectedGroup, loadEvents]);

  return (
    <div className="view-stack">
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
              <h3>IAM Caller Identity & Permissions Summary</h3>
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
      </section>

      {/* CloudWatch Logs */}
      <div className="master-detail">
        <section className="card">
          <h3>CloudWatch Log Groups ({groups.length})</h3>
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
                      {g.retentionInDays && <span>{g.retentionInDays}d retention</span>}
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
              <p>Select a CloudWatch Log Group to inspect recent log stream events.</p>
            </div>
          ) : (
            <div className="detail-stack">
              <div className="detail-header">
                <div>
                  <h3>{selectedGroup}</h3>
                  <p className="muted mono">
                    Latest Stream: {streamName || 'No streams recorded yet'}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => loadEvents(selectedGroup)}
                  disabled={loadingEvents}
                >
                  <RefreshCw size={14} className={loadingEvents ? 'spin' : ''} />
                  Reload Logs
                </button>
              </div>

              {loadingEvents ? (
                <div className="empty-box-sm">
                  <Loader2 size={22} className="spin" />
                </div>
              ) : events.length === 0 ? (
                <p className="muted">No recent log events found in this log group.</p>
              ) : (
                <div className="code-panel">
                  <div className="code-panel-bar">Recent Log Events ({events.length})</div>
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
