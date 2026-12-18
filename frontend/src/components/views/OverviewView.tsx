import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Activity,
  ArrowRight,
  Box,
  CheckCircle2,
  Database,
  FunctionSquare,
  HardDrive,
  Layers,
  Loader2,
  MessageSquare,
  RefreshCw,
  Server,
  ShieldAlert,
  Table2,
  Wallet,
  XCircle,
} from 'lucide-react';
import { getAwsOverview } from '../../api/client';
import type {
  AwsSessionInfo,
  AwsVerifyResult,
  ServiceId,
  ServiceProbeResult,
} from '../../types/aws';

interface OverviewViewProps {
  session: AwsSessionInfo;
  onNavigate: (id: ServiceId) => void;
  onSessionExpired: () => void;
}

const SERVICE_TO_VIEW: Record<ServiceProbeResult['service'], ServiceId> = {
  sts: 'logs-iam',
  s3: 's3',
  lambda: 'lambda',
  rds: 'rds',
  dynamodb: 'dynamodb',
  ec2: 'ec2',
  ecr: 'ecr',
  eks: 'eks',
  sqs: 'messaging',
  sns: 'messaging',
  logs: 'logs-iam',
  iam: 'logs-iam',
  billing: 'billing',
};

const SERVICE_ICON: Record<ServiceProbeResult['service'], ReactNode> = {
  sts: <Activity size={18} />,
  s3: <HardDrive size={18} />,
  lambda: <FunctionSquare size={18} />,
  rds: <Database size={18} />,
  dynamodb: <Table2 size={18} />,
  ec2: <Server size={18} />,
  ecr: <Box size={18} />,
  eks: <Layers size={18} />,
  sqs: <MessageSquare size={18} />,
  sns: <MessageSquare size={18} />,
  logs: <Activity size={18} />,
  iam: <Activity size={18} />,
  billing: <Wallet size={18} />,
};

export function OverviewView({
  session,
  onNavigate,
  onSessionExpired,
}: OverviewViewProps) {
  const [overview, setOverview] = useState<AwsVerifyResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAwsOverview(session.sessionId);
      setOverview(data);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load AWS overview.');
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, onSessionExpired]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, session.region]);

  const probes = overview?.probes.filter((p) => p.service !== 'sts') ?? [];
  const accessibleCount = probes.filter((p) => p.status === 'accessible').length;

  return (
    <div className="view-stack">
      <section className="card overview-hero">
        <div>
          <span className="status-dot-pill">
            <span className="dot" />
            Active Session • {session.region}
          </span>
          <h3>AWS Account {session.identity.accountId}</h3>
          <p className="muted">
            Authenticated Principal: <code>{session.identity.arn}</code>
          </p>
        </div>
        <div className="overview-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={loadOverview}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            Refresh Service Scan
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigate('billing')}
          >
            Credits & Billing
            <ArrowRight size={15} />
          </button>
        </div>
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
          <p>Scanning AWS service permissions & resources in {session.region}...</p>
        </div>
      ) : (
        <>
          <div className="kpi-row">
            <div className="card kpi-card">
              <span className="muted-xs">Accessible Services</span>
              <strong>
                {accessibleCount} / {probes.length}
              </strong>
              <span className="muted-xs">In region {session.region}</span>
            </div>
            <div className="card kpi-card">
              <span className="muted-xs">Active Region</span>
              <strong>{session.region}</strong>
              <span className="muted-xs">Switchable anytime in topbar</span>
            </div>
            <div className="card kpi-card">
              <span className="muted-xs">Default S3 Bucket</span>
              <strong className="truncate">{session.defaultBucket || 'Not set'}</strong>
              <span className="muted-xs">Configure inside S3 studio</span>
            </div>
          </div>

          <section className="card">
            <div className="section-head">
              <div>
                <h3>AWS Services Directory</h3>
                <p className="muted">
                  Click any service card to inspect live resources, run tests, or practice student labs.
                </p>
              </div>
            </div>

            <div className="service-cards-grid">
              {probes.map((probe) => (
                <button
                  key={probe.service}
                  type="button"
                  className={`service-card status-${probe.status}`}
                  onClick={() => onNavigate(SERVICE_TO_VIEW[probe.service])}
                >
                  <div className="service-card-top">
                    <div className="service-icon-box">
                      {SERVICE_ICON[probe.service]}
                    </div>
                    <span className={`badge badge-${probe.status}`}>
                      {probe.status === 'accessible' && <CheckCircle2 size={12} />}
                      {probe.status === 'denied' && <ShieldAlert size={12} />}
                      {probe.status === 'error' && <XCircle size={12} />}
                      {probe.status === 'accessible'
                        ? 'Accessible'
                        : probe.status === 'denied'
                          ? 'Access Denied'
                          : 'Error'}
                    </span>
                  </div>
                  <h4>{probe.label}</h4>
                  <p className="muted">{probe.message}</p>
                  <div className="service-card-foot">
                    <span>
                      {typeof probe.resourceCount === 'number'
                        ? `${probe.resourceCount} resource${probe.resourceCount === 1 ? '' : 's'}`
                        : 'Open workspace'}
                    </span>
                    <ArrowRight size={14} />
                  </div>
                </button>
              ))}
            </div>
          </section>
        </>
      )}

      <section className="card cost-guardrail">
        <h3>Student AWS Cost & Security Guardrails</h3>
        <div className="guardrail-grid">
          <div>
            <strong>Stop Idle Compute & Databases</strong>
            <p className="muted">
              Always stop unused EC2 instances and RDS databases when you finish studying.
            </p>
          </div>
          <div>
            <strong>Prefer Serverless & Free Tier</strong>
            <p className="muted">
              Lambda, DynamoDB (On-Demand), SQS, SNS, and S3 stay free or pennies for student workloads.
            </p>
          </div>
          <div>
            <strong>Least-Privilege IAM</strong>
            <p className="muted">
              Use the Student Guide IAM policies instead of <code>AdministratorAccess</code> whenever possible.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
