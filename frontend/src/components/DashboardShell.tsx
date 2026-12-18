import { useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  Check,
  Cloud,
  Copy,
  Database,
  FunctionSquare,
  HardDrive,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Server,
  Table2,
  UserCheck,
  Wallet,
  Workflow,
  X,
} from 'lucide-react';
import { RegionDropdown } from './RegionDropdown';
import type { AwsSessionInfo, ServiceId } from '../types/aws';

interface DashboardShellProps {
  session: AwsSessionInfo;
  activeService: ServiceId;
  onSelectService: (id: ServiceId) => void;
  onChangeRegion: (region: string) => Promise<void>;
  onDisconnect: () => void;
  children: ReactNode;
}

interface NavItem {
  id: ServiceId;
  label: string;
  section: string;
  icon: ReactNode;
  vaultOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'overview',
    label: 'Account Overview',
    section: 'Workspace',
    icon: <LayoutDashboard size={17} />,
  },
  {
    id: 'billing',
    label: 'Credits & Billing',
    section: 'Workspace',
    icon: <Wallet size={17} />,
  },
  {
    id: 'jenkins',
    label: 'Jenkins Pipelines',
    section: 'Workspace',
    icon: <Workflow size={17} />,
    vaultOnly: true,
  },
  {
    id: 's3',
    label: 'Amazon S3 (Images)',
    section: 'Storage & Databases',
    icon: <HardDrive size={17} />,
  },
  {
    id: 'rds',
    label: 'Amazon RDS (SQL)',
    section: 'Storage & Databases',
    icon: <Database size={17} />,
  },
  {
    id: 'dynamodb',
    label: 'DynamoDB (NoSQL)',
    section: 'Storage & Databases',
    icon: <Table2 size={17} />,
  },
  {
    id: 'lambda',
    label: 'AWS Lambda',
    section: 'Compute & Containers',
    icon: <FunctionSquare size={17} />,
  },
  {
    id: 'ec2',
    label: 'Amazon EC2',
    section: 'Compute & Containers',
    icon: <Server size={17} />,
  },
  {
    id: 'ecr',
    label: 'Amazon ECR (Registry)',
    section: 'Compute & Containers',
    icon: <Box size={17} />,
  },
  {
    id: 'eks',
    label: 'Amazon EKS (Kubernetes)',
    section: 'Compute & Containers',
    icon: <Layers size={17} />,
  },
  {
    id: 'messaging',
    label: 'SQS & SNS',
    section: 'Messaging & Ops',
    icon: <MessageSquare size={17} />,
  },
  {
    id: 'logs-iam',
    label: 'CloudWatch Logs & IAM',
    section: 'Messaging & Ops',
    icon: <Activity size={17} />,
  },
];

export function DashboardShell({
  session,
  activeService,
  onSelectService,
  onChangeRegion,
  onDisconnect,
  children,
}: DashboardShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [switchingRegion, setSwitchingRegion] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const isVaultUser = Boolean(session.vaultId);
  const visibleNavItems = NAV_ITEMS.filter((item) => !item.vaultOnly || isVaultUser);
  const sections = Array.from(new Set(visibleNavItems.map((item) => item.section)));
  const currentItem = visibleNavItems.find((n) => n.id === activeService);

  const arnResource = session.identity.arn.split(':').pop() || 'AWS Principal';
  const principalName = arnResource.includes('/')
    ? arnResource.split('/').pop() || arnResource
    : arnResource;
  const principalKind = session.identity.arn.includes(':user/')
    ? 'IAM User'
    : session.identity.arn.includes(':assumed-role/') ||
      session.identity.arn.includes(':role/')
      ? 'IAM Role'
      : 'AWS Account';

  const formattedAccountId =
    session.identity.accountId.length === 12
      ? `${session.identity.accountId.slice(0, 4)}-${session.identity.accountId.slice(4, 8)}-${session.identity.accountId.slice(8)}`
      : session.identity.accountId;

  async function handleCopyAccountId() {
    try {
      await navigator.clipboard.writeText(session.identity.accountId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleRegionChange(newRegion: string) {
    setSwitchingRegion(true);
    try {
      await onChangeRegion(newRegion);
    } finally {
      setSwitchingRegion(false);
    }
  }

  return (
    <div className="console-layout">
      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-logo sm">
            <Cloud size={18} />
          </div>
          <div>
            <strong>AWS Platform</strong>
            <span className="muted-xs">Account {session.identity.accountId}</span>
          </div>
          <button
            type="button"
            className="icon-btn mobile-only"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {sections.map((section) => (
            <div key={section} className="nav-section">
              <div className="nav-section-title">{section}</div>
              {visibleNavItems.filter((item) => item.section === section).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${activeService === item.id ? 'active' : ''}`}
                  onClick={() => {
                    onSelectService(item.id);
                    setSidebarOpen(false);
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="session-widget">
            <div className="session-widget-top">
              <span className="session-live">
                <span className="dot" />
                {principalKind}
              </span>
              <button
                type="button"
                className="session-acct-btn"
                onClick={handleCopyAccountId}
                title={`Copy Account ID (${session.identity.accountId})`}
              >
                <span>{formattedAccountId}</span>
                {copiedId ? <Check size={11} /> : <Copy size={11} />}
              </button>
            </div>

            <div className="session-widget-bottom">
              <button
                type="button"
                className="session-user-btn"
                onClick={() => {
                  onSelectService('logs-iam');
                  setSidebarOpen(false);
                }}
                title={`${session.identity.arn} — Click to inspect IAM`}
              >
                <UserCheck size={15} className="session-user-icon" />
                <span className="truncate">{principalName}</span>
              </button>

              <button
                type="button"
                className="session-logout-btn"
                onClick={onDisconnect}
                title="Disconnect AWS Session"
                aria-label="Disconnect AWS Session"
              >
                <LogOut size={14} />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      <div className="console-main">
        <header className="console-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn mobile-only"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={20} />
            </button>
            <div className="topbar-title-group">
              <h2>{currentItem?.label ?? 'AWS Console'}</h2>
              <div className="topbar-sub">
                <span className="muted-xs">AWS Platform</span>
                <span className="muted-xs">•</span>
                <span className="principal-chip truncate" title={session.identity.arn}>
                  {currentItem?.section ?? 'Workspace'}
                </span>
              </div>
            </div>
          </div>

          <div className="topbar-right">
            <RegionDropdown
              value={session.region}
              disabled={switchingRegion}
              onChange={handleRegionChange}
              variant="topbar"
            />
          </div>
        </header>

        <main className="console-content">
          {session.iamValid === false && (
            <div className="alert alert-warning" style={{ marginBottom: '1rem' }}>
              <AlertTriangle size={18} />
              <span>
                <strong>IAM Credentials Expired / Unverified:</strong> Live AWS API calls may fail ({session.iamWarning || 'STS verification failed'}), but your Vault session remains unlocked so you can access stored <strong>Jenkins Pipelines</strong> and <strong>EC2 Keys</strong>.
              </span>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
