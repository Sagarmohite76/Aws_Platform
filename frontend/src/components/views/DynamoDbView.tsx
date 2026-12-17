import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Loader2,
  Plus,
  RefreshCw,
  Table2,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  createDynamoTable,
  deleteDynamoItem,
  listDynamoTables,
  putDynamoItem,
  scanDynamoTable,
} from '../../api/client';
import type { AwsSessionInfo, DynamoTableSummary } from '../../types/aws';

interface DynamoDbViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

export function DynamoDbView({ session, onSessionExpired }: DynamoDbViewProps) {
  const [tables, setTables] = useState<DynamoTableSummary[]>([]);
  const [selected, setSelected] = useState<DynamoTableSummary | null>(null);
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [itemJson, setItemJson] = useState('{\n  "id": "student-1",\n  "name": "Alice"\n}');
  const [savingItem, setSavingItem] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [newTableName, setNewTableName] = useState('student-lab-items');
  const [pkName, setPkName] = useState('id');
  const [pkType, setPkType] = useState<'S' | 'N'>('S');
  const [creatingTable, setCreatingTable] = useState(false);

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

  const loadTables = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listDynamoTables(session.sessionId);
      setTables(list);
      setSelected((prev) => {
        if (prev) return list.find((t) => t.tableName === prev.tableName) ?? list[0] ?? null;
        return list[0] ?? null;
      });
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to list DynamoDB tables.');
      }
    } finally {
      setLoading(false);
    }
  }, [session.sessionId, handleAuth]);

  const loadItems = useCallback(
    async (table: DynamoTableSummary) => {
      setScanning(true);
      setError(null);
      try {
        const rows = await scanDynamoTable(session.sessionId, table.tableName);
        setItems(rows);
      } catch (err) {
        if (!handleAuth(err)) {
          setError(err instanceof Error ? err.message : 'Failed to scan DynamoDB table.');
        }
      } finally {
        setScanning(false);
      }
    },
    [session.sessionId, handleAuth],
  );

  useEffect(() => {
    loadTables();
  }, [loadTables, session.region]);

  useEffect(() => {
    if (selected) {
      loadItems(selected);
      const hashKey = selected.keySchema.find((k) => k.keyType === 'HASH')?.attributeName ?? 'id';
      const rangeKey = selected.keySchema.find((k) => k.keyType === 'RANGE')?.attributeName;
      const sample: Record<string, string> = { [hashKey]: 'item-101' };
      if (rangeKey) sample[rangeKey] = 'sort-01';
      sample.note = 'Created from AWS Student Studio';
      setItemJson(JSON.stringify(sample, null, 2));
    } else {
      setItems([]);
    }
  }, [selected, loadItems]);

  async function handlePutItem(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(itemJson) as Record<string, unknown>;
    } catch {
      setError('Item must be valid JSON.');
      return;
    }

    setSavingItem(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await putDynamoItem(session.sessionId, selected.tableName, parsed);
      setSuccessMsg(`Saved item to "${selected.tableName}".`);
      await loadItems(selected);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to put item.');
      }
    } finally {
      setSavingItem(false);
    }
  }

  async function handleDeleteItem(item: Record<string, unknown>) {
    if (!selected) return;
    const keyObj: Record<string, unknown> = {};
    for (const k of selected.keySchema) {
      keyObj[k.attributeName] = item[k.attributeName];
    }

    setError(null);
    try {
      await deleteDynamoItem(session.sessionId, selected.tableName, keyObj);
      setSuccessMsg('Deleted item from DynamoDB.');
      await loadItems(selected);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to delete item.');
      }
    }
  }

  async function handleCreateTable(e: FormEvent) {
    e.preventDefault();
    setCreatingTable(true);
    setError(null);
    try {
      await createDynamoTable(session.sessionId, {
        tableName: newTableName.trim(),
        partitionKey: pkName.trim(),
        partitionKeyType: pkType,
      });
      setSuccessMsg(`Created On-Demand DynamoDB table "${newTableName}".`);
      setShowCreate(false);
      await loadTables();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to create table.');
      }
    } finally {
      setCreatingTable(false);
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
              <h3>DynamoDB Tables ({tables.length})</h3>
              <p className="muted">Region: {session.region}</p>
            </div>
            <div className="toolbar-right">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={loadTables}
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
              <p>Loading tables...</p>
            </div>
          ) : tables.length === 0 ? (
            <div className="empty-box-sm">
              <Table2 size={28} />
              <p>No DynamoDB tables in {session.region}.</p>
            </div>
          ) : (
            <ul className="resource-list">
              {tables.map((t) => (
                <li key={t.tableName}>
                  <button
                    type="button"
                    className={`resource-item ${
                      selected?.tableName === t.tableName ? 'active' : ''
                    }`}
                    onClick={() => setSelected(t)}
                  >
                    <div className="resource-item-title">{t.tableName}</div>
                    <div className="resource-item-meta">
                      <span className="tag">{t.billingMode}</span>
                      <span>~{t.itemCount} items</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          {!selected ? (
            <div className="empty-box-sm">
              <Table2 size={30} />
              <p>Select or create a DynamoDB table to browse and insert JSON items.</p>
            </div>
          ) : (
            <div className="detail-stack">
              <div className="detail-header">
                <div>
                  <h3>{selected.tableName}</h3>
                  <p className="muted">
                    Keys:{' '}
                    {selected.keySchema
                      .map((k) => `${k.attributeName} (${k.keyType})`)
                      .join(', ')}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => loadItems(selected)}
                  disabled={scanning}
                >
                  <RefreshCw size={14} className={scanning ? 'spin' : ''} />
                  Scan Items
                </button>
              </div>

              <form onSubmit={handlePutItem} className="invoker-box">
                <h4>Put Item (JSON)</h4>
                <textarea
                  className="json-editor"
                  rows={5}
                  value={itemJson}
                  onChange={(e) => setItemJson(e.target.value)}
                  spellCheck={false}
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={savingItem}>
                  <Plus size={14} />
                  {savingItem ? 'Saving...' : 'Put Item'}
                </button>
              </form>

              <div>
                <h4>Scanned Items ({items.length})</h4>
                {scanning ? (
                  <div className="empty-box-sm">
                    <Loader2 size={22} className="spin" />
                  </div>
                ) : items.length === 0 ? (
                  <p className="muted">No items found in table.</p>
                ) : (
                  <div className="dynamo-items-list">
                    {items.map((item, idx) => (
                      <div key={idx} className="dynamo-item-row">
                        <pre>{JSON.stringify(item, null, 2)}</pre>
                        <button
                          type="button"
                          className="btn-chip danger-ghost"
                          onClick={() => handleDeleteItem(item)}
                          title="Delete item"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Create On-Demand DynamoDB Table</h3>
                <p className="muted">Uses PAY_PER_REQUEST billing (ideal for student labs).</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setShowCreate(false)}>
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleCreateTable} className="modal-form">
              <div className="field">
                <label htmlFor="dynTable">Table Name</label>
                <input
                  id="dynTable"
                  type="text"
                  value={newTableName}
                  onChange={(e) => setNewTableName(e.target.value)}
                  required
                />
              </div>
              <div className="two-col">
                <div className="field">
                  <label htmlFor="dynPk">Partition Key</label>
                  <input
                    id="dynPk"
                    type="text"
                    value={pkName}
                    onChange={(e) => setPkName(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="dynPkType">Key Type</label>
                  <select
                    id="dynPkType"
                    value={pkType}
                    onChange={(e) => setPkType(e.target.value as 'S' | 'N')}
                  >
                    <option value="S">String (S)</option>
                    <option value="N">Number (N)</option>
                  </select>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowCreate(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creatingTable}>
                  {creatingTable ? 'Creating...' : 'Create Table'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
