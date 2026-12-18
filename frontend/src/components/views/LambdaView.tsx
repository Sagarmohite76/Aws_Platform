import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Clock,
  Code2,
  Cpu,
  FunctionSquare,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sliders,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { CustomSelect } from '../CustomSelect';
import {
  createLambdaFunction,
  deleteLambdaFunction,
  getLambdaFunctionDetail,
  invokeLambdaFunction,
  listLambdaFunctions,
  updateLambdaCode,
  updateLambdaConfiguration,
} from '../../api/client';
import type {
  AwsSessionInfo,
  LambdaFunctionDetail,
  LambdaFunctionSummary,
  LambdaInvokeResult,
} from '../../types/aws';

interface LambdaViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

const EVENT_PRESETS: Record<string, string> = {
  'Hello World': JSON.stringify({ name: 'AWS Student', action: 'test' }, null, 2),
  'API Gateway HTTP': JSON.stringify(
    {
      version: '2.0',
      routeKey: 'GET /hello',
      rawPath: '/hello',
      queryStringParameters: { student: 'true' },
    },
    null,
    2,
  ),
  'S3 Object Created': JSON.stringify(
    {
      Records: [
        {
          eventName: 'ObjectCreated:Put',
          s3: {
            bucket: { name: 'my-website-images' },
            object: { key: 'website-images/sample.png', size: 102400 },
          },
        },
      ],
    },
    null,
    2,
  ),
};

const NODE_STARTER = `export const handler = async (event) => {
  console.log('Received event:', JSON.stringify(event));
  return {
    statusCode: 200,
    message: 'Hello from AWS Platform Lambda!',
    input: event,
  };
};
`;

const PYTHON_STARTER = `import json

def handler(event, context):
    print("Received event:", json.dumps(event))
    return {
        "statusCode": 200,
        "message": "Hello from Python Lambda!",
        "input": event
    }
`;

export function LambdaView({ session, onSessionExpired }: LambdaViewProps) {
  const [functions, setFunctions] = useState<LambdaFunctionSummary[]>([]);
  const [selectedFn, setSelectedFn] = useState<LambdaFunctionSummary | null>(null);
  const [detail, setDetail] = useState<LambdaFunctionDetail | null>(null);
  const [activeTab, setActiveTab] = useState<'invoke' | 'config' | 'code'>('invoke');
  const [loading, setLoading] = useState(true);
  const [invoking, setInvoking] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [deployingCode, setDeployingCode] = useState(false);
  const [confirmDeleteFn, setConfirmDeleteFn] = useState(false);

  const [payloadText, setPayloadText] = useState(EVENT_PRESETS['Hello World']);
  const [invocationType, setInvocationType] = useState<
    'RequestResponse' | 'Event' | 'DryRun'
  >('RequestResponse');
  const [invokeResult, setInvokeResult] = useState<LambdaInvokeResult | null>(null);

  // Config editor fields
  const [memorySize, setMemorySize] = useState(128);
  const [timeoutSec, setTimeoutSec] = useState(3);
  const [fnDesc, setFnDesc] = useState('');
  const [envJson, setEnvJson] = useState('{}');

  // Inline code editor
  const [codeText, setCodeText] = useState(NODE_STARTER);
  const [codeFilename, setCodeFilename] = useState('index.mjs');

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('student-hello-fn');
  const [newRoleArn, setNewRoleArn] = useState('');
  const [newRuntime, setNewRuntime] = useState<'nodejs20.x' | 'nodejs22.x' | 'python3.12'>(
    'nodejs20.x',
  );
  const [newCode, setNewCode] = useState(NODE_STARTER);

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

  const loadFunctions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listLambdaFunctions(session.sessionId);
      setFunctions(list);
      setSelectedFn((prev) => {
        if (prev) {
          return list.find((f) => f.functionName === prev.functionName) ?? list[0] ?? null;
        }
        return list[0] ?? null;
      });
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to load Lambda functions.');
      }
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, handleAuth]);

  const loadDetail = useCallback(
    async (fnName: string) => {
      try {
        const d = await getLambdaFunctionDetail(session.sessionId, fnName);
        setDetail(d);
        setMemorySize(d.memorySize);
        setTimeoutSec(d.timeout);
        setFnDesc(d.description || '');
        setEnvJson(JSON.stringify(d.envVariables ?? {}, null, 2));
        if (d.runtime.startsWith('python')) {
          setCodeFilename('lambda_function.py');
          setCodeText(PYTHON_STARTER);
        } else {
          setCodeFilename('index.mjs');
          setCodeText(NODE_STARTER);
        }
      } catch {
        setDetail(null);
      }
    },
    [session.sessionId],
  );

  useEffect(() => {
    loadFunctions();
  }, [loadFunctions, session.region]);

  useEffect(() => {
    if (selectedFn) {
      setConfirmDeleteFn(false);
      loadDetail(selectedFn.functionName);
    } else {
      setDetail(null);
    }
  }, [selectedFn, loadDetail]);

  async function handleInvoke() {
    if (!selectedFn) return;
    let parsedPayload: unknown;
    try {
      parsedPayload = payloadText.trim() ? JSON.parse(payloadText) : {};
    } catch {
      setError('Test event payload must be valid JSON.');
      return;
    }

    setInvoking(true);
    setError(null);
    setInvokeResult(null);
    try {
      const result = await invokeLambdaFunction(
        session.sessionId,
        selectedFn.functionName,
        parsedPayload,
        invocationType,
      );
      setInvokeResult(result);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Lambda invocation failed.');
      }
    } finally {
      setInvoking(false);
    }
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    if (!selectedFn) return;
    let envVariables: Record<string, string>;
    try {
      const parsed = JSON.parse(envJson) as Record<string, unknown>;
      envVariables = Object.fromEntries(
        Object.entries(parsed).map(([k, v]) => [k, String(v)]),
      );
    } catch {
      setError('Environment Variables must be a flat JSON object.');
      return;
    }

    setSavingConfig(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await updateLambdaConfiguration(session.sessionId, selectedFn.functionName, {
        memorySize,
        timeout: timeoutSec,
        description: fnDesc,
        envVariables,
      });
      setSuccessMsg(`Updated configuration for "${selectedFn.functionName}".`);
      await Promise.all([loadFunctions(), loadDetail(selectedFn.functionName)]);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to update configuration.');
      }
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleDeployCode(e: FormEvent) {
    e.preventDefault();
    if (!selectedFn) return;
    setDeployingCode(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await updateLambdaCode(
        session.sessionId,
        selectedFn.functionName,
        codeText,
        codeFilename.trim() || 'index.mjs',
      );
      setSuccessMsg(`Deployed new ZIP package to "${selectedFn.functionName}".`);
      await loadFunctions();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to deploy Lambda code.');
      }
    } finally {
      setDeployingCode(false);
    }
  }

  async function handleCreateFunction(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await createLambdaFunction(session.sessionId, {
        functionName: newName.trim(),
        roleArn: newRoleArn.trim(),
        runtime: newRuntime,
        code: newCode,
      });
      setSuccessMsg(`Created Lambda function "${newName}".`);
      setShowCreate(false);
      await loadFunctions();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to create Lambda function.');
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteFunction() {
    if (!selectedFn) return;
    setError(null);
    try {
      await deleteLambdaFunction(session.sessionId, selectedFn.functionName);
      setSuccessMsg(`Deleted Lambda function "${selectedFn.functionName}".`);
      setConfirmDeleteFn(false);
      setSelectedFn(null);
      await loadFunctions();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to delete function.');
      }
    }
  }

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

      <div className="master-detail">
        <section className="card">
          <div className="section-head">
            <div>
              <h3>Lambda Functions ({functions.length})</h3>
              <p className="muted">Region: {session.region}</p>
            </div>
            <div className="toolbar-right">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={loadFunctions}
                disabled={loading}
              >
                <RefreshCw size={14} className={loading ? 'spin' : ''} />
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowCreate(true)}
              >
                <Plus size={14} /> New
              </button>
            </div>
          </div>

          {loading ? (
            <div className="empty-box-sm">
              <Loader2 size={24} className="spin" />
              <p>Loading functions...</p>
            </div>
          ) : functions.length === 0 ? (
            <div className="empty-box-sm">
              <FunctionSquare size={28} />
              <p>No Lambda functions found in {session.region}.</p>
            </div>
          ) : (
            <ul className="resource-list">
              {functions.map((fn) => (
                <li key={fn.functionArn}>
                  <button
                    type="button"
                    className={`resource-item ${
                      selectedFn?.functionName === fn.functionName ? 'active' : ''
                    }`}
                    onClick={() => {
                      setSelectedFn(fn);
                      setInvokeResult(null);
                    }}
                  >
                    <div className="resource-item-title">{fn.functionName}</div>
                    <div className="resource-item-meta">
                      <span className="tag">{fn.runtime}</span>
                      <span>{fn.memorySize} MB</span>
                      <span>{fn.timeout}s</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          {!selectedFn ? (
            <div className="empty-box-sm">
              <FunctionSquare size={30} />
              <p>Select a Lambda function to invoke, configure, or deploy inline code.</p>
            </div>
          ) : (
            <div className="detail-stack">
              <div className="detail-header">
                <div>
                  <h3>{selectedFn.functionName}</h3>
                  <p className="muted mono">{selectedFn.functionArn}</p>
                </div>
                <div className="toolbar-right">
                  <span className="status-dot-pill">
                    <span className="dot" /> {detail?.state || selectedFn.state || 'Active'}
                  </span>
                  {confirmDeleteFn ? (
                    <div className="confirm-delete">
                      <button
                        type="button"
                        className="btn-chip danger"
                        onClick={handleDeleteFunction}
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        className="btn-chip"
                        onClick={() => setConfirmDeleteFn(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn-chip danger-ghost"
                      onClick={() => setConfirmDeleteFn(true)}
                      title="Delete Lambda function"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>

              <div className="spec-grid">
                <div className="spec-box">
                  <span className="muted-xs">Runtime</span>
                  <strong>{selectedFn.runtime}</strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">Handler</span>
                  <strong>{selectedFn.handler}</strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">
                    <Cpu size={12} /> Memory
                  </span>
                  <strong>{detail?.memorySize ?? selectedFn.memorySize} MB</strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">
                    <Clock size={12} /> Timeout
                  </span>
                  <strong>{detail?.timeout ?? selectedFn.timeout} sec</strong>
                </div>
              </div>

              {detail && detail.layers.length > 0 && (
                <div>
                  <span className="muted-xs">Attached Layers ({detail.layers.length}):</span>
                  <div className="tag-row">
                    {detail.layers.map((layer) => (
                      <code key={layer}>{layer.split(':layer:').pop() || layer}</code>
                    ))}
                  </div>
                </div>
              )}

              <div className="pill-toggle">
                <button
                  type="button"
                  className={`pill-toggle-btn ${activeTab === 'invoke' ? 'active' : ''}`}
                  onClick={() => setActiveTab('invoke')}
                >
                  <Play size={13} /> Test & Invoke
                </button>
                <button
                  type="button"
                  className={`pill-toggle-btn ${activeTab === 'config' ? 'active' : ''}`}
                  onClick={() => setActiveTab('config')}
                >
                  <Sliders size={13} /> Config & Env Vars
                </button>
                <button
                  type="button"
                  className={`pill-toggle-btn ${activeTab === 'code' ? 'active' : ''}`}
                  onClick={() => setActiveTab('code')}
                >
                  <Code2 size={13} /> Inline Code Deploy
                </button>
              </div>

              {activeTab === 'invoke' && (
                <>
                  <div className="invoker-box">
                    <div className="invoker-head">
                      <h4>Test Event Payload (JSON)</h4>
                      <div className="preset-row">
                        {Object.entries(EVENT_PRESETS).map(([label, json]) => (
                          <button
                            key={label}
                            type="button"
                            className="btn-chip"
                            onClick={() => setPayloadText(json)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <textarea
                      className="json-editor"
                      rows={6}
                      value={payloadText}
                      onChange={(e) => setPayloadText(e.target.value)}
                      spellCheck={false}
                    />

                    <div className="toolbar-right">
                      <CustomSelect
                        compact
                        value={invocationType}
                        onChange={(val) =>
                          setInvocationType(
                            val as 'RequestResponse' | 'Event' | 'DryRun',
                          )
                        }
                        options={[
                          { value: 'RequestResponse', label: 'Sync', badge: 'RequestResponse' },
                          { value: 'Event', label: 'Async', badge: 'Event' },
                          { value: 'DryRun', label: 'Validate', badge: 'DryRun' },
                        ]}
                      />

                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={handleInvoke}
                        disabled={invoking}
                      >
                        {invoking ? (
                          <>
                            <Loader2 size={16} className="spin" />
                            Invoking...
                          </>
                        ) : (
                          <>
                            <Play size={16} />
                            Invoke Function
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {invokeResult && (
                    <div className="invoke-output">
                      <div className="output-meta">
                        <span
                          className={`badge ${
                            invokeResult.functionError
                              ? 'badge-error'
                              : 'badge-accessible'
                          }`}
                        >
                          Status {invokeResult.statusCode}
                          {invokeResult.functionError
                            ? ` (${invokeResult.functionError})`
                            : ''}
                        </span>
                        <span className="duration-pill">{invokeResult.durationMs} ms</span>
                      </div>

                      <div className="code-panel">
                        <div className="code-panel-bar">Response Payload</div>
                        <pre>
                          {typeof invokeResult.payload === 'string'
                            ? invokeResult.payload
                            : JSON.stringify(invokeResult.payload, null, 2)}
                        </pre>
                      </div>

                      {invokeResult.logs && (
                        <div className="code-panel">
                          <div className="code-panel-bar">
                            <span>
                              <Terminal size={13} /> CloudWatch Execution Logs (Tail)
                            </span>
                          </div>
                          <pre>{invokeResult.logs}</pre>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {activeTab === 'config' && (
                <form onSubmit={handleSaveConfig} className="invoker-box">
                  <div className="two-col">
                    <div className="field">
                      <label htmlFor="fnMem">Memory (128 - 10240 MB)</label>
                      <input
                        id="fnMem"
                        type="number"
                        min={128}
                        max={10240}
                        step={64}
                        value={memorySize}
                        onChange={(e) => setMemorySize(Number(e.target.value))}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="fnTimeout">Timeout (1 - 900 sec)</label>
                      <input
                        id="fnTimeout"
                        type="number"
                        min={1}
                        max={900}
                        value={timeoutSec}
                        onChange={(e) => setTimeoutSec(Number(e.target.value))}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="fnDesc">Description</label>
                    <input
                      id="fnDesc"
                      type="text"
                      value={fnDesc}
                      onChange={(e) => setFnDesc(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="fnEnv">Environment Variables (JSON Object)</label>
                    <textarea
                      id="fnEnv"
                      className="json-editor"
                      rows={5}
                      value={envJson}
                      onChange={(e) => setEnvJson(e.target.value)}
                      spellCheck={false}
                    />
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={savingConfig}>
                    <Save size={14} />
                    {savingConfig ? 'Saving Config...' : 'Update Configuration'}
                  </button>
                </form>
              )}

              {activeTab === 'code' && (
                <form onSubmit={handleDeployCode} className="invoker-box">
                  <div className="field">
                    <label htmlFor="codeFile">Entry File Name (inside ZIP)</label>
                    <input
                      id="codeFile"
                      type="text"
                      value={codeFilename}
                      onChange={(e) => setCodeFilename(e.target.value)}
                      placeholder="index.mjs or lambda_function.py"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="codeBody">Source Code</label>
                    <textarea
                      id="codeBody"
                      className="json-editor"
                      rows={10}
                      value={codeText}
                      onChange={(e) => setCodeText(e.target.value)}
                      spellCheck={false}
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={deployingCode}
                  >
                    <Code2 size={14} />
                    {deployingCode ? 'Packaging & Deploying...' : 'Deploy Inline Code'}
                  </button>
                </form>
              )}
            </div>
          )}
        </section>
      </div>

      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Create AWS Lambda Function</h3>
                <p className="muted">Packages inline code cleanly into a ZIP deployment.</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setShowCreate(false)}>
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleCreateFunction} className="modal-form">
              <div className="two-col">
                <div className="field">
                  <label htmlFor="newFnName">Function Name</label>
                  <input
                    id="newFnName"
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="newFnRuntime">Runtime</label>
                  <CustomSelect
                    id="newFnRuntime"
                    value={newRuntime}
                    onChange={(val) => {
                      const rt = val as 'nodejs20.x' | 'nodejs22.x' | 'python3.12';
                      setNewRuntime(rt);
                      setNewCode(rt === 'python3.12' ? PYTHON_STARTER : NODE_STARTER);
                    }}
                    options={[
                      { value: 'nodejs20.x', label: 'Node.js 20.x', badge: 'ESM' },
                      { value: 'nodejs22.x', label: 'Node.js 22.x', badge: 'ESM' },
                      { value: 'python3.12', label: 'Python 3.12', badge: 'PY' },
                    ]}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="newFnRole">IAM Execution Role ARN</label>
                <input
                  id="newFnRole"
                  type="text"
                  placeholder="arn:aws:iam::123456789012:role/lambda-basic-execution"
                  value={newRoleArn}
                  onChange={(e) => setNewRoleArn(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="newFnCode">Starter Handler Code</label>
                <textarea
                  id="newFnCode"
                  className="json-editor"
                  rows={7}
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  spellCheck={false}
                />
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowCreate(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? 'Creating...' : 'Create Function'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
