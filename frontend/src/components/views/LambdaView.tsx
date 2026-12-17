import { useCallback, useEffect, useState } from 'react';
import {
  Clock,
  Cpu,
  FunctionSquare,
  Loader2,
  Play,
  RefreshCw,
  Terminal,
  XCircle,
} from 'lucide-react';
import { invokeLambdaFunction, listLambdaFunctions } from '../../api/client';
import type {
  AwsSessionInfo,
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

export function LambdaView({ session, onSessionExpired }: LambdaViewProps) {
  const [functions, setFunctions] = useState<LambdaFunctionSummary[]>([]);
  const [selectedFn, setSelectedFn] = useState<LambdaFunctionSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [invoking, setInvoking] = useState(false);
  const [payloadText, setPayloadText] = useState(EVENT_PRESETS['Hello World']);
  const [invokeResult, setInvokeResult] = useState<LambdaInvokeResult | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load Lambda functions.');
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, onSessionExpired]);

  useEffect(() => {
    loadFunctions();
  }, [loadFunctions, session.region]);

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
      );
      setInvokeResult(result);
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Lambda invocation failed.');
    } finally {
      setInvoking(false);
    }
  }

  return (
    <div className="view-stack">
      {error && (
        <div className="alert alert-error">
          <XCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      <div className="master-detail">
        {/* Left List */}
        <section className="card">
          <div className="section-head">
            <div>
              <h3>Lambda Functions ({functions.length})</h3>
              <p className="muted">Region: {session.region}</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={loadFunctions}
              disabled={loading}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              Refresh
            </button>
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

        {/* Right Detail & Test Invoker */}
        <section className="card">
          {!selectedFn ? (
            <div className="empty-box-sm">
              <FunctionSquare size={30} />
              <p>Select a Lambda function to inspect configuration and run live test events.</p>
            </div>
          ) : (
            <div className="detail-stack">
              <div className="detail-header">
                <div>
                  <h3>{selectedFn.functionName}</h3>
                  <p className="muted mono">{selectedFn.functionArn}</p>
                </div>
                <span className="status-dot-pill">
                  <span className="dot" /> {selectedFn.state || 'Active'}
                </span>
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
                  <strong>{selectedFn.memorySize} MB</strong>
                </div>
                <div className="spec-box">
                  <span className="muted-xs">
                    <Clock size={12} /> Timeout
                  </span>
                  <strong>{selectedFn.timeout} sec</strong>
                </div>
              </div>

              {selectedFn.envKeys.length > 0 && (
                <div>
                  <span className="muted-xs">Environment Variable Keys (values hidden):</span>
                  <div className="tag-row">
                    {selectedFn.envKeys.map((k) => (
                      <code key={k}>{k}</code>
                    ))}
                  </div>
                </div>
              )}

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
                  rows={7}
                  value={payloadText}
                  onChange={(e) => setPayloadText(e.target.value)}
                  spellCheck={false}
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
                      Invoking Function...
                    </>
                  ) : (
                    <>
                      <Play size={16} />
                      Invoke Function
                    </>
                  )}
                </button>
              </div>

              {invokeResult && (
                <div className="invoke-output">
                  <div className="output-meta">
                    <span
                      className={`badge ${
                        invokeResult.functionError ? 'badge-error' : 'badge-accessible'
                      }`}
                    >
                      Status {invokeResult.statusCode}
                      {invokeResult.functionError ? ` (${invokeResult.functionError})` : ''}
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
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
