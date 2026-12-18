import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BellPlus,
  Eraser,
  Inbox,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { CustomSelect } from '../CustomSelect';
import {
  createSnsTopic,
  createSqsQueue,
  deleteSnsTopic,
  deleteSqsMessage,
  deleteSqsQueue,
  listSnsSubscriptions,
  listSnsTopics,
  listSqsQueues,
  publishSnsMessage,
  purgeSqsQueue,
  receiveSqsMessages,
  sendSqsMessage,
  subscribeSnsTopic,
} from '../../api/client';
import type {
  AwsSessionInfo,
  SnsSubscriptionSummary,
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
  const [subscriptions, setSubscriptions] = useState<SnsSubscriptionSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const [newQueueName, setNewQueueName] = useState('');
  const [newQueueFifo, setNewQueueFifo] = useState(false);
  const [newTopicName, setNewTopicName] = useState('');
  const [subProtocol, setSubProtocol] = useState<'email' | 'sqs' | 'https' | 'lambda'>('email');
  const [subEndpoint, setSubEndpoint] = useState('');

  const [sqsBody, setSqsBody] = useState('{"event":"student_order_created","orderId":42}');
  const [receivedMessages, setReceivedMessages] = useState<SqsMessageItem[]>([]);
  const [snsSubject, setSnsSubject] = useState('AWS Platform Alert');
  const [snsMessage, setSnsMessage] = useState('Hello from AWS Platform!');
  const [busy, setBusy] = useState(false);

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
      setSelectedQueue((p) => (p ? qList.find((x) => x.queueUrl === p.queueUrl) ?? qList[0] ?? null : qList[0] ?? null));
      setSelectedTopic((p) => (p ? tList.find((x) => x.topicArn === p.topicArn) ?? tList[0] ?? null : tList[0] ?? null));
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to load SQS/SNS resources.');
      }
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, handleAuth]);

  const loadSubscriptions = useCallback(
    async (topicArn: string) => {
      try {
        const subs = await listSnsSubscriptions(session.sessionId, topicArn);
        setSubscriptions(subs);
      } catch {
        setSubscriptions([]);
      }
    },
    [session.sessionId],
  );

  useEffect(() => {
    loadMessaging();
  }, [loadMessaging, session.region]);

  useEffect(() => {
    if (selectedTopic) {
      loadSubscriptions(selectedTopic.topicArn);
    } else {
      setSubscriptions([]);
    }
  }, [selectedTopic, loadSubscriptions]);

  async function handleCreateQueue(e: FormEvent) {
    e.preventDefault();
    if (!newQueueName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await createSqsQueue(
        session.sessionId,
        newQueueName.trim(),
        newQueueFifo,
      );
      setSuccessMsg(`Created SQS queue "${res.queueName}".`);
      setNewQueueName('');
      await loadMessaging();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to create queue.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteQueue() {
    if (!selectedQueue) return;
    setBusy(true);
    setError(null);
    try {
      await deleteSqsQueue(session.sessionId, selectedQueue.queueUrl);
      setSuccessMsg(`Deleted SQS queue "${selectedQueue.queueName}".`);
      setSelectedQueue(null);
      await loadMessaging();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to delete queue.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handlePurgeQueue() {
    if (!selectedQueue) return;
    setBusy(true);
    setError(null);
    try {
      await purgeSqsQueue(session.sessionId, selectedQueue.queueUrl);
      setSuccessMsg(`Purged all messages from "${selectedQueue.queueName}".`);
      setReceivedMessages([]);
      await loadMessaging();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to purge queue.');
      }
    } finally {
      setBusy(false);
    }
  }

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

  async function handleDeleteMessage(msg: SqsMessageItem) {
    if (!selectedQueue || !msg.receiptHandle) return;
    setBusy(true);
    try {
      await deleteSqsMessage(
        session.sessionId,
        selectedQueue.queueUrl,
        msg.receiptHandle,
      );
      setReceivedMessages((prev) => prev.filter((m) => m.messageId !== msg.messageId));
      setSuccessMsg(`Deleted message ${msg.messageId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete message.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTopic(e: FormEvent) {
    e.preventDefault();
    if (!newTopicName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const topic = await createSnsTopic(session.sessionId, newTopicName.trim());
      setSuccessMsg(`Created SNS topic "${topic.topicName}".`);
      setNewTopicName('');
      await loadMessaging();
      setSelectedTopic(topic);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to create topic.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTopic() {
    if (!selectedTopic) return;
    setBusy(true);
    setError(null);
    try {
      await deleteSnsTopic(session.sessionId, selectedTopic.topicArn);
      setSuccessMsg(`Deleted SNS topic "${selectedTopic.topicName}".`);
      setSelectedTopic(null);
      await loadMessaging();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to delete topic.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSubscribe(e: FormEvent) {
    e.preventDefault();
    if (!selectedTopic || !subEndpoint.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await subscribeSnsTopic(
        session.sessionId,
        selectedTopic.topicArn,
        subProtocol,
        subEndpoint.trim(),
      );
      setSuccessMsg(`Subscription created (${res.subscriptionArn}).`);
      setSubEndpoint('');
      await loadSubscriptions(selectedTopic.topicArn);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to subscribe endpoint.');
      }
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
            <form onSubmit={handleCreateQueue} className="form-grid" style={{ marginTop: 10 }}>
              <input
                type="text"
                placeholder="new-queue-name"
                value={newQueueName}
                onChange={(e) => setNewQueueName(e.target.value)}
              />
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={newQueueFifo}
                  onChange={(e) => setNewQueueFifo(e.target.checked)}
                />
                <span>FIFO Queue (.fifo)</span>
              </label>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={busy || !newQueueName.trim()}
              >
                <Plus size={14} /> Create Queue
              </button>
            </form>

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
                <p>Select an SQS queue to send, poll, purge, or delete messages.</p>
              </div>
            ) : (
              <div className="detail-stack">
                <div className="detail-header">
                  <div>
                    <h3>{selectedQueue.queueName}</h3>
                    <p className="muted mono">{selectedQueue.queueUrl}</p>
                  </div>
                  <div className="toolbar-right">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={handlePurgeQueue}
                    >
                      <Eraser size={14} /> Purge
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      disabled={busy}
                      onClick={handleDeleteQueue}
                    >
                      <Trash2 size={14} /> Delete Queue
                    </button>
                  </div>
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
                      <Inbox size={14} /> Poll Messages
                    </button>
                  </div>
                </form>

                {receivedMessages.length > 0 && (
                  <div className="dynamo-items-list">
                    <h4>Received Messages ({receivedMessages.length})</h4>
                    {receivedMessages.map((msg) => (
                      <div key={msg.messageId} className="dynamo-item-row">
                        <pre>{JSON.stringify({ messageId: msg.messageId, body: msg.body }, null, 2)}</pre>
                        {msg.receiptHandle && (
                          <button
                            type="button"
                            className="btn-chip danger-ghost"
                            disabled={busy}
                            onClick={() => handleDeleteMessage(msg)}
                            title="Acknowledge & Delete Message"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))}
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
            <form onSubmit={handleCreateTopic} className="inline-create-form">
              <input
                type="text"
                placeholder="new-topic-name"
                value={newTopicName}
                onChange={(e) => setNewTopicName(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={busy || !newTopicName.trim()}
              >
                <Plus size={14} /> Create
              </button>
            </form>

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
                <p>Select an SNS topic to publish notifications or manage subscribers.</p>
              </div>
            ) : (
              <div className="detail-stack">
                <div className="detail-header">
                  <div>
                    <h3>{selectedTopic.topicName}</h3>
                    <p className="muted mono">{selectedTopic.topicArn}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    disabled={busy}
                    onClick={handleDeleteTopic}
                  >
                    <Trash2 size={14} /> Delete Topic
                  </button>
                </div>

                <form onSubmit={handlePublishSns} className="invoker-box">
                  <h4>Publish Notification</h4>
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
                      rows={4}
                      value={snsMessage}
                      onChange={(e) => setSnsMessage(e.target.value)}
                      required
                    />
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                    <Send size={14} /> Publish to Topic
                  </button>
                </form>

                <form onSubmit={handleSubscribe} className="invoker-box">
                  <h4>Subscribe Endpoint ({subscriptions.length} active)</h4>
                  <div className="inline-create-form" style={{ marginTop: 0 }}>
                    <CustomSelect
                      compact
                      value={subProtocol}
                      onChange={(val) =>
                        setSubProtocol(val as 'email' | 'sqs' | 'https' | 'lambda')
                      }
                      options={[
                        { value: 'email', label: 'email', badge: 'SMTP' },
                        { value: 'sqs', label: 'sqs', badge: 'Queue' },
                        { value: 'https', label: 'https', badge: 'Webhook' },
                        { value: 'lambda', label: 'lambda', badge: 'Fn' },
                      ]}
                    />
                    <input
                      type="text"
                      placeholder="user@example.com or ARN"
                      value={subEndpoint}
                      onChange={(e) => setSubEndpoint(e.target.value)}
                      required
                    />
                    <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
                      <BellPlus size={14} /> Subscribe
                    </button>
                  </div>

                  {subscriptions.length > 0 && (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Protocol</th>
                            <th>Endpoint</th>
                            <th>Subscription ARN</th>
                          </tr>
                        </thead>
                        <tbody>
                          {subscriptions.map((sub, i) => (
                            <tr key={`${sub.subscriptionArn}-${i}`}>
                              <td>
                                <span className="tag">{sub.protocol}</span>
                              </td>
                              <td className="mono">{sub.endpoint}</td>
                              <td className="mono">{sub.subscriptionArn}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </form>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
