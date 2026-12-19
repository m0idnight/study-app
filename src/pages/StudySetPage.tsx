import { useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Edit3,
  FileText,
  HelpCircle,
  Layers,
  Trash2,
} from 'lucide-react';
import type { AppRoute, StudySet } from '../types/shelly';
import { formatRelativeDate, getSetMastery } from '../lib/storage';
import { ConfirmDialog, NoticeBanner } from '../components/ShellyPrimitives';

interface StudySetPageProps {
  set: StudySet;
  onNavigate: (route: AppRoute) => void;
  onUpdateSetMeta: (id: string, title: string, description: string, pastedNotes: string) => void;
  onDeleteSet: (id: string) => void;
}

export function StudySetPage({
  set,
  onNavigate,
  onUpdateSetMeta,
  onDeleteSet,
}: StudySetPageProps) {
  const mastery = getSetMastery(set);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(set.title);
  const [description, setDescription] = useState(set.description);
  const [pastedNotes, setPastedNotes] = useState(set.pastedNotes);
  const [confirmDeleteSet, setConfirmDeleteSet] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSaveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onUpdateSetMeta(set.id, title.trim(), description.trim(), pastedNotes.trim());
    setEditing(false);
    setSavedNotice(true);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'my-studies' })}
          className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to My Studies</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setTitle(set.title);
              setDescription(set.description);
              setPastedNotes(set.pastedNotes);
              setEditing((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-[#f0dce4] bg-white text-xs font-bold text-[#84455e] hover:bg-[#fceaf0] transition-colors"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>{editing ? 'Close editor' : 'Edit set'}</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmDeleteSet(true)}
            aria-label="Delete study set"
            className="min-w-[40px] min-h-[40px] rounded-xl border border-[#f0dce4] bg-white flex items-center justify-center text-[#8c7380] hover:bg-[#fff0f3] hover:text-[#a3435c] transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {savedNotice && (
        <NoticeBanner
          tone="success"
          message="Study set details saved."
          onDismiss={() => setSavedNotice(false)}
        />
      )}

      {/* Original show.blade.php Welcome Banner */}
      <header className="study-welcome">
        <span
          aria-hidden="true"
          className="absolute top-4 right-[28%] text-[#e4b2c3] text-2xl pointer-events-none"
        >
          ୨୧
        </span>
        <span
          aria-hidden="true"
          className="absolute bottom-5 left-[44%] text-[#e4b2c3] text-xl pointer-events-none"
        >
          ✧
        </span>
        <div className="relative z-10 max-w-xl min-w-0 space-y-2.5">
          <span className="block text-[10px] font-black tracking-[0.16em] uppercase text-[#bd829a]">
            YOUR PERSONAL STUDY LIBRARY
          </span>
          <h1 className="shelly-display text-3xl sm:text-4xl font-semibold text-[#765466] leading-tight break-words">
            {set.title}
          </h1>
          <p className="text-sm text-[#99838f] leading-relaxed">
            {set.description ||
              'Your learning space is ready. Choose a study tool and make every study session count.'}
          </p>
          <p className="text-xs text-[#9b8490] tabular-nums pt-0.5">
            {mastery.totalCards} flashcards ({mastery.knownCards} known)
            <span aria-hidden="true"> · </span>
            {set.questions.length} quiz questions
            <span aria-hidden="true"> · </span>
            Updated {formatRelativeDate(set.updatedAt)}
          </p>
        </div>

        <div className="study-welcome-circle hidden sm:grid" aria-hidden="true">
          <div className="study-welcome-paper">
            <span className="text-[#cf91a9] text-center text-base leading-none">✿</span>
            <span className="block h-[3px] w-full rounded bg-[#f0dfe6]" />
            <span className="block h-[3px] w-3/4 rounded bg-[#f0dfe6]" />
            <span className="block h-[3px] w-full rounded bg-[#f0dfe6]" />
            <span className="block h-[3px] w-3/5 rounded bg-[#f0dfe6]" />
            <span className="absolute -right-3 -bottom-3 text-[#d69bb0] text-xl">✧</span>
          </div>
        </div>
      </header>

      {/* Inline Metadata Editor */}
      {editing && (
        <form onSubmit={handleSaveMeta} className="shelly-card p-6 space-y-4">
          <h2 className="text-sm font-extrabold text-[#594650]">Edit study set details</h2>
          <div>
            <label htmlFor="edit-title" className="block text-sm font-bold text-[#594650] mb-1.5">
              Title
            </label>
            <input
              id="edit-title"
              type="text"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full min-h-[44px] px-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm text-[#594650]"
            />
          </div>
          <div>
            <label htmlFor="edit-desc" className="block text-sm font-bold text-[#594650] mb-1.5">
              Description
            </label>
            <input
              id="edit-desc"
              type="text"
              maxLength={220}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full min-h-[44px] px-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm text-[#594650]"
            />
          </div>
          <div>
            <label htmlFor="edit-notes" className="block text-sm font-bold text-[#594650] mb-1.5">
              Pasted notes
            </label>
            <textarea
              id="edit-notes"
              rows={5}
              value={pastedNotes}
              onChange={(e) => setPastedNotes(e.target.value)}
              className="w-full p-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm text-[#594650] leading-relaxed"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="min-h-[42px] px-4 rounded-xl border border-[#f0dce4] bg-white text-sm font-bold text-[#84455e]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[42px] px-5 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e]"
            >
              Save changes
            </button>
          </div>
        </form>
      )}

      {/* Three Core Study Tools */}
      {!editing && (
      <section aria-label="Study tools" className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <button
          type="button"
          onClick={() =>
            onNavigate({
              page: 'summary',
              id: set.id,
              mode: set.summary ? 'view' : 'setup',
            })
          }
          className="shelly-card p-6 text-left hover:border-[#e7a1b9] hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-5 group"
        >
          <div>
            <div className="w-12 h-12 rounded-2xl bg-[#fff3f6] text-[#a65f7b] flex items-center justify-center mb-4">
              <FileText className="w-6 h-6" />
            </div>
            <h2 className="shelly-display text-2xl font-semibold text-[#594650] mb-1.5">
              Summarize
            </h2>
            <p className="text-sm text-[#8c7380] leading-relaxed">
              {set.summary
                ? `Saved in ${set.summary.format.replace('_', ' ')} format (${set.summary.length}).`
                : 'Generate organized outlines, key points, exam revision notes, or topic tables.'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#a65f7b] group-hover:text-[#84455e]">
            <span>{set.summary ? 'Read notes' : 'Create notes'}</span>
            <ChevronRight className="w-4 h-4" />
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            onNavigate({
              page: 'flashcards',
              id: set.id,
              mode: set.flashcards.length > 0 ? 'collection' : 'hub',
            })
          }
          className="shelly-card p-6 text-left hover:border-[#e7a1b9] hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-5 group"
        >
          <div>
            <div className="w-12 h-12 rounded-2xl bg-[#fff3f6] text-[#a65f7b] flex items-center justify-center mb-4">
              <Layers className="w-6 h-6" />
            </div>
            <h2 className="shelly-display text-2xl font-semibold text-[#594650] mb-1.5">
              Flashcards
            </h2>
            <p className="text-sm text-[#8c7380] leading-relaxed">
              {mastery.totalCards > 0
                ? `${mastery.knownCards} of ${mastery.totalCards} cards known (${mastery.flashcardPercent}% mastery).`
                : 'Create flashcards with Shelly or build your own batch manually with drafts.'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#a65f7b] group-hover:text-[#84455e]">
            <span>{mastery.totalCards > 0 ? 'Open flashcards' : 'Create flashcards'}</span>
            <ChevronRight className="w-4 h-4" />
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            onNavigate({
              page: 'quiz',
              id: set.id,
              mode: 'setup',
            })
          }
          className="shelly-card p-6 text-left hover:border-[#e7a1b9] hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-5 group"
        >
          <div>
            <div className="w-12 h-12 rounded-2xl bg-[#fff3f6] text-[#a65f7b] flex items-center justify-center mb-4">
              <HelpCircle className="w-6 h-6" />
            </div>
            <h2 className="shelly-display text-2xl font-semibold text-[#594650] mb-1.5">
              Quiz
            </h2>
            <p className="text-sm text-[#8c7380] leading-relaxed">
              {mastery.totalAttempts > 0
                ? `${mastery.totalAttempts} ${mastery.totalAttempts === 1 ? 'attempt' : 'attempts'} · ${mastery.avgQuizPercent}% average score.`
                : 'Test yourself with multiple-choice, true/false, or mixed quizzes and explanations.'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#a65f7b] group-hover:text-[#84455e]">
            <span>{set.questions.length > 0 ? 'Practice or regenerate' : 'Build a quiz'}</span>
            <ChevronRight className="w-4 h-4" />
          </span>
        </button>
      </section>
      )}

      <ConfirmDialog
        open={confirmDeleteSet}
        title={`Delete "${set.title}"?`}
        message="This will permanently delete this study set and all its saved materials, summaries, flashcards, drafts, and quiz history."
        confirmLabel="Delete study set"
        onConfirm={() => {
          setConfirmDeleteSet(false);
          onDeleteSet(set.id);
          onNavigate({ page: 'my-studies' });
        }}
        onCancel={() => setConfirmDeleteSet(false)}
      />
    </div>
  );
}
