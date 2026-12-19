import { useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, FileText, Image as ImageIcon, Loader2, Trash2, AlertCircle } from 'lucide-react';
import type { AppRoute, StudyMaterial, StudySet, UploadLimits } from '../types/shelly';
import { createId, formatBytes } from '../lib/storage';
import { NoticeBanner } from '../components/ShellyPrimitives';

interface UploadPageProps {
  existingSet?: StudySet;
  limits: UploadLimits;
  onNavigate: (route: AppRoute) => void;
  onSaveStudySet: (payload: {
    existingSetId?: string;
    title: string;
    description: string;
    pastedNotes: string;
    materials: StudyMaterial[];
  }) => StudySet;
}

interface QueuedFile {
  id: string;
  file: File;
  extension: string;
  status: 'ready' | 'processing' | 'done' | 'error';
  error?: string;
  warning?: string;
  duplicate?: boolean;
  extracted?: StudyMaterial;
}

const ALLOWED_EXTS = new Set(['pdf', 'docx', 'pptx', 'txt', 'jpg', 'jpeg', 'png', 'webp']);

export function UploadPage({ existingSet, limits, onNavigate, onSaveStudySet }: UploadPageProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState(existingSet?.title ?? '');
  const [description, setDescription] = useState(existingSet?.description ?? '');
  const [pastedNotes, setPastedNotes] = useState(existingSet?.pastedNotes ?? '');
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [globalError, setGlobalError] = useState<string | null>(null);

  const maxCombinedBytes = limits.maxCombinedMb * 1024 * 1024;
  const totalBytes = queue.reduce((sum, q) => sum + q.file.size, 0);

  const validateAndAddFiles = (incoming: FileList | File[]) => {
    setGlobalError(null);
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const existingNames = new Set(queue.map((q) => `${q.file.name}:${q.file.size}`));
    const currentValidCount = queue.filter((q) => q.status === 'ready' || q.status === 'processing' || q.status === 'done').length;
    const next: QueuedFile[] = [];
    let addedValidCount = 0;

    for (const file of list) {
      if (currentValidCount + addedValidCount >= limits.maxFiles) {
        setGlobalError(`You can upload a maximum of ${limits.maxFiles} files at a time.`);
        break;
      }
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      let error: string | undefined;
      let duplicate = false;

      if (!ALLOWED_EXTS.has(ext)) {
        error = `Unsupported format (.${ext || 'unknown'}).`;
      } else if (file.size === 0) {
        error = 'This file is empty.';
      } else if (file.size > maxCombinedBytes) {
        error = `Exceeds ${limits.maxCombinedMb} MB total upload limit.`;
      } else if (existingNames.has(`${file.name}:${file.size}`)) {
        duplicate = true;
        error = 'Already selected in this upload.';
      }

      if (!error) {
        addedValidCount += 1;
        existingNames.add(`${file.name}:${file.size}`);
      }

      next.push({
        id: createId('qf'),
        file,
        extension: ext || 'file',
        status: error ? 'error' : 'ready',
        error,
        duplicate,
      });
    }

    const projectedBytes = totalBytes + next.filter((n) => !n.error).reduce((s, n) => s + n.file.size, 0);
    if (projectedBytes > maxCombinedBytes) {
      setGlobalError(`Combined file size exceeds the ${limits.maxCombinedMb} MB limit.`);
    }

    setQueue((prev) => [...prev, ...next]);
  };

  const handleRemoveFile = (id: string) => {
    setQueue((prev) => prev.filter((q) => q.id !== id));
    setGlobalError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setGlobalError(null);

    const trimmedTitle = title.trim();
    const validQueued = queue.filter((q) => q.status !== 'error' || q.extracted);
    const hasExistingMaterial = (existingSet?.materials.length ?? 0) > 0;

    if (!trimmedTitle) {
      setGlobalError('Please give your study set a clear title.');
      return;
    }

    if (validQueued.length === 0 && !pastedNotes.trim() && !hasExistingMaterial) {
      setGlobalError('Please upload at least one study file or paste your notes below.');
      return;
    }

    const toProcess = queue.filter((q) => q.status === 'ready');
    const collectedMaterials: StudyMaterial[] = queue
      .filter((q) => q.extracted)
      .map((q) => q.extracted!);

    if (toProcess.length > 0) {
      const combinedNewBytes = toProcess.reduce((s, q) => s + q.file.size, 0);
      if (combinedNewBytes > maxCombinedBytes) {
        setGlobalError(`Combined upload exceeds the ${limits.maxCombinedMb} MB limit.`);
        return;
      }

      if (toProcess.length > limits.maxFiles) {
        setGlobalError(`You can upload a maximum of ${limits.maxFiles} files at a time.`);
        return;
      }

      setSubmitting(true);
      const existingHashes = new Set((existingSet?.materials ?? []).map((m) => m.sha256));
      let hasHardFailure = false;
      let finishedCount = 0;

      const UPLOAD_TIMEOUT_MS = 60_000;
      const CHUNK_THRESHOLD_BYTES = 8 * 1024 * 1024;
      const CHUNK_SIZE_BYTES = 8 * 1024 * 1024;

      const processOneFile = async (item: QueuedFile) => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);

        setProgressText(
          toProcess.length === 1
            ? `Uploading ${item.file.name}...`
            : `Uploading ${finishedCount + 1} of ${toProcess.length} files...`
        );
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'processing', error: undefined } : q))
        );

        try {
          let data: { files?: Array<Record<string, unknown>>; error?: string } = {};

          if (item.file.size <= CHUNK_THRESHOLD_BYTES) {
            const formData = new FormData();
            formData.append('files', item.file);

            const res = await fetch('/api/materials/extract', {
              method: 'POST',
              body: formData,
              signal: controller.signal,
            });
            data = await res.json().catch(() => ({}));
            if (!res.ok) {
              throw new Error(data.error || 'Could not process this file.');
            }
          } else {
            const initRes = await fetch('/api/materials/upload/init', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                originalName: item.file.name,
                mimeType: item.file.type || '',
                fileSize: item.file.size,
              }),
              signal: controller.signal,
            });
            const initData = await initRes.json().catch(() => ({}));
            if (!initRes.ok || !initData.uploadId) {
              throw new Error(initData.error || 'Could not start large file upload.');
            }

            const uploadId = initData.uploadId as string;
            const totalSize = item.file.size;
            let offset = 0;

            while (offset < totalSize) {
              const end = Math.min(offset + CHUNK_SIZE_BYTES, totalSize);
              const pct = Math.min(99, Math.round((offset / totalSize) * 100));
              setProgressText(`Uploading ${item.file.name} (${pct}%)...`);

              const chunkForm = new FormData();
              chunkForm.append('uploadId', uploadId);
              chunkForm.append('chunk', item.file.slice(offset, end), `${item.file.name}.part`);

              const chunkRes = await fetch('/api/materials/upload/chunk', {
                method: 'POST',
                body: chunkForm,
                signal: controller.signal,
              });
              const chunkData = await chunkRes.json().catch(() => ({}));
              if (!chunkRes.ok) {
                throw new Error(chunkData.error || 'Upload interrupted while sending this file.');
              }
              offset = end;
            }

            setProgressText(`Reading text from ${item.file.name}...`);
            const completeRes = await fetch('/api/materials/upload/complete', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ uploadId }),
              signal: controller.signal,
            });
            data = await completeRes.json().catch(() => ({}));
            if (!completeRes.ok) {
              throw new Error(data.error || 'Could not extract readable text from this file.');
            }
          }

          const result = data.files?.[0] as
            | {
                originalName: string;
                extension: string;
                mimeType: string;
                fileSize: number;
                sha256: string;
                sourceText: string;
                pageCount?: number;
                usedOcr?: boolean;
                extractionStatus: 'success' | 'warning' | 'error';
                warnings?: string[];
                error?: string;
              }
            | undefined;
          if (!result || result.extractionStatus === 'error') {
            hasHardFailure = true;
            setQueue((prev) =>
              prev.map((q) =>
                q.id === item.id
                  ? {
                      ...q,
                      status: 'error',
                      error: result?.error || 'Could not extract readable text from this file.',
                    }
                  : q
              )
            );
            return;
          }

          if (existingHashes.has(result.sha256)) {
            setQueue((prev) =>
              prev.map((q) =>
                q.id === item.id
                  ? {
                      ...q,
                      status: 'error',
                      duplicate: true,
                      error: 'Duplicate file detected (matches a file already saved in this study set).',
                    }
                  : q
              )
            );
            return;
          }

          existingHashes.add(result.sha256);
          const material: StudyMaterial = {
            id: createId('mat'),
            originalName: result.originalName,
            extension: result.extension,
            mimeType: result.mimeType,
            fileSize: result.fileSize,
            sha256: result.sha256,
            sourceText: result.sourceText,
            pageCount: result.pageCount,
            usedOcr: result.usedOcr,
            warnings: result.warnings ?? [],
            createdAt: new Date().toISOString(),
          };
          collectedMaterials.push(material);
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: 'done',
                    warning: result.warnings?.[0],
                    extracted: material,
                  }
                : q
            )
          );
        } catch (err) {
          hasHardFailure = true;
          const isTimeout =
            (err instanceof DOMException && err.name === 'AbortError') ||
            (err instanceof Error && err.name === 'AbortError');
          const msg = isTimeout
            ? 'Upload took longer than 1 minute and was stopped. Please try a smaller file or check your connection.'
            : err instanceof Error
              ? err.message
              : 'Upload failed.';
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: msg } : q))
          );
        } finally {
          window.clearTimeout(timeoutId);
          finishedCount += 1;
          if (finishedCount < toProcess.length) {
            setProgressText(`Uploaded ${finishedCount} of ${toProcess.length} files...`);
          }
        }
      };

      // Upload up to 3 files concurrently so multi-file uploads finish much faster
      const CONCURRENCY = Math.min(3, toProcess.length);
      let cursor = 0;
      const workers = Array.from({ length: CONCURRENCY }, async () => {
        while (cursor < toProcess.length) {
          const current = toProcess[cursor++];
          await processOneFile(current);
        }
      });
      await Promise.all(workers);

      setSubmitting(false);
      setProgressText('');

      if (collectedMaterials.length === 0 && !pastedNotes.trim() && !hasExistingMaterial) {
        setGlobalError('No readable materials could be saved. Review the file errors below or paste your notes directly.');
        return;
      }

      if (hasHardFailure) {
        setGlobalError('Some files could not be processed. Remove failed files or save the successful ones below.');
        if (collectedMaterials.length === 0) return;
      }
    }

    const saved = onSaveStudySet({
      existingSetId: existingSet?.id,
      title: trimmedTitle,
      description: description.trim(),
      pastedNotes: pastedNotes.trim(),
      materials: collectedMaterials,
    });
    onNavigate({ page: 'study-set', id: saved.id });
  };

  const validCount = queue.filter((q) => q.status === 'ready' || q.status === 'done').length;
  const doneCount = queue.filter((q) => q.status === 'done').length;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <button
        type="button"
        onClick={() =>
          existingSet
            ? onNavigate({ page: 'study-set', id: existingSet.id })
            : onNavigate({ page: 'dashboard' })
        }
        className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{existingSet ? `Back to ${existingSet.title}` : 'Back to Home'}</span>
      </button>

      {/* Header matching original upload.blade.php */}
      <header className="text-center space-y-2.5 pt-2">
        <div className="inline-flex items-center gap-2 text-[11px] font-black tracking-[0.16em] uppercase text-[#a65f7b]">
          <span aria-hidden="true">✿</span>
          <span>{existingSet ? 'ADD TO YOUR STUDY SET' : 'YOUR LITTLE STUDY LIBRARY'}</span>
          <span aria-hidden="true">୨୧</span>
        </div>
        <h1 className="shelly-display text-3xl sm:text-5xl font-semibold text-[#594650] leading-tight">
          {existingSet ? (
            <>
              Add more <span className="text-[#c97e9a] italic">study materials.</span>
            </>
          ) : (
            <>
              Let&apos;s prepare your <span className="text-[#c97e9a] italic">study materials.</span>
            </>
          )}
        </h1>
        <p className="text-sm sm:text-base text-[#9b8490] leading-relaxed max-w-xl mx-auto">
          Bring your notes, documents, and learning resources together in one cozy little space.
        </p>
        <div className="flex items-center justify-center gap-3 pt-1 text-[#d99bb0]" aria-hidden="true">
          <span className="w-12 h-px bg-[#efd5e0]" />
          <span>✿</span>
          <span className="w-12 h-px bg-[#efd5e0]" />
        </div>
      </header>

      {globalError && (
        <NoticeBanner tone="error" message={globalError} onDismiss={() => setGlobalError(null)} />
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Study Set Details */}
        <section className="shelly-card p-6 sm:p-7 space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#f5e6ec]">
            <div>
              <p className="text-[10px] font-black tracking-[0.16em] uppercase text-[#b47b91]">
                A FRESH STUDY SESSION
              </p>
              <h2 className="shelly-display text-xl font-semibold text-[#594650] mt-0.5 flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#fceaf0] text-[#a65f7b] text-[11px] font-black">
                  01
                </span>
                <span>Name your study set</span>
              </h2>
            </div>
            <span className="text-[#e4a5bf] text-xl" aria-hidden="true">୨୧</span>
          </div>
          <div>
            <label htmlFor="set-title" className="block text-sm font-bold text-[#594650] mb-1.5">
              Title <span className="text-[#a3435c]">*</span>
            </label>
            <input
              id="set-title"
              type="text"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Cell Biology — Chapter 4"
              className="w-full min-h-[46px] px-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm text-[#594650] placeholder:text-[#b299a6] focus:border-[#e7a1b9] focus:bg-white transition-colors"
            />
          </div>
          <div>
            <label htmlFor="set-desc" className="block text-sm font-bold text-[#594650] mb-1.5">
              Short note <span className="font-normal text-[#8c7380]">(optional)</span>
            </label>
            <input
              id="set-desc"
              type="text"
              maxLength={220}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., Midterm review covering organelles and membranes"
              className="w-full min-h-[46px] px-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm text-[#594650] placeholder:text-[#b299a6] focus:border-[#e7a1b9] focus:bg-white transition-colors"
            />
          </div>
        </section>

        {/* File Drop Zone */}
        <section className="shelly-card p-6 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#f5e6ec]">
            <h2 className="shelly-display text-xl font-semibold text-[#594650] flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#fceaf0] text-[#a65f7b] text-[11px] font-black">
                02
              </span>
              <span>Add your materials</span>
            </h2>
            <p className="text-xs text-[#9b8490] tabular-nums">
              Up to {limits.maxFiles} files · {limits.maxCombinedMb} MB total
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files) validateAndAddFiles(e.dataTransfer.files);
            }}
            className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
              dragging
                ? 'border-[#a65f7b] bg-[#fceaf0]/70'
                : 'border-[#e8c6d4] bg-[#fffafd] hover:bg-[#fff3f6]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.pptx,.txt,.jpg,.jpeg,.png,.webp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) validateAndAddFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="relative mx-auto w-16 h-16 mb-3 flex items-center justify-center" aria-hidden="true">
              <svg viewBox="0 0 64 64" fill="none" className="w-16 h-16">
                <path
                  d="M7 18C7 14.7 9.7 12 13 12H26L32 19H51C54.3 19 57 21.7 57 25V48C57 51.3 54.3 54 51 54H13C9.7 54 7 51.3 7 48V18Z"
                  fill="#F5C8D7"
                />
                <path
                  d="M7 27C7 23.7 9.7 21 13 21H51C54.3 21 57 23.7 57 27V48C57 51.3 54.3 54 51 54H13C9.7 54 7 51.3 7 48V27Z"
                  fill="#EAAFC2"
                />
                <path
                  d="M32 29V44M25 36.5L32 29L39 36.5"
                  stroke="#9E5D78"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="absolute -left-2 top-1 text-[#d99bb0] text-sm">✧</span>
              <span className="absolute -right-2 bottom-1 text-[#d99bb0] text-sm">✿</span>
            </div>
            <p className="text-base font-bold text-[#594650]">
              Drop your files here, or{' '}
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="text-[#a65f7b] underline underline-offset-4 hover:text-[#84455e]"
              >
                browse your device
              </button>
            </p>
            <p className="mt-2 text-xs text-[#9b8490] tracking-wide">
              {limits.supportedFormats.join(' · ')}
            </p>
          </div>

          {/* Selected Files List */}
          {queue.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-bold text-[#8c7380] tabular-nums">
                <span>
                  {queue.length} selected ({validCount} valid{doneCount > 0 ? `, ${doneCount} ready` : ''})
                </span>
                <span>{formatBytes(totalBytes)} / {limits.maxCombinedMb} MB</span>
              </div>

              <ul className="divide-y divide-[#f7eaef] rounded-2xl border border-[#f0dce4] bg-[#fffdfb] overflow-hidden">
                {queue.map((item) => {
                  const isImage = ['jpg', 'jpeg', 'png', 'webp'].includes(item.extension);
                  return (
                    <li key={item.id} className="p-4 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            item.status === 'error'
                              ? 'bg-[#fff0f3] text-[#a3435c]'
                              : item.status === 'done'
                                ? 'bg-[#eef7f1] text-[#356247]'
                                : 'bg-[#fceaf0] text-[#a65f7b]'
                          }`}
                        >
                          {item.status === 'processing' ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : item.status === 'done' ? (
                            <CheckCircle2 className="w-5 h-5" />
                          ) : item.status === 'error' ? (
                            <AlertCircle className="w-5 h-5" />
                          ) : isImage ? (
                            <ImageIcon className="w-5 h-5" />
                          ) : (
                            <FileText className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-[#594650] truncate">{item.file.name}</p>
                          <p className="text-xs text-[#8c7380] tabular-nums mt-0.5">
                            {item.extension.toUpperCase()} · {formatBytes(item.file.size)}
                            {item.extracted?.usedOcr ? ' · OCR text read' : ''}
                            {item.extracted?.pageCount ? ` · ${item.extracted.pageCount} pages/slides` : ''}
                          </p>
                          {item.status === 'processing' && (
                            <p className="text-xs font-bold text-[#a65f7b] mt-1">Extracting readable text...</p>
                          )}
                          {item.error && (
                            <p className="text-xs font-bold text-[#a3435c] mt-1">{item.error}</p>
                          )}
                          {!item.error && item.warning && (
                            <p className="text-xs font-medium text-[#84455e] mt-1">{item.warning}</p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleRemoveFile(item.id)}
                        aria-label={`Remove ${item.file.name}`}
                        className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[#8c7380] hover:bg-[#fff0f3] hover:text-[#a3435c] transition-colors disabled:opacity-40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Optional Pasted Notes */}
          <div className="pt-2">
            <label htmlFor="pasted-notes" className="block text-sm font-bold text-[#594650] mb-1.5">
              Or paste notes directly <span className="font-normal text-[#8c7380]">(optional)</span>
            </label>
            <textarea
              id="pasted-notes"
              rows={5}
              value={pastedNotes}
              onChange={(e) => setPastedNotes(e.target.value)}
              placeholder="Paste lecture outlines, textbook excerpts, or class notes here..."
              className="w-full p-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm text-[#594650] leading-relaxed placeholder:text-[#b299a6] focus:border-[#e7a1b9] focus:bg-white transition-colors"
            />
          </div>
        </section>

        {/* Submission Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="text-xs text-[#8c7380]">
            {submitting && progressText ? (
              <span className="inline-flex items-center gap-2 font-bold text-[#a65f7b]">
                <Loader2 className="w-4 h-4 animate-spin" />
                {progressText}
              </span>
            ) : (
              <span>Files are checked for duplicates and extracted securely before saving.</span>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[46px] px-6 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Processing...</span>
                </>
              ) : (
                <span>{existingSet ? 'Save materials' : 'Create study set'}</span>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
