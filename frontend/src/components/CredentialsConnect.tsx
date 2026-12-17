import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { activateAwsSession, verifyAwsCredentials } from '../api/client';
import { RegionDropdown } from './RegionDropdown';
import type { AwsCredentialsForm, AwsSessionInfo, AwsVerifyResult } from '../types/aws';

interface CredentialsConnectProps {
  onConnected: (session: AwsSessionInfo) => void;
}

const INITIAL_FORM: AwsCredentialsForm = {
  accessKeyId: '',
  secretAccessKey: '',
  region: 'us-east-1',
  sessionToken: '',
  endpoint: '',
  forcePathStyle: false,
  defaultBucket: '',
};

export function CredentialsConnect({ onConnected }: CredentialsConnectProps) {
  const [form, setForm] = useState<AwsCredentialsForm>(INITIAL_FORM);
  const [showSecret, setShowSecret] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [verifyResult, setVerifyResult] = useState<AwsVerifyResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function updateField<K extends keyof AwsCredentialsForm>(
    key: K,
    value: AwsCredentialsForm[K],
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (verifyResult) setVerifyResult(null);
    if (errorMessage) setErrorMessage(null);
  }

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    setIsVerifying(true);
    setErrorMessage(null);
    setVerifyResult(null);

    try {
      const result = await verifyAwsCredentials(form);
      setVerifyResult(result);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to reach backend verification API.',
      );
    } finally {
      setIsVerifying(false);
    }
  }

  async function handleLaunch() {
    if (!verifyResult?.success || !verifyResult.verificationToken) return;
    setIsActivating(true);
    setErrorMessage(null);

    try {
      const session = await activateAwsSession(verifyResult.verificationToken);
      onConnected(session);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to activate AWS session.',
      );
    } finally {
      setIsActivating(false);
    }
  }

  const fieldError = (name: keyof AwsCredentialsForm) =>
    verifyResult?.fieldErrors?.[name]?.[0];

  return (
    <div className="connect-page">
      <div className="connect-hero">
        <div className="hero-badge">
          <Cloud size={18} />
          <span>AWS Student Cloud Studio • Production Sandbox</span>
        </div>
        <h1>Verify AWS Credentials & Launch Multi-Service Console</h1>
        <p>
          Test your IAM credentials live across <strong>STS, S3, Lambda, RDS, DynamoDB, EC2, SQS, SNS, CloudWatch Logs</strong>, and launch an interactive student cloud dashboard.
        </p>
      </div>

      <div className="setup-layout">
        <section className="card">
          <div className="card-header">
            <div className="icon-badge">
              <KeyRound size={20} />
            </div>
            <div>
              <h2>AWS IAM Credentials</h2>
              <p className="muted">
                Credentials are verified via AWS STS and kept only in backend server memory during your session.
              </p>
            </div>
          </div>

          <form onSubmit={handleVerify} className="form-grid" noValidate>
            <div className="field">
              <label htmlFor="accessKeyId">
                AWS Access Key ID <span className="req">*</span>
              </label>
              <input
                id="accessKeyId"
                type="text"
                placeholder="AKIAIOSFODNN7EXAMPLE"
                autoComplete="off"
                spellCheck={false}
                value={form.accessKeyId}
                onChange={(e) => updateField('accessKeyId', e.target.value)}
                required
              />
              {fieldError('accessKeyId') && (
                <span className="field-error">{fieldError('accessKeyId')}</span>
              )}
            </div>

            <div className="field">
              <label htmlFor="secretAccessKey">
                AWS Secret Access Key <span className="req">*</span>
              </label>
              <div className="input-with-action">
                <input
                  id="secretAccessKey"
                  type={showSecret ? 'text' : 'password'}
                  placeholder="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
                  autoComplete="off"
                  spellCheck={false}
                  value={form.secretAccessKey}
                  onChange={(e) => updateField('secretAccessKey', e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setShowSecret((v) => !v)}
                  aria-label={showSecret ? 'Hide secret key' : 'Show secret key'}
                >
                  {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {fieldError('secretAccessKey') && (
                <span className="field-error">{fieldError('secretAccessKey')}</span>
              )}
            </div>

            <div className="two-col">
              <div className="field">
                <label>
                  Default AWS Region <span className="req">*</span>
                </label>
                <RegionDropdown
                  value={form.region}
                  onChange={(region) => updateField('region', region)}
                  variant="form"
                />
                {fieldError('region') && (
                  <span className="field-error">{fieldError('region')}</span>
                )}
              </div>

              <div className="field">
                <label htmlFor="defaultBucket">Default S3 Bucket (Optional)</label>
                <input
                  id="defaultBucket"
                  type="text"
                  placeholder="my-student-images-bucket"
                  autoComplete="off"
                  spellCheck={false}
                  value={form.defaultBucket}
                  onChange={(e) => updateField('defaultBucket', e.target.value)}
                />
                {fieldError('defaultBucket') && (
                  <span className="field-error">{fieldError('defaultBucket')}</span>
                )}
              </div>
            </div>

            <div>
              <button
                type="button"
                className="collapse-toggle"
                onClick={() => setShowAdvanced((v) => !v)}
              >
                {showAdvanced ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                <span>Advanced Options (STS Session Token / LocalStack Endpoint)</span>
              </button>

              {showAdvanced && (
                <div className="advanced-box">
                  <div className="field">
                    <label htmlFor="sessionToken">AWS Session Token (Temporary STS)</label>
                    <input
                      id="sessionToken"
                      type="password"
                      placeholder="Optional temporary session token"
                      autoComplete="off"
                      value={form.sessionToken}
                      onChange={(e) => updateField('sessionToken', e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="endpoint">
                      Custom AWS Endpoint URL (Optional, e.g. LocalStack)
                    </label>
                    <input
                      id="endpoint"
                      type="url"
                      placeholder="http://localhost:4566"
                      value={form.endpoint}
                      onChange={(e) => updateField('endpoint', e.target.value)}
                    />
                    {fieldError('endpoint') && (
                      <span className="field-error">{fieldError('endpoint')}</span>
                    )}
                  </div>

                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={form.forcePathStyle}
                      onChange={(e) => updateField('forcePathStyle', e.target.checked)}
                    />
                    <span>Force S3 path-style URLs (recommended for LocalStack / MinIO)</span>
                  </label>
                </div>
              )}
            </div>

            {errorMessage && (
              <div className="alert alert-error">
                <XCircle size={18} />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={isVerifying}>
                {isVerifying ? (
                  <>
                    <Loader2 size={16} className="spin" />
                    Verifying Across AWS Services...
                  </>
                ) : (
                  <>
                    <ShieldCheck size={16} />
                    Test & Verify Credentials
                  </>
                )}
              </button>

              {verifyResult?.success && verifyResult.verificationToken && (
                <button
                  type="button"
                  className="btn btn-success"
                  onClick={handleLaunch}
                  disabled={isActivating}
                >
                  {isActivating ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Launching Console...
                    </>
                  ) : (
                    <>
                      Launch AWS Dashboard
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>
              )}
            </div>
          </form>
        </section>

        <aside className="card">
          <div className="card-header">
            <div className="icon-badge secondary">
              <Lock size={20} />
            </div>
            <div>
              <h2>Identity & Service Permission Matrix</h2>
              <p className="muted">
                Live AWS STS check + non-destructive capability probes across 9 services.
              </p>
            </div>
          </div>

          {!verifyResult && !isVerifying && (
            <div className="empty-diagnostics">
              <p>
                Click <strong>Test & Verify Credentials</strong> to verify your AWS account and discover which services your IAM user/role can access:
              </p>
              <div className="pill-grid">
                {[
                  'STS Identity',
                  'S3 Storage',
                  'Lambda',
                  'RDS Databases',
                  'DynamoDB',
                  'EC2 Compute',
                  'ECR Registry',
                  'EKS Kubernetes',
                  'SQS Queues',
                  'SNS Topics',
                  'CloudWatch Logs',
                  'IAM',
                  'Credits & Billing',
                ].map((name) => (
                  <span key={name} className="service-chip">
                    {name}
                  </span>
                ))}
              </div>
              <div className="note-box">
                <strong>Student tip:</strong> Even if your IAM user only has permissions for S3 or Lambda, verification succeeds once STS authenticates you — restricted services will safely show their exact IAM error inside the dashboard.
              </div>
            </div>
          )}

          {isVerifying && (
            <div className="testing-placeholder">
              <Loader2 size={28} className="spin" />
              <p>Authenticating via AWS STS and probing service permissions in {form.region}...</p>
            </div>
          )}

          {verifyResult && (
            <div className="diagnostics-results">
              <div
                className={`alert ${
                  verifyResult.success ? 'alert-success' : 'alert-error'
                }`}
              >
                {verifyResult.success ? (
                  <CheckCircle2 size={18} />
                ) : (
                  <XCircle size={18} />
                )}
                <span>{verifyResult.summary}</span>
              </div>

              {verifyResult.identity && (
                <div className="identity-box">
                  <div>
                    <span className="muted-xs">Account ID</span>
                    <strong>{verifyResult.identity.accountId}</strong>
                  </div>
                  <div>
                    <span className="muted-xs">Caller ARN</span>
                    <strong className="mono">{verifyResult.identity.arn}</strong>
                  </div>
                </div>
              )}

              {verifyResult.probes.length > 0 && (
                <ul className="probe-list">
                  {verifyResult.probes.map((probe) => (
                    <li key={probe.service} className={`probe-item status-${probe.status}`}>
                      <div className="probe-icon">
                        {probe.status === 'accessible' && <CheckCircle2 size={16} />}
                        {probe.status === 'denied' && <ShieldAlert size={16} />}
                        {probe.status === 'error' && <XCircle size={16} />}
                      </div>
                      <div className="probe-content">
                        <div className="probe-top">
                          <strong>{probe.label}</strong>
                          <span className="duration-pill">{probe.durationMs} ms</span>
                        </div>
                        <p>{probe.message}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
