import { useRef, useState } from 'react';
import { BookOpen, Download, Search, Trash2, UploadCloud, Upload } from 'lucide-react';
import type { AppRoute, ShellyStore, StudySet } from '../types/shelly';
import { formatRelativeDate, getSetMastery } from '../lib/storage';
import { ConfirmDialog, EmptyState, NoticeBanner } from '../components/ShellyPrimitives';

interface MyStudiesPageProps {
  store: ShellyStore;
  onNavigate: (route: AppRoute) => void;
  onDeleteSet: (id: string) => void;
  onImportBackup: (data: ShellyStore) => void;
}

export function MyStudiesPage({ store, onNavigate, onDeleteSet, onImportBackup }: MyStudiesPageProps) {
  const [query, setQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<StudySet | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = [...store.studySets]
    .filter((s) => {
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return s.title.toLowerCase().includes(q) || s.description.toLowerCase().includes(q);
    })
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const handleExportBackup = () => {
    const blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shelly-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice({ tone: 'success', message: 'Your Shelly backup file has been downloaded.' });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ShellyStore;
      if (!parsed || !Array.isArray(parsed.studySets)) {
        throw new Error('This file does not look like a valid Shelly backup.');
      }
      onImportBackup(parsed);
      setNotice({ tone: 'success', message: `Imported ${parsed.studySets.length} study sets.` });
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Could not import backup file.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b] mb-1">
            Library
          </p>
          <h1 className="shelly-display text-3xl sm:text-4xl font-semibold text-[#594650]">
            My studies
          </h1>
          <p className="text-sm text-[#8c7380] mt-1">
            Browse, manage, and continue studying all of your saved collections.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl border border-[#f0dce4] bg-white text-xs font-bold text-[#84455e] hover:bg-[#fceaf0] transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Export backup</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl border border-[#f0dce4] bg-white text-xs font-bold text-[#84455e] hover:bg-[#fceaf0] transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            <span>Import</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={handleImportFile}
            className="hidden"
          />
          {store.studySets.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate({ page: 'upload' })}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-[#a65f7b] text-white text-xs font-bold hover:bg-[#84455e] transition-colors whitespace-nowrap"
            >
              <UploadCloud className="w-4 h-4" />
              <span>New study set</span>
            </button>
          )}
        </div>
      </header>

      {notice && (
        <NoticeBanner tone={notice.tone} message={notice.message} onDismiss={() => setNotice(null)} />
      )}

      {store.studySets.length > 0 && (
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#a65f7b] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search study sets..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-[#f0dce4] bg-white text-sm text-[#594650] placeholder:text-[#b299a6] focus:border-[#e7a1b9]"
          />
        </div>
      )}

      {store.studySets.length === 0 ? (
        <EmptyState
          showDeskArt
          title="No study sets yet"
          description="Create your first study set by uploading PDFs, docs, slides, images, or pasting lecture notes."
          action={
            <button
              type="button"
              onClick={() => onNavigate({ page: 'upload' })}
              className="inline-flex items-center gap-2 min-h-[46px] px-6 rounded-xl bg-[#e7a1b9] text-white text-sm font-bold hover:bg-[#a65f7b] transition-colors"
            >
              <UploadCloud className="w-4 h-4" />
              <span>Upload study materials</span>
            </button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No matching study sets"
          description={`No study sets matched "${query}". Try a different keyword.`}
          action={
            <button
              type="button"
              onClick={() => setQuery('')}
              className="min-h-[42px] px-5 rounded-xl border border-[#f0dce4] bg-white text-sm font-bold text-[#84455e] hover:bg-[#fceaf0]"
            >
              Clear search
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((set) => {
            const mastery = getSetMastery(set);
            return (
              <article key={set.id} className="shelly-card p-5 flex flex-col justify-between gap-4">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'study-set', id: set.id })}
                    className="flex items-start gap-3.5 text-left min-w-0 flex-1 group"
                  >
                    <div className="w-11 h-11 rounded-xl bg-[#fceaf0] text-[#a65f7b] flex items-center justify-center shrink-0">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="shelly-display text-xl font-semibold text-[#594650] group-hover:text-[#a65f7b] transition-colors line-clamp-1">
                        {set.title}
                      </h2>
                      {set.description && (
                        <p className="text-xs text-[#8c7380] mt-1 line-clamp-2">{set.description}</p>
                      )}
                      <p className="text-xs text-[#8c7380] mt-2 tabular-nums">
                        {set.materials.length} {set.materials.length === 1 ? 'file' : 'files'}
                        <span aria-hidden="true"> · </span>
                        {mastery.totalCards} cards
                        <span aria-hidden="true"> · </span>
                        {set.summary ? 'Notes ready' : 'No notes yet'}
                        <span aria-hidden="true"> · </span>
                        Updated {formatRelativeDate(set.updatedAt)}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(set)}
                    aria-label={`Delete ${set.title}`}
                    className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[#8c7380] hover:bg-[#fff0f3] hover:text-[#a3435c] transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#f7eaef]">
                  <div className="flex items-center gap-3 text-xs font-bold text-[#8c7380] tabular-nums">
                    <span>Mastery {mastery.flashcardPercent}%</span>
                    {mastery.avgQuizPercent !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Quiz avg {mastery.avgQuizPercent}%</span>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete "${deleteTarget?.title}"?`}
        message="This will permanently remove the study set, its uploaded notes, flashcards, drafts, and quiz history from this device."
        confirmLabel="Delete study set"
        onConfirm={() => {
          if (deleteTarget) onDeleteSet(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
