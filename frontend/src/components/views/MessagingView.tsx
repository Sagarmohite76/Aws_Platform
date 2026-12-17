import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Inbox,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import {
  listSnsTopics,
  listSqsQueues,
  publishSnsMessage,
  receiveSqsMessages,
  sendSqsMessage,
} from '../../api/client';
import type {
  AwsSessionInfo,
  SnsTopicSummary,
  SqsMessageItem,
  SqsQueueSummary,
} from '../../types/aws';

interface MessagingViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

export function MessagingView({ session, onSessionExpired }: MessagingViewProps) {
  const [tab, setTab] = useState<'sqs' | 'sns'>('sqs');
  const [queues, setQueues] = useState<SqsQueueSummary[]>([]);
  const [topics, setTopics] = useState<SnsTopicSummary[]>([]);
  const [selectedQueue, setSelectedQueue] = useState<SqsQueueSummary | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<SnsTopicSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [sqsBody, setSqsBody] = useState('{"event":"student_order_created","orderId":42}');
  const [receivedMessages, setReceivedMessages] = useState<SqsMessageItem[]>([]);
  const [snsSubject, setSnsSubject] = useState('AWS Student Lab Alert');
  const [snsMessage, setSnsMessage] = useState('Hello from AWS Student Cloud Studio!');
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadMessaging = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [qList, tList] = await Promise.all([
        listSqsQueues(session.sessionId).catch(() => []),
        listSnsTopics(session.sessionId).catch(() => []),
      ]);
      setQueues(qList);
      setTopics(tList);
      setSelectedQueue((p) => p ?? qList[0] ?? null);
      setSelectedTopic((p) => p ?? tList[0] ?? null);
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load SQS/SNS resources.');
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, onSessionExpired]);

  useEffect(() => {
    loadMessaging();
  }, [loadMessaging, session.region]);

  async function handleSendSqs(e: FormEvent) {
    e.preventDefault();
    if (!selectedQueue) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await sendSqsMessage(
        session.sessionId,
        selectedQueue.queueUrl,
        sqsBody,
      );
      setSuccessMsg(`Sent SQS message (MessageId: ${res.messageId}).`);
      await loadMessaging();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send SQS message.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePeekSqs() {
    if (!selectedQueue) return;
    setBusy(true);
    setError(null);
    try {
      const msgs = await receiveSqsMessages(session.sessionId, selectedQueue.queueUrl);
      setReceivedMessages(msgs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to receive SQS messages.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishSns(e: FormEvent) {
    e.preventDefault();
    if (!selectedTopic) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await publishSnsMessage(
        session.sessionId,
        selectedTopic.topicArn,
        snsSubject,
        snsMessage,
      );
      setSuccessMsg(`Published SNS notification (MessageId: ${res.messageId}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish to SNS topic.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="view-stack">
      <section className="card toolbar-card">
        <div className="tab-pills">
          <button
            type="button"
            className={`tab-pill ${tab === 'sqs' ? 'active' : ''}`}
            onClick={() => setTab('sqs')}
          >
            Amazon SQS ({queues.length})
          </button>
          <button
            type="button"
            className={`tab-pill ${tab === 'sns' ? 'active' : ''}`}
            onClick={() => setTab('sns')}
          >
            Amazon SNS ({topics.length})
          </button>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={loadMessaging}
          disabled={loading}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          Refresh
        </button>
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
          <p>Loading messaging resources...</p>
        </div>
      ) : tab === 'sqs' ? (
        <div className="master-detail">
          <section className="card">
            <h3>SQS Queues</h3>
            {queues.length === 0 ? (
              <div className="empty-box-sm">
                <MessageSquare size={26} />
                <p>No SQS queues found in {session.region}.</p>
              </div>
            ) : (
              <ul className="resource-list">
                {queues.map((q) => (
                  <li key={q.queueUrl}>
                    <button
                      type="button"
                      className={`resource-item ${
                        selectedQueue?.queueUrl === q.queueUrl ? 'active' : ''
                      }`}
                      onClick={() => {
                        setSelectedQueue(q);
                        setReceivedMessages([]);
                      }}
                    >
                      <div className="resource-item-title">{q.queueName}</div>
                      <div className="resource-item-meta">
                        <span className="tag">{q.approximateMessages} available</span>
                        <span>{q.approximateMessagesNotVisible} in flight</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            {!selectedQueue ? (
              <div className="empty-box-sm">
                <p>Select an SQS queue to send or receive messages.</p>
              </div>
            ) : (
              <div className="detail-stack">
                <div>
                  <h3>{selectedQueue.queueName}</h3>
                  <p className="muted mono">{selectedQueue.queueUrl}</p>
                </div>

                <form onSubmit={handleSendSqs} className="invoker-box">
                  <h4>Send Test Message</h4>
                  <textarea
                    className="json-editor"
                    rows={4}
                    value={sqsBody}
                    onChange={(e) => setSqsBody(e.target.value)}
                  />
                  <div className="form-actions">
                    <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                      <Send size={14} /> Send Message
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={handlePeekSqs}
                    >
                      <Inbox size={14} /> Poll / Peek Messages
                    </button>
                  </div>
                </form>

                {receivedMessages.length > 0 && (
                  <div className="code-panel">
                    <div className="code-panel-bar">
                      Received Messages ({receivedMessages.length})
                    </div>
                    <pre>{JSON.stringify(receivedMessages, null, 2)}</pre>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="master-detail">
          <section className="card">
            <h3>SNS Topics</h3>
            {topics.length === 0 ? (
              <div className="empty-box-sm">
                <MessageSquare size={26} />
                <p>No SNS topics found in {session.region}.</p>
              </div>
            ) : (
              <ul className="resource-list">
                {topics.map((t) => (
                  <li key={t.topicArn}>
                    <button
                      type="button"
                      className={`resource-item ${
                        selectedTopic?.topicArn === t.topicArn ? 'active' : ''
                      }`}
                      onClick={() => setSelectedTopic(t)}
                    >
                      <div className="resource-item-title">{t.topicName}</div>
                      <div className="resource-item-meta truncate">{t.topicArn}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            {!selectedTopic ? (
              <div className="empty-box-sm">
                <p>Select an SNS topic to publish a notification.</p>
              </div>
            ) : (
              <form onSubmit={handlePublishSns} className="detail-stack">
                <div>
                  <h3>{selectedTopic.topicName}</h3>
                  <p className="muted mono">{selectedTopic.topicArn}</p>
                </div>
                <div className="field">
                  <label htmlFor="snsSub">Subject (Optional)</label>
                  <input
                    id="snsSub"
                    type="text"
                    value={snsSubject}
                    onChange={(e) => setSnsSubject(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="snsMsg">Message Body</label>
                  <textarea
                    id="snsMsg"
                    className="json-editor"
                    rows={5}
                    value={snsMessage}
                    onChange={(e) => setSnsMessage(e.target.value)}
                    required
                  />
                </div>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  <Send size={15} /> Publish to Topic
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
