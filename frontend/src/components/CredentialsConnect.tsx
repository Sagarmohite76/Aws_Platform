import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import {
  activateAwsSession,
  deleteSavedVault,
  getVaultStatus,
  loginWithVaultPassword,
  saveEncryptedVault,
  verifyAwsCredentials,
} from '../api/client';
import { CustomSelect } from './CustomSelect';
import { RegionDropdown } from './RegionDropdown';
import type {
  AwsCredentialsForm,
  AwsSessionInfo,
  AwsVerifyResult,
  VaultPublicMetadata,
} from '../types/aws';

interface CredentialsConnectProps {
  onConnected: (session: AwsSessionInfo) => void;
}

const SAVED_VAULTS_STORAGE_KEY = 'aws_student_saved_vaults_v1';

const INITIAL_FORM: AwsCredentialsForm = {
  accessKeyId: '',
  secretAccessKey: '',
  region: 'us-east-1',
  sessionToken: '',
  endpoint: '',
  forcePathStyle: false,
  defaultBucket: '',
};

function loadSavedVaults(): VaultPublicMetadata[] {
  try {
    const raw = localStorage.getItem(SAVED_VAULTS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as VaultPublicMetadata[]) : [];
  } catch {
    return [];
  }
}

function persistSavedVaults(list: VaultPublicMetadata[]): void {
  try {
    localStorage.setItem(SAVED_VAULTS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function CredentialsConnect({ onConnected }: CredentialsConnectProps) {
  const [savedVaults, setSavedVaults] = useState<VaultPublicMetadata[]>(() =>
    loadSavedVaults(),
  );
  const [loginMode, setLoginMode] = useState<'iam' | 'vault'>(() =>
    loadSavedVaults().length > 0 ? 'vault' : 'iam',
  );
  const [vaultConfigured, setVaultConfigured] = useState(true);

  // IAM Credentials Form State
  const [form, setForm] = useState<AwsCredentialsForm>(INITIAL_FORM);
  const [showSecret, setShowSecret] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [verifyResult, setVerifyResult] = useState<AwsVerifyResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Save Vault Password Modal State (auto-opens after verification succeeds)
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveProfileName, setSaveProfileName] = useState('');
  const [savePassword, setSavePassword] = useState('');
  const [saveConfirmPassword, setSaveConfirmPassword] = useState('');
  const [showSavePass, setShowSavePass] = useState(false);
  const [savingVault, setSavingVault] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Quick Password Login State
  const [selectedVaultId, setSelectedVaultId] = useState<string>(() => {
    const list = loadSavedVaults();
    return list[0]?.vaultId ?? '';
  });
  const [manualProfileLookup, setManualProfileLookup] = useState(
    () => loadSavedVaults().length === 0,
  );
  const [loginProfileName, setLoginProfileName] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [deletingVault, setDeletingVault] = useState(false);
  const [vaultLoginError, setVaultLoginError] = useState<string | null>(null);

  useEffect(() => {
    getVaultStatus().then((res) => setVaultConfigured(res.configured));
  }, []);

  function upsertLocalVault(vault: VaultPublicMetadata) {
    setSavedVaults((prev) => {
      const filtered = prev.filter(
        (v) =>
          v.vaultId !== vault.vaultId &&
          !(
            v.accountId === vault.accountId &&
            v.profileName.toLowerCase() === vault.profileName.toLowerCase()
          ),
      );
      const next = [vault, ...filtered];
      persistSavedVaults(next);
      return next;
    });
    setSelectedVaultId(vault.vaultId);
  }

  function removeLocalVault(vaultId: string) {
    setSavedVaults((prev) => {
      const next = prev.filter((v) => v.vaultId !== vaultId);
      persistSavedVaults(next);
      setSelectedVaultId(next[0]?.vaultId ?? '');
      if (next.length === 0) {
        setManualProfileLookup(true);
      }
      return next;
    });
  }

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

      if (result.success && result.verificationToken && vaultConfigured) {
        const arnPart = result.identity?.arn.split(':').pop() ?? '';
        const defaultName = arnPart.includes('/')
          ? arnPart.split('/').pop() || 'My AWS Vault'
          : `AWS-${result.identity?.accountId.slice(-4) ?? 'Vault'}`;

        setSaveProfileName(defaultName);
        setSavePassword('');
        setSaveConfirmPassword('');
        setSaveError(null);
        setShowSaveModal(true);
      }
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

  async function handleSaveAndLaunch(e: FormEvent) {
    e.preventDefault();
    if (!verifyResult?.verificationToken) return;

    if (savePassword.length < 6) {
      setSaveError('Password must be at least 6 characters.');
      return;
    }
    if (savePassword !== saveConfirmPassword) {
      setSaveError('Passwords do not match.');
      return;
    }

    setSavingVault(true);
    setSaveError(null);
    try {
      const { session, vault } = await saveEncryptedVault(
        verifyResult.verificationToken,
        saveProfileName.trim(),
        savePassword,
      );
      upsertLocalVault(vault);
      setShowSaveModal(false);
      onConnected(session);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Failed to store encrypted vault.',
      );
    } finally {
      setSavingVault(false);
    }
  }

  async function handleLaunchWithoutSaving() {
    if (!verifyResult?.success || !verifyResult.verificationToken) return;
    setIsActivating(true);
    setErrorMessage(null);

    try {
      const session = await activateAwsSession(verifyResult.verificationToken);
      setShowSaveModal(false);
      onConnected(session);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to activate AWS session.',
      );
    } finally {
      setIsActivating(false);
    }
  }

  async function handleQuickVaultLogin(e: FormEvent) {
    e.preventDefault();
    setUnlocking(true);
    setVaultLoginError(null);

    try {
      const payload =
        !manualProfileLookup && selectedVaultId
          ? { vaultId: selectedVaultId, password: loginPassword }
          : { profileName: loginProfileName.trim(), password: loginPassword };

      const { session, vault } = await loginWithVaultPassword(payload);
      upsertLocalVault(vault);
      onConnected(session);
    } catch (err) {
      setVaultLoginError(
        err instanceof Error ? err.message : 'Failed to unlock saved vault.',
      );
    } finally {
      setUnlocking(false);
    }
  }

  async function handleDeleteFromDb() {
    if (!selectedVaultId) return;
    if (!loginPassword) {
      setVaultLoginError('Enter your vault password first to delete it from the database.');
      return;
    }

    setDeletingVault(true);
    setVaultLoginError(null);
    try {
      await deleteSavedVault(selectedVaultId, loginPassword);
      removeLocalVault(selectedVaultId);
      setLoginPassword('');
    } catch (err) {
      setVaultLoginError(
        err instanceof Error ? err.message : 'Failed to delete saved vault.',
      );
    } finally {
      setDeletingVault(false);
    }
  }

  const fieldError = (name: keyof AwsCredentialsForm) =>
    verifyResult?.fieldErrors?.[name]?.[0];

  const activeSavedVault = savedVaults.find((v) => v.vaultId === selectedVaultId);

  const showDiagnosticsPanel = loginMode === 'iam' && (isVerifying || Boolean(verifyResult));

  return (
    <div className={`connect-page ${showDiagnosticsPanel ? 'wide' : 'compact'}`}>
      <div className="connect-hero">
        <div className="hero-badge">
          <Cloud size={16} />
          <span>AWS Platform</span>
        </div>
        <h1>Sign in to AWS Cloud Console</h1>
        <p>
          Verify your IAM credentials live or unlock your encrypted vault with a password.
        </p>
      </div>

      <div className={`setup-layout ${showDiagnosticsPanel ? '' : 'centered'}`}>
        <section className="card login-card">
          <div className="login-mode-tabs">
            <button
              type="button"
              className={`login-mode-tab ${loginMode === 'iam' ? 'active' : ''}`}
              onClick={() => setLoginMode('iam')}
            >
              <KeyRound size={15} />
              Verify New IAM Keys
            </button>
            <button
              type="button"
              className={`login-mode-tab ${loginMode === 'vault' ? 'active' : ''}`}
              onClick={() => setLoginMode('vault')}
            >
              <Unlock size={15} />
              Password Quick Login
              {savedVaults.length > 0 && (
                <span className="tab-count">{savedVaults.length}</span>
              )}
            </button>
          </div>

          {loginMode === 'vault' ? (
            <div className="vault-login-pane">
              <div className="card-header">
                <div className="icon-badge secondary">
                  <Database size={20} />
                </div>
                <div>
                  <h2>Unlock Encrypted AWS Vault</h2>
                  <p className="muted">
                    Enter your vault password to decrypt your stored IAM keys from PostgreSQL and log in automatically.
                  </p>
                </div>
              </div>

              {!vaultConfigured ? (
                <div className="alert alert-warning">
                  <ShieldAlert size={18} />
                  <span>
                    PostgreSQL vault storage is not configured on this backend (`DATABASE_URL` missing). Switch to <strong>Verify New IAM Keys</strong>.
                  </span>
                </div>
              ) : (
                <form onSubmit={handleQuickVaultLogin} className="form-grid">
                  {savedVaults.length > 0 && !manualProfileLookup ? (
                    <div className="field">
                      <div className="label-row">
                        <label htmlFor="savedVaultSelect">Saved Vault Profile</label>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => setManualProfileLookup(true)}
                        >
                          Login with another profile name
                        </button>
                      </div>
                      <CustomSelect
                        id="savedVaultSelect"
                        icon={<Database size={14} />}
                        value={selectedVaultId}
                        searchable={savedVaults.length > 4}
                        searchPlaceholder="Search saved profiles..."
                        onChange={(val) => {
                          setSelectedVaultId(val);
                          setVaultLoginError(null);
                        }}
                        options={savedVaults.map((v) => ({
                          value: v.vaultId,
                          label: v.profileName,
                          badge: `${v.region}`,
                          subtitle: `Account ${v.accountId}`,
                        }))}
                      />
                      {activeSavedVault && (
                        <span className="muted-xs mono">
                          ARN: {activeSavedVault.arn}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="field">
                      <div className="label-row">
                        <label htmlFor="loginProfileName">
                          Vault Profile Name <span className="req">*</span>
                        </label>
                        {savedVaults.length > 0 && (
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => setManualProfileLookup(false)}
                          >
                            Use saved browser profile
                          </button>
                        )}
                      </div>
                      <input
                        id="loginProfileName"
                        type="text"
                        placeholder="e.g. Sagar"
                        value={loginProfileName}
                        onChange={(e) => {
                          setLoginProfileName(e.target.value);
                          setVaultLoginError(null);
                        }}
                        required
                      />
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor="loginPassword">
                      Vault Password <span className="req">*</span>
                    </label>
                    <div className="input-with-action">
                      <input
                        id="loginPassword"
                        type={showLoginPass ? 'text' : 'password'}
                        placeholder="Enter your vault password"
                        value={loginPassword}
                        onChange={(e) => {
                          setLoginPassword(e.target.value);
                          setVaultLoginError(null);
                        }}
                        required
                      />
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setShowLoginPass((v) => !v)}
                        aria-label={showLoginPass ? 'Hide password' : 'Show password'}
                      >
                        {showLoginPass ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  {vaultLoginError && (
                    <div className="alert alert-error">
                      <XCircle size={18} />
                      <span>{vaultLoginError}</span>
                    </div>
                  )}

                  <div className="form-actions">
                    <button
                      type="submit"
                      className="btn btn-success"
                      disabled={unlocking}
                    >
                      {unlocking ? (
                        <>
                          <Loader2 size={16} className="spin" />
                          Decrypting & Logging In...
                        </>
                      ) : (
                        <>
                          <Unlock size={16} />
                          Unlock & Auto-Login
                        </>
                      )}
                    </button>

                    {!manualProfileLookup && selectedVaultId && (
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={handleDeleteFromDb}
                        disabled={deletingVault}
                        title="Requires vault password above"
                      >
                        <Trash2 size={14} />
                        {deletingVault ? 'Deleting...' : 'Delete from DB'}
                      </button>
                    )}
                  </div>
                </form>
              )}
            </div>
          ) : (
            <>
              <div className="card-header">
                <div className="icon-badge">
                  <KeyRound size={20} />
                </div>
                <div>
                  <h2>AWS IAM Credentials</h2>
                  <p className="muted">
                    Verify your credentials via AWS STS, then optionally encrypt and save them with a password in PostgreSQL.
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
                          onChange={(e) =>
                            updateField('forcePathStyle', e.target.checked)
                          }
                        />
                        <span>
                          Force S3 path-style URLs (recommended for LocalStack / MinIO)
                        </span>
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
                    <>
                      {vaultConfigured && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => setShowSaveModal(true)}
                        >
                          <Lock size={15} />
                          Save with Password
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-success"
                        onClick={handleLaunchWithoutSaving}
                        disabled={isActivating}
                      >
                        {isActivating ? (
                          <>
                            <Loader2 size={16} className="spin" />
                            Launching...
                          </>
                        ) : (
                          <>
                            Launch Dashboard
                            <ArrowRight size={16} />
                          </>
                        )}
                      </button>
                    </>
                  )}
                </div>
              </form>
            </>
          )}

          <div className="login-security-foot">
            <Lock size={13} />
            <span>AWS STS verified • AES-256-GCM encrypted vault</span>
          </div>
        </section>

        {showDiagnosticsPanel && (
          <aside className="card">
            <div className="card-header">
              <div className="icon-badge secondary">
                <ShieldCheck size={20} />
              </div>
              <div>
                <h2>Verification Results</h2>
                <p className="muted">Live STS identity & AWS service checks.</p>
              </div>
            </div>

            {isVerifying && (
              <div className="testing-placeholder">
                <Loader2 size={28} className="spin" />
                <p>
                  Authenticating via AWS STS and probing services in {form.region}...
                </p>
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
                      <li
                        key={probe.service}
                        className={`probe-item status-${probe.status}`}
                      >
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
        )}
      </div>

      {/* Save Encrypted Credentials Modal Popup */}
      {showSaveModal && verifyResult?.success && (
        <div
          className="modal-backdrop"
          onClick={() => setShowSaveModal(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="modal-card modal-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div className="guide-title">
                <div className="icon-badge secondary">
                  <Lock size={18} />
                </div>
                <div>
                  <h3>Save Encrypted IAM Vault</h3>
                  <p className="muted">
                    Verified Account {verifyResult.identity?.accountId}. Set a password to store your IAM keys encrypted in PostgreSQL for 1-step future login.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowSaveModal(false)}
                aria-label="Close popup"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveAndLaunch} className="modal-form">
              <div className="field">
                <label htmlFor="vaultProfileName">
                  Profile Name <span className="req">*</span>
                </label>
                <input
                  id="vaultProfileName"
                  type="text"
                  placeholder="e.g. Sagar"
                  value={saveProfileName}
                  onChange={(e) => setSaveProfileName(e.target.value)}
                  minLength={2}
                  maxLength={64}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="vaultPassword">
                  Vault Password (min 6 chars) <span className="req">*</span>
                </label>
                <div className="input-with-action">
                  <input
                    id="vaultPassword"
                    type={showSavePass ? 'text' : 'password'}
                    placeholder="Create a strong password"
                    value={savePassword}
                    onChange={(e) => setSavePassword(e.target.value)}
                    minLength={6}
                    required
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setShowSavePass((v) => !v)}
                    aria-label={showSavePass ? 'Hide password' : 'Show password'}
                  >
                    {showSavePass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="vaultConfirmPassword">
                  Confirm Password <span className="req">*</span>
                </label>
                <input
                  id="vaultConfirmPassword"
                  type={showSavePass ? 'text' : 'password'}
                  placeholder="Re-enter password"
                  value={saveConfirmPassword}
                  onChange={(e) => setSaveConfirmPassword(e.target.value)}
                  minLength={6}
                  required
                />
              </div>

              {saveError && (
                <div className="alert alert-error">
                  <XCircle size={17} />
                  <span>{saveError}</span>
                </div>
              )}

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleLaunchWithoutSaving}
                  disabled={savingVault || isActivating}
                >
                  Skip Saving & Launch
                </button>
                <button
                  type="submit"
                  className="btn btn-success"
                  disabled={savingVault || isActivating}
                >
                  {savingVault ? (
                    <>
                      <Loader2 size={15} className="spin" />
                      Encrypting & Saving...
                    </>
                  ) : (
                    <>
                      <Lock size={15} />
                      Save Encrypted & Launch
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
