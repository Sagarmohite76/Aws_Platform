import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  FileText,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  Lock,
  MinusCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import { CustomSelect } from '../CustomSelect';
import {
  createS3Bucket,
  deleteS3Bucket,
  deleteS3Image,
  getS3BucketSettings,
  listS3Buckets,
  listS3Images,
  setS3BucketVersioning,
  testS3BucketAccess,
  uploadS3Images,
} from '../../api/client';
import type {
  AwsSessionInfo,
  S3BucketSettings,
  S3BucketSummary,
  S3BucketTestResult,
  StoredImageItem,
} from '../../types/aws';

interface S3StudioViewProps {
  session: AwsSessionInfo;
  onSessionExpired: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function S3StudioView({ session, onSessionExpired }: S3StudioViewProps) {
  const [buckets, setBuckets] = useState<S3BucketSummary[]>([]);
  const [loadingBuckets, setLoadingBuckets] = useState(true);
  const [selectedBucket, setSelectedBucket] = useState(session.defaultBucket ?? '');
  const [prefix, setPrefix] = useState('website-images/');
  const [newBucketName, setNewBucketName] = useState('');
  const [creatingBucket, setCreatingBucket] = useState(false);

  const [testingBucket, setTestingBucket] = useState(false);
  const [bucketTest, setBucketTest] = useState<S3BucketTestResult | null>(null);
  const [verifiedBucket, setVerifiedBucket] = useState<string | null>(null);
  const [bucketSettings, setBucketSettings] = useState<S3BucketSettings | null>(null);
  const [togglingVersioning, setTogglingVersioning] = useState(false);
  const [confirmDeleteBucket, setConfirmDeleteBucket] = useState(false);
  const [deletingBucket, setDeletingBucket] = useState(false);

  const [browseMode, setBrowseMode] = useState<'images' | 'all'>('images');
  const [images, setImages] = useState<StoredImageItem[]>([]);
  const [loadingImages, setLoadingImages] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewImage, setPreviewImage] = useState<StoredImageItem | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAuthErr = useCallback(
    (err: unknown) => {
      if ((err as { status?: number })?.status === 401) {
        onSessionExpired();
        return true;
      }
      return false;
    },
    [onSessionExpired],
  );

  const loadBuckets = useCallback(async () => {
    setLoadingBuckets(true);
    try {
      const list = await listS3Buckets(session.sessionId);
      setBuckets(list);
      setSelectedBucket((current) => current || list[0]?.name || '');
    } catch (err) {
      if (!handleAuthErr(err)) {
        setError(err instanceof Error ? err.message : 'Unable to list S3 buckets.');
      }
    } finally {
      setLoadingBuckets(false);
    }
  }, [session.sessionId, handleAuthErr]);

  useEffect(() => {
    loadBuckets();
  }, [loadBuckets]);

  const loadBucketSettings = useCallback(
    async (bucketToLoad: string) => {
      try {
        const s = await getS3BucketSettings(session.sessionId, bucketToLoad);
        setBucketSettings(s);
      } catch {
        setBucketSettings(null);
      }
    },
    [session.sessionId],
  );

  const loadImages = useCallback(
    async (bucketToLoad: string, modeOverride?: 'images' | 'all') => {
      const activeMode = modeOverride ?? browseMode;
      setLoadingImages(true);
      setError(null);
      try {
        const items = await listS3Images(
          session.sessionId,
          bucketToLoad,
          prefix,
          activeMode,
        );
        setImages(items);
      } catch (err) {
        if (!handleAuthErr(err)) {
          setError(err instanceof Error ? err.message : 'Failed to list S3 objects.');
        }
      } finally {
        setLoadingImages(false);
      }
    },
    [session.sessionId, prefix, browseMode, handleAuthErr],
  );

  async function handleTestBucket(e: FormEvent) {
    e.preventDefault();
    const bucket = selectedBucket.trim();
    if (!bucket) return;

    setTestingBucket(true);
    setError(null);
    setSuccessMsg(null);
    setBucketTest(null);
    setConfirmDeleteBucket(false);

    try {
      const result = await testS3BucketAccess(session.sessionId, bucket, prefix);
      setBucketTest(result);
      if (result.success) {
        setVerifiedBucket(bucket);
        await Promise.all([loadImages(bucket), loadBucketSettings(bucket)]);
      } else {
        setVerifiedBucket(null);
        setBucketSettings(null);
      }
    } catch (err) {
      if (!handleAuthErr(err)) {
        setError(err instanceof Error ? err.message : 'Bucket permission test failed.');
      }
    } finally {
      setTestingBucket(false);
    }
  }

  async function handleCreateBucket(e: FormEvent) {
    e.preventDefault();
    const name = newBucketName.trim();
    if (!name) return;

    setCreatingBucket(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await createS3Bucket(session.sessionId, name);
      setSuccessMsg(`Created bucket "${name}" in ${session.region}.`);
      setNewBucketName('');
      setSelectedBucket(name);
      setVerifiedBucket(null);
      setBucketTest(null);
      setBucketSettings(null);
      await loadBuckets();
    } catch (err) {
      if (!handleAuthErr(err)) {
        setError(err instanceof Error ? err.message : 'Failed to create bucket.');
      }
    } finally {
      setCreatingBucket(false);
    }
  }

  async function handleDeleteBucket() {
    const bucket = selectedBucket.trim();
    if (!bucket) return;
    setDeletingBucket(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await deleteS3Bucket(session.sessionId, bucket);
      setSuccessMsg(`Deleted empty S3 bucket "${bucket}".`);
      setConfirmDeleteBucket(false);
      setVerifiedBucket(null);
      setBucketTest(null);
      setBucketSettings(null);
      setSelectedBucket('');
      await loadBuckets();
    } catch (err) {
      if (!handleAuthErr(err)) {
        setError(err instanceof Error ? err.message : 'Failed to delete bucket.');
      }
    } finally {
      setDeletingBucket(false);
    }
  }

  async function handleToggleVersioning() {
    if (!bucketSettings) return;
    const enable = bucketSettings.versioning !== 'Enabled';
    setTogglingVersioning(true);
    setError(null);
    try {
      const res = await setS3BucketVersioning(
        session.sessionId,
        bucketSettings.bucket,
        enable,
      );
      setBucketSettings((prev) =>
        prev ? { ...prev, versioning: res.versioning } : null,
      );
      setSuccessMsg(
        `Bucket versioning on "${bucketSettings.bucket}" is now ${res.versioning}.`,
      );
    } catch (err) {
      if (!handleAuthErr(err)) {
        setError(err instanceof Error ? err.message : 'Failed to toggle versioning.');
      }
    } finally {
      setTogglingVersioning(false);
    }
  }

  async function handleUploadFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0 || !verifiedBucket) return;
    setUploading(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await uploadS3Images(
        session.sessionId,
        verifiedBucket,
        prefix,
        Array.from(fileList),
        browseMode,
      );
      if (res.uploaded.length > 0) {
        setImages((prev) => [...res.uploaded, ...prev]);
        setSuccessMsg(
          `Uploaded ${res.uploaded.length} file${res.uploaded.length > 1 ? 's' : ''} to s3://${verifiedBucket}/${prefix}`,
        );
      }
      if (res.errors.length > 0) {
        setError(res.errors.map((x) => `${x.filename}: ${x.reason}`).join(' | '));
      }
    } catch (err) {
      if (!handleAuthErr(err)) {
        setError(err instanceof Error ? err.message : 'Upload failed.');
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleDelete(key: string) {
    if (!verifiedBucket) return;
    setDeletingKey(key);
    setError(null);
    try {
      await deleteS3Image(session.sessionId, verifiedBucket, key, prefix);
      setImages((prev) => prev.filter((img) => img.key !== key));
      if (previewImage?.key === key) setPreviewImage(null);
      setConfirmDeleteKey(null);
      setSuccessMsg(`Deleted "${key}" from S3.`);
    } catch (err) {
      if (!handleAuthErr(err)) {
        setError(err instanceof Error ? err.message : 'Delete failed.');
      }
    } finally {
      setDeletingKey(null);
    }
  }

  async function copyText(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1800);
    } catch {
      setError('Could not copy to clipboard.');
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    handleUploadFiles(e.dataTransfer.files);
  }

  const filteredImages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return images;
    return images.filter((i) => i.fileName.toLowerCase().includes(q));
  }, [images, searchQuery]);

  return (
    <div className="view-stack">
      <div className="two-col-equal">
        <section className="card">
          <div className="section-head">
            <div>
              <h3>Target S3 Bucket & Permission Test</h3>
              <p className="muted">
                Select or create an S3 bucket, verify permissions, configure versioning, and manage objects.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={loadBuckets}
              disabled={loadingBuckets}
            >
              <RefreshCw size={14} className={loadingBuckets ? 'spin' : ''} />
              Buckets
            </button>
          </div>

          <form onSubmit={handleTestBucket} className="form-grid">
            {buckets.length > 0 && (
              <div className="field">
                <label htmlFor="bucketSelect">Discovered Buckets in Account</label>
                <CustomSelect
                  id="bucketSelect"
                  icon={<Database size={14} />}
                  value={buckets.some((b) => b.name === selectedBucket) ? selectedBucket : ''}
                  searchable={buckets.length > 5}
                  searchPlaceholder="Search buckets..."
                  onChange={(val) => {
                    setSelectedBucket(val);
                    setVerifiedBucket(null);
                    setBucketTest(null);
                    setBucketSettings(null);
                    setConfirmDeleteBucket(false);
                  }}
                  options={[
                    { value: '', label: 'Choose a bucket or type below' },
                    ...buckets.map((b) => ({
                      value: b.name,
                      label: b.name,
                      badge: 'S3',
                    })),
                  ]}
                />
              </div>
            )}

            <div className="two-col">
              <div className="field">
                <label htmlFor="bucketInput">
                  Bucket Name <span className="req">*</span>
                </label>
                <input
                  id="bucketInput"
                  type="text"
                  placeholder="my-website-images"
                  value={selectedBucket}
                  onChange={(e) => {
                    setSelectedBucket(e.target.value);
                    setVerifiedBucket(null);
                    setBucketTest(null);
                    setBucketSettings(null);
                  }}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="prefixInput">Folder Prefix</label>
                <input
                  id="prefixInput"
                  type="text"
                  placeholder="website-images/"
                  value={prefix}
                  onChange={(e) => {
                    setPrefix(e.target.value);
                    setVerifiedBucket(null);
                    setBucketTest(null);
                  }}
                />
              </div>
            </div>

            <div className="toolbar-right">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={testingBucket || !selectedBucket.trim()}
              >
                {testingBucket ? (
                  <>
                    <Loader2 size={16} className="spin" />
                    Testing Bucket...
                  </>
                ) : (
                  <>
                    <ShieldCheck size={16} />
                    Test Bucket & Open Storage
                  </>
                )}
              </button>

              {selectedBucket.trim() && (
                confirmDeleteBucket ? (
                  <div className="confirm-delete">
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      disabled={deletingBucket}
                      onClick={handleDeleteBucket}
                    >
                      {deletingBucket ? 'Deleting...' : 'Confirm Empty Delete'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setConfirmDeleteBucket(false)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() => setConfirmDeleteBucket(true)}
                    title="Delete empty S3 bucket"
                  >
                    <Trash2 size={14} /> Delete Bucket
                  </button>
                )
              )}
            </div>
          </form>

          <form onSubmit={handleCreateBucket} className="inline-create-form">
            <input
              type="text"
              placeholder={`Create new bucket in ${session.region}...`}
              value={newBucketName}
              onChange={(e) => setNewBucketName(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-secondary btn-sm"
              disabled={creatingBucket || !newBucketName.trim()}
            >
              <FolderPlus size={15} />
              {creatingBucket ? 'Creating...' : 'Create Bucket'}
            </button>
          </form>
        </section>

        <section className="card">
          <div className="section-head">
            <div>
              <h3>S3 Permission Checks & Security</h3>
              <p className="muted">HeadBucket, ListBucket, PutObject, DeleteObject & bucket posture.</p>
            </div>
          </div>

          {!bucketTest ? (
            <div className="empty-box-sm">
              <Database size={26} />
              <p>
                Click <strong>Test Bucket & Open Storage</strong> to verify read/write/delete access and inspect bucket security settings.
              </p>
            </div>
          ) : (
            <div className="diagnostics-results">
              <div
                className={`alert ${
                  bucketTest.success ? 'alert-success' : 'alert-error'
                }`}
              >
                {bucketTest.success ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
                <span>{bucketTest.summary}</span>
              </div>

              {bucketSettings && (
                <div className="spec-grid">
                  <div className="spec-box">
                    <span className="muted-xs">Versioning</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong>{bucketSettings.versioning}</strong>
                      <button
                        type="button"
                        className="btn-chip"
                        onClick={handleToggleVersioning}
                        disabled={togglingVersioning}
                      >
                        {togglingVersioning
                          ? '...'
                          : bucketSettings.versioning === 'Enabled'
                            ? 'Suspend'
                            : 'Enable'}
                      </button>
                    </div>
                  </div>
                  <div className="spec-box">
                    <span className="muted-xs">
                      <Lock size={11} /> Public Access Block
                    </span>
                    <strong>
                      {bucketSettings.blockPublicAccess === true
                        ? 'All Blocked (Safe)'
                        : bucketSettings.blockPublicAccess === false
                          ? 'Partially Open'
                          : 'Unknown'}
                    </strong>
                  </div>
                  <div className="spec-box">
                    <span className="muted-xs">Default Encryption</span>
                    <strong>{bucketSettings.encryptionAlgorithm || 'SSE-S3 (AES256)'}</strong>
                  </div>
                </div>
              )}

              <ul className="probe-list">
                {bucketTest.checks.map((c) => (
                  <li
                    key={c.id}
                    className={`probe-item status-${
                      c.status === 'passed'
                        ? 'accessible'
                        : c.status === 'failed'
                          ? 'error'
                          : 'denied'
                    }`}
                  >
                    <div className="probe-icon">
                      {c.status === 'passed' && <CheckCircle2 size={16} />}
                      {c.status === 'failed' && <XCircle size={16} />}
                      {c.status === 'warning' && <AlertTriangle size={16} />}
                      {c.status === 'skipped' && <MinusCircle size={16} />}
                    </div>
                    <div className="probe-content">
                      <div className="probe-top">
                        <strong>{c.label}</strong>
                        {c.durationMs > 0 && (
                          <span className="duration-pill">{c.durationMs} ms</span>
                        )}
                      </div>
                      <p>{c.message}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {successMsg && (
        <div className="alert alert-success dismissible">
          <span>{successMsg}</span>
          <button type="button" className="icon-btn" onClick={() => setSuccessMsg(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      {error && (
        <div className="alert alert-error dismissible">
          <span>{error}</span>
          <button type="button" className="icon-btn" onClick={() => setError(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      {verifiedBucket && (
        <>
          <section
            className={`card dropzone ${isDragging ? 'dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={
                browseMode === 'images'
                  ? 'image/jpeg,image/png,image/gif,image/webp,image/avif,image/svg+xml'
                  : undefined
              }
              className="hidden-input"
              onChange={(e) => handleUploadFiles(e.target.files)}
            />
            <div className="dropzone-content">
              <div className="upload-circle">
                {uploading ? (
                  <Loader2 size={26} className="spin" />
                ) : (
                  <UploadCloud size={26} />
                )}
              </div>
              <h3>
                {uploading
                  ? 'Uploading objects to S3...'
                  : browseMode === 'images'
                    ? `Upload Website Images to "${verifiedBucket}"`
                    : `Upload Any File / Object to "${verifiedBucket}"`}
              </h3>
              <p className="muted">
                {browseMode === 'images'
                  ? 'Drag & drop images here or browse (JPEG, PNG, WebP, GIF, AVIF, SVG • max 10 MB)'
                  : 'Drag & drop JSON, PDF, CSV, HTML, ZIP, images, or backups (max 10 MB per file)'}
              </p>
              <button
                type="button"
                className="btn btn-primary"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {browseMode === 'images' ? 'Choose Image Files' : 'Choose Any Files'}
              </button>
            </div>
          </section>

          <section className="card">
            <div className="gallery-toolbar">
              <div>
                <h3>
                  {browseMode === 'images' ? 'Stored Images' : 'All Objects'} in{' '}
                  {verifiedBucket}
                </h3>
                <span className="muted">
                  {images.length} object{images.length === 1 ? '' : 's'} • Prefix:{' '}
                  <code>{prefix || '/'}</code>
                </span>
              </div>

              <div className="toolbar-right">
                <div className="pill-toggle">
                  <button
                    type="button"
                    className={`pill-toggle-btn ${browseMode === 'images' ? 'active' : ''}`}
                    onClick={() => {
                      setBrowseMode('images');
                      loadImages(verifiedBucket, 'images');
                    }}
                  >
                    Images Only
                  </button>
                  <button
                    type="button"
                    className={`pill-toggle-btn ${browseMode === 'all' ? 'active' : ''}`}
                    onClick={() => {
                      setBrowseMode('all');
                      loadImages(verifiedBucket, 'all');
                    }}
                  >
                    All Objects
                  </button>
                </div>

                <div className="search-box">
                  <Search size={15} />
                  <input
                    type="text"
                    placeholder="Filter filenames..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => loadImages(verifiedBucket)}
                  disabled={loadingImages}
                >
                  <RefreshCw size={14} className={loadingImages ? 'spin' : ''} />
                  Refresh
                </button>
              </div>
            </div>

            {loadingImages ? (
              <div className="gallery-empty">
                <Loader2 size={26} className="spin" />
                <p>Loading objects...</p>
              </div>
            ) : filteredImages.length === 0 ? (
              <div className="gallery-empty">
                <ImageIcon size={34} />
                <p>No objects found in this prefix yet. Upload above!</p>
              </div>
            ) : (
              <div className="image-grid">
                {filteredImages.map((img) => {
                  const showAsImage = img.isImage !== false;
                  return (
                    <article key={img.key} className="image-card">
                      <button
                        type="button"
                        className="image-thumb-btn"
                        onClick={() => setPreviewImage(img)}
                      >
                        {showAsImage ? (
                          <img src={img.url} alt={img.fileName} loading="lazy" />
                        ) : (
                          <div className="file-thumb-fallback">
                            <FileText size={32} />
                            <span>{img.fileName.split('.').pop()?.toUpperCase() || 'FILE'}</span>
                          </div>
                        )}
                      </button>
                      <div className="image-info">
                        <div className="image-name" title={img.key}>
                          {img.fileName}
                        </div>
                        <div className="image-meta">
                          <span>{formatBytes(img.size)}</span>
                        </div>
                        <div className="image-actions">
                          <button
                            type="button"
                            className="btn-chip"
                            onClick={() => copyText(img.url, `url:${img.key}`)}
                          >
                            {copiedId === `url:${img.key}` ? (
                              <>
                                <Check size={13} /> Copied URL
                              </>
                            ) : (
                              <>
                                <Copy size={13} /> Copy URL
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            className="btn-chip"
                            onClick={() => copyText(img.s3Uri, `uri:${img.key}`)}
                          >
                            {copiedId === `uri:${img.key}` ? 'Copied URI' : 'S3 URI'}
                          </button>

                          {confirmDeleteKey === img.key ? (
                            <div className="confirm-delete">
                              <button
                                type="button"
                                className="btn-chip danger"
                                disabled={deletingKey === img.key}
                                onClick={() => handleDelete(img.key)}
                              >
                                {deletingKey === img.key ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                className="btn-chip"
                                onClick={() => setConfirmDeleteKey(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn-chip danger-ghost"
                              onClick={() => setConfirmDeleteKey(img.key)}
                              title="Delete object"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {previewImage && (
        <div className="modal-backdrop" onClick={() => setPreviewImage(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>{previewImage.fileName}</h3>
                <p className="muted">
                  {previewImage.s3Uri} • {formatBytes(previewImage.size)}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPreviewImage(null)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="modal-image-wrap">
              {previewImage.isImage !== false ? (
                <img src={previewImage.url} alt={previewImage.fileName} />
              ) : (
                <div className="file-thumb-fallback" style={{ padding: 48 }}>
                  <FileText size={48} />
                  <span>{previewImage.fileName}</span>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => copyText(previewImage.url, `modal:${previewImage.key}`)}
              >
                <Copy size={15} />
                {copiedId === `modal:${previewImage.key}`
                  ? 'Presigned URL Copied'
                  : 'Copy Presigned URL'}
              </button>
              <a
                className="btn btn-primary"
                href={previewImage.url}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={15} /> Open Object
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
