import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Coins,
  CreditCard,
  Flame,
  Info,
  Loader2,
  RefreshCw,
  Wallet,
  XCircle,
} from 'lucide-react';
import { getCreditsAndBillingReport } from '../../api/client';
import type {
  AwsSessionInfo,
  CreditsAndBillingReport,
  ServiceId,
} from '../../types/aws';

interface BillingCreditsViewProps {
  session: AwsSessionInfo;
  onNavigate: (id: ServiceId) => void;
  onSessionExpired: () => void;
}

interface CreditSettings {
  totalAllowanceUsd: number;
  priorUsedUsd: number;
}

function formatUsd(val: number): string {
  return `$${val.toFixed(2)}`;
}

function mapAwsServiceToRoute(awsServiceName: string): ServiceId | null {
  const s = awsServiceName.toLowerCase();
  if (s.includes('simple storage') || s.includes('s3')) return 's3';
  if (s.includes('relational database') || s.includes('rds')) return 'rds';
  if (s.includes('lambda')) return 'lambda';
  if (s.includes('dynamodb')) return 'dynamodb';
  if (s.includes('elastic container registry') || s.includes('ecr')) return 'ecr';
  if (s.includes('kubernetes') || s.includes('eks')) return 'eks';
  if (s.includes('ec2') || s.includes('elastic compute')) return 'ec2';
  if (s.includes('sqs') || s.includes('sns')) return 'messaging';
  if (s.includes('cloudwatch')) return 'logs-iam';
  return null;
}

export function BillingCreditsView({
  session,
  onNavigate,
  onSessionExpired,
}: BillingCreditsViewProps) {
  const storageKey = `aws_student_credits_${session.identity.accountId}`;

  const [creditConfig, setCreditConfig] = useState<CreditSettings>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) return JSON.parse(saved) as CreditSettings;
    } catch {
      // ignore
    }
    return { totalAllowanceUsd: 100, priorUsedUsd: 0 };
  });

  const [report, setReport] = useState<CreditsAndBillingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getCreditsAndBillingReport(session.sessionId);
      setReport(data);
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load billing & credits report.');
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, onSessionExpired]);

  useEffect(() => {
    loadReport();
  }, [loadReport, session.region]);

  function updateCreditConfig(patch: Partial<CreditSettings>) {
    setCreditConfig((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  const mtdCreditsUsed = report?.creditsUsedMtdUsd ?? 0;
  const totalCreditsUsed = creditConfig.priorUsedUsd + mtdCreditsUsed;
  const remainingCredits = Math.max(0, creditConfig.totalAllowanceUsd - totalCreditsUsed);
  const usedPercent =
    creditConfig.totalAllowanceUsd > 0
      ? Math.min(100, (totalCreditsUsed / creditConfig.totalAllowanceUsd) * 100)
      : 0;

  return (
    <div className="view-stack">
      <section className="card toolbar-card">
        <div>
          <h3>AWS Credits, Spend & Active Resource Burn</h3>
          <p className="muted">
            Track Month-to-Date AWS Cost Explorer usage, credits applied per service, and active resources burning credits right now.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={loadReport}
          disabled={loading}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          Refresh Cost Data
        </button>
      </section>

      {error && (
        <div className="alert alert-error">
          <XCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="card loading-card">
          <Loader2 size={28} className="spin" />
          <p>Fetching AWS Cost Explorer, Budgets & scanning active resources...</p>
        </div>
      ) : (
        report && (
          <>
            {/* Credit Allowance & Remaining Calculator */}
            <section className="card">
              <div className="section-head">
                <div className="guide-title">
                  <div className="icon-badge">
                    <Wallet size={20} />
                  </div>
                  <div>
                    <h3>Student Credit Wallet Tracker</h3>
                    <p className="muted">
                      Billing period: <code>{report.periodStart}</code> to{' '}
                      <code>{report.periodEnd}</code> (UTC)
                    </p>
                  </div>
                </div>

                <div className="credit-inputs-row">
                  <div className="inline-num-field">
                    <label htmlFor="totalCredits">Total Credits (USD)</label>
                    <input
                      id="totalCredits"
                      type="number"
                      min={0}
                      step="1"
                      value={creditConfig.totalAllowanceUsd}
                      onChange={(e) =>
                        updateCreditConfig({
                          totalAllowanceUsd: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                  </div>
                  <div className="inline-num-field">
                    <label htmlFor="priorUsed">Prior Months Used (USD)</label>
                    <input
                      id="priorUsed"
                      type="number"
                      min={0}
                      step="0.01"
                      value={creditConfig.priorUsedUsd}
                      onChange={(e) =>
                        updateCreditConfig({
                          priorUsedUsd: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="kpi-row-4">
                <div className="spec-box">
                  <span className="muted-xs">Available Credit Allowance</span>
                  <strong className="kpi-val">{formatUsd(creditConfig.totalAllowanceUsd)}</strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">Credits Used (This Month)</span>
                  <strong className="kpi-val text-amber">
                    {formatUsd(report.creditsUsedMtdUsd)}
                  </strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">Estimated Remaining Credits</span>
                  <strong
                    className={`kpi-val ${
                      remainingCredits <= creditConfig.totalAllowanceUsd * 0.15
                        ? 'text-danger'
                        : 'text-success'
                    }`}
                  >
                    {formatUsd(remainingCredits)}
                  </strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">Net Out-of-Pocket (MTD)</span>
                  <strong className="kpi-val">{formatUsd(report.netCostMtdUsd)}</strong>
                </div>
              </div>

              <div className="credit-progress-wrap">
                <div className="credit-progress-labels">
                  <span>
                    Total Consumed: <strong>{formatUsd(totalCreditsUsed)}</strong> (
                    {usedPercent.toFixed(1)}%)
                  </span>
                  <span>
                    Remaining: <strong>{formatUsd(remainingCredits)}</strong>
                  </span>
                </div>
                <div className="credit-progress-track">
                  <div
                    className={`credit-progress-fill ${
                      usedPercent > 85 ? 'danger' : usedPercent > 60 ? 'warning' : ''
                    }`}
                    style={{ width: `${usedPercent}%` }}
                  />
                </div>
              </div>

              <div className="note-box" style={{ marginTop: '0.85rem' }}>
                <Info size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
                {report.creditBalanceApiNote}
              </div>
            </section>

            {/* Which Services Are Using Credits (Cost Explorer) */}
            <section className="card">
              <div className="section-head">
                <div className="guide-title">
                  <div className="icon-badge secondary">
                    <CreditCard size={20} />
                  </div>
                  <div>
                    <h3>Credit & Cost Usage by AWS Service (Month-to-Date)</h3>
                    <p className="muted">
                      Shows exactly which AWS services consumed credits or accrued charges this month.
                    </p>
                  </div>
                </div>
                <span className="tag">
                  Gross Usage: {formatUsd(report.grossUsageUsd)}
                </span>
              </div>

              {!report.costExplorerAvailable ? (
                <div className="alert alert-warning">
                  <AlertTriangle size={18} />
                  <div>
                    <strong>Cost Explorer Unavailable:</strong> {report.costExplorerMessage}
                    <div className="muted" style={{ marginTop: 4 }}>
                      To view live per-service credit usage, enable Cost Explorer in the AWS Billing Console and ensure IAM has <code>ce:GetCostAndUsage</code>. Meanwhile, see the live Active Resource Burn scanner below!
                    </div>
                  </div>
                </div>
              ) : report.serviceBreakdown.length === 0 ? (
                <div className="empty-box-sm">
                  <Coins size={30} />
                  <p>No billable usage or credit consumption recorded yet for this billing period ($0.00 MTD).</p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>AWS Service</th>
                        <th>Share</th>
                        <th>Gross Usage</th>
                        <th>Credits Applied</th>
                        <th>Net Cost</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.serviceBreakdown.map((item) => {
                        const target = mapAwsServiceToRoute(item.service);
                        return (
                          <tr key={item.service}>
                            <td>
                              <strong>{item.service}</strong>
                            </td>
                            <td style={{ minWidth: 140 }}>
                              <div className="share-bar-row">
                                <div className="share-bar-track">
                                  <div
                                    className="share-bar-fill"
                                    style={{ width: `${Math.min(100, item.sharePercent)}%` }}
                                  />
                                </div>
                                <span className="muted-xs">{item.sharePercent}%</span>
                              </div>
                            </td>
                            <td>{formatUsd(item.grossUsageUsd)}</td>
                            <td className="text-success">
                              -{formatUsd(item.creditsAppliedUsd)}
                            </td>
                            <td>
                              <strong>{formatUsd(item.netCostUsd)}</strong>
                            </td>
                            <td>
                              {target && (
                                <button
                                  type="button"
                                  className="btn-chip"
                                  onClick={() => onNavigate(target)}
                                >
                                  Inspect <ArrowRight size={12} />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* AWS Budgets if present */}
            {report.budgetsAvailable && report.budgets.length > 0 && (
              <section className="card">
                <h3 style={{ marginBottom: '0.85rem' }}>
                  Configured AWS Budgets ({report.budgets.length})
                </h3>
                <div className="rds-grid">
                  {report.budgets.map((b) => (
                    <div key={b.budgetName} className="spec-box">
                      <div className="rds-card-top">
                        <strong>{b.budgetName}</strong>
                        <span className="tag">{b.timeUnit}</span>
                      </div>
                      <p className="muted" style={{ marginTop: 6 }}>
                        Actual: <strong>{formatUsd(b.actualSpendUsd)}</strong> / Limit:{' '}
                        <strong>{formatUsd(b.limitAmountUsd)}</strong>
                        {typeof b.forecastedSpendUsd === 'number' &&
                          ` • Forecast: ${formatUsd(b.forecastedSpendUsd)}`}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Live Active Resources Consuming Credits */}
            <section className="card">
              <div className="section-head">
                <div className="guide-title">
                  <div className="icon-badge warning-badge">
                    <Flame size={20} />
                  </div>
                  <div>
                    <h3>Live Active Resources in {session.region}</h3>
                    <p className="muted">
                      Real-time scan of resources currently running or provisioned in this region (useful even before Cost Explorer updates).
                    </p>
                  </div>
                </div>
                <span className="badge badge-warning">
                  Est. Active Compute Burn: ~{formatUsd(report.estimatedActiveMonthlyUsd)}/mo
                </span>
              </div>

              {report.activeResourceBurn.length === 0 ? (
                <div className="empty-box-sm">
                  <p>No active running compute, database, or storage resources detected in {session.region}.</p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Service</th>
                        <th>Resource</th>
                        <th>Status</th>
                        <th>Est. Hourly</th>
                        <th>Est. Monthly</th>
                        <th>Cost Guidance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.activeResourceBurn.map((res, idx) => (
                        <tr key={`${res.service}-${res.resourceName}-${idx}`}>
                          <td>
                            <strong>{res.service}</strong>
                          </td>
                          <td>
                            <div>{res.resourceName}</div>
                            <div className="muted-xs">{res.detail}</div>
                          </td>
                          <td>
                            <span className="badge badge-accessible">{res.status}</span>
                          </td>
                          <td>
                            {res.estimatedHourlyUsd > 0
                              ? `$${res.estimatedHourlyUsd.toFixed(4)}/hr`
                              : 'Usage-based'}
                          </td>
                          <td>
                            {res.estimatedMonthlyUsd > 0
                              ? `~${formatUsd(res.estimatedMonthlyUsd)}/mo`
                              : 'Free Tier / Pay-per-use'}
                          </td>
                          <td className="muted">{res.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )
      )}
    </div>
  );
}
