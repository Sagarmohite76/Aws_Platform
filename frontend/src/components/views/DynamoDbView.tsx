import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { CustomSelect } from '../CustomSelect';
import {
  createDynamoTable,
  deleteDynamoItem,
  deleteDynamoTable,
  listDynamoTables,
  putDynamoItem,
  queryDynamoTable,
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
  const [confirmDeleteTable, setConfirmDeleteTable] = useState(false);

  // Query state
  const [queryPkVal, setQueryPkVal] = useState('');
  const [querySkVal, setQuerySkVal] = useState('');
  const [querying, setQuerying] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [newTableName, setNewTableName] = useState('student-lab-items');
  const [pkName, setPkName] = useState('id');
  const [pkType, setPkType] = useState<'S' | 'N'>('S');
  const [skName, setSkName] = useState('');
  const [skType, setSkType] = useState<'S' | 'N'>('S');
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
      setConfirmDeleteTable(false);
      setQueryPkVal('');
      setQuerySkVal('');
      loadItems(selected);
      const hashKey = selected.keySchema.find((k) => k.keyType === 'HASH')?.attributeName ?? 'id';
      const rangeKey = selected.keySchema.find((k) => k.keyType === 'RANGE')?.attributeName;
      const sample: Record<string, string> = { [hashKey]: 'item-101' };
      if (rangeKey) sample[rangeKey] = 'sort-01';
      sample.note = 'Created from AWS Platform';
      setItemJson(JSON.stringify(sample, null, 2));
    } else {
      setItems([]);
    }
  }, [selected, loadItems]);

  async function handleQuery(e: FormEvent) {
    e.preventDefault();
    if (!selected || !queryPkVal.trim()) return;
    const pkSchema = selected.keySchema.find((k) => k.keyType === 'HASH');
    if (!pkSchema) return;

    const pkAttrType = selected.attributeDefinitions.find(
      (a) => a.attributeName === pkSchema.attributeName,
    )?.attributeType;
    const pkVal: string | number =
      pkAttrType === 'N' ? Number(queryPkVal.trim()) : queryPkVal.trim();

    const skSchema = selected.keySchema.find((k) => k.keyType === 'RANGE');
    const skAttrType = skSchema
      ? selected.attributeDefinitions.find((a) => a.attributeName === skSchema.attributeName)
          ?.attributeType
      : undefined;
    const skVal =
      skSchema && querySkVal.trim()
        ? skAttrType === 'N'
          ? Number(querySkVal.trim())
          : querySkVal.trim()
        : undefined;

    setQuerying(true);
    setError(null);
    try {
      const rows = await queryDynamoTable(session.sessionId, selected.tableName, {
        partitionKeyName: pkSchema.attributeName,
        partitionKeyValue: pkVal,
        sortKeyName: skSchema?.attributeName,
        sortKeyValue: skVal,
      });
      setItems(rows);
      setSuccessMsg(`Query returned ${rows.length} matching item(s).`);
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'DynamoDB Query failed.');
      }
    } finally {
      setQuerying(false);
    }
  }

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
        sortKey: skName.trim() || undefined,
        sortKeyType: skName.trim() ? skType : undefined,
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

  async function handleDeleteTable() {
    if (!selected) return;
    setError(null);
    try {
      await deleteDynamoTable(session.sessionId, selected.tableName);
      setSuccessMsg(`Deleting DynamoDB table "${selected.tableName}".`);
      setConfirmDeleteTable(false);
      setSelected(null);
      await loadTables();
    } catch (err) {
      if (!handleAuth(err)) {
        setError(err instanceof Error ? err.message : 'Failed to delete table.');
      }
    }
  }

  const pkSchema = selected?.keySchema.find((k) => k.keyType === 'HASH');
  const skSchema = selected?.keySchema.find((k) => k.keyType === 'RANGE');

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
                      {t.gsiCount > 0 && <span>{t.gsiCount} GSIs</span>}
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
              <p>Select or create a DynamoDB table to query, scan, and manage items.</p>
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
                      .join(', ')}{' '}
                    • GSIs: {selected.gsiCount} • Streams:{' '}
                    {selected.streamEnabled ? 'Enabled' : 'Off'}
                  </p>
                </div>
                <div className="toolbar-right">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => loadItems(selected)}
                    disabled={scanning}
                  >
                    <RefreshCw size={14} className={scanning ? 'spin' : ''} />
                    Scan All
                  </button>
                  {confirmDeleteTable ? (
                    <div className="confirm-delete">
                      <button
                        type="button"
                        className="btn-chip danger"
                        onClick={handleDeleteTable}
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        className="btn-chip"
                        onClick={() => setConfirmDeleteTable(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn-chip danger-ghost"
                      onClick={() => setConfirmDeleteTable(true)}
                      title="Delete table"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>

              {pkSchema && (
                <form onSubmit={handleQuery} className="invoker-box">
                  <h4>Query by Key</h4>
                  <div className="inline-create-form" style={{ marginTop: 0 }}>
                    <input
                      type="text"
                      placeholder={`${pkSchema.attributeName} (Partition Key)`}
                      value={queryPkVal}
                      onChange={(e) => setQueryPkVal(e.target.value)}
                      required
                    />
                    {skSchema && (
                      <input
                        type="text"
                        placeholder={`${skSchema.attributeName} (Optional Sort Key)`}
                        value={querySkVal}
                        onChange={(e) => setQuerySkVal(e.target.value)}
                      />
                    )}
                    <button
                      type="submit"
                      className="btn btn-secondary btn-sm"
                      disabled={querying || !queryPkVal.trim()}
                    >
                      <Search size={14} />
                      {querying ? 'Querying...' : 'Query'}
                    </button>
                  </div>
                </form>
              )}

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
                <h4>Returned Items ({items.length})</h4>
                {scanning || querying ? (
                  <div className="empty-box-sm">
                    <Loader2 size={22} className="spin" />
                  </div>
                ) : items.length === 0 ? (
                  <p className="muted">No items found matching current view.</p>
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
                <p className="muted">Uses PAY_PER_REQUEST billing (no idle cost).</p>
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
                  <label htmlFor="dynPkType">Partition Type</label>
                  <CustomSelect
                    id="dynPkType"
                    value={pkType}
                    onChange={(val) => setPkType(val as 'S' | 'N')}
                    options={[
                      { value: 'S', label: 'String', badge: 'S' },
                      { value: 'N', label: 'Number', badge: 'N' },
                    ]}
                  />
                </div>
              </div>
              <div className="two-col">
                <div className="field">
                  <label htmlFor="dynSk">Sort Key (Optional)</label>
                  <input
                    id="dynSk"
                    type="text"
                    placeholder="e.g. createdAt"
                    value={skName}
                    onChange={(e) => setSkName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="dynSkType">Sort Key Type</label>
                  <CustomSelect
                    id="dynSkType"
                    value={skType}
                    onChange={(val) => setSkType(val as 'S' | 'N')}
                    options={[
                      { value: 'S', label: 'String', badge: 'S' },
                      { value: 'N', label: 'Number', badge: 'N' },
                    ]}
                  />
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
