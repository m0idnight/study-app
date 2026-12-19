import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Edit3,
  Layers,
  PenLine,
  Play,
  Plus,
  RotateCcw,
  Save,
  Shuffle,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { AppRoute, Flashcard, FlashcardDraft, StudySet } from '../types/shelly';
import { createId, getSetSources, normalizeMatchKey, pickCheer } from '../lib/storage';
import { playSoftChime } from '../lib/sound';
import { ConfirmDialog, EmptyState, GeneratingState, NoticeBanner } from '../components/ShellyPrimitives';

interface FlashcardsPageProps {
  set: StudySet;
  mode: 'hub' | 'setup' | 'generating' | 'manual-setup' | 'manual-edit' | 'collection' | 'study';
  soundEnabled: boolean;
  onNavigate: (route: AppRoute) => void;
  onReplaceAiFlashcards: (setId: string, newCards: Array<{ front: string; back: string }>, partialNote: string | null) => void;
  onSaveManualBatch: (setId: string, cards: Array<{ front: string; back: string }>) => void;
  onSaveDraft: (setId: string, draft: FlashcardDraft | null) => void;
  onUpdateFlashcard: (setId: string, cardId: string, front: string, back: string) => void;
  onDeleteFlashcard: (setId: string, cardId: string) => void;
  onMarkFlashcard: (setId: string, cardId: string, known: boolean) => void;
}

const AI_QUANTITIES = [10, 20, 30, 50];

export function FlashcardsPage({
  set,
  mode,
  soundEnabled,
  onNavigate,
  onReplaceAiFlashcards,
  onSaveManualBatch,
  onSaveDraft,
  onUpdateFlashcard,
  onDeleteFlashcard,
  onMarkFlashcard,
}: FlashcardsPageProps) {
  const sources = getSetSources(set);

  // AI setup state
  const [aiCount, setAiCount] = useState(20);
  const [customAiCount, setCustomAiCount] = useState('');
  const [genError, setGenError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // Manual setup & editor state
  const [manualBatchSize, setManualBatchSize] = useState(5);
  const [draft, setDraft] = useState<FlashcardDraft | null>(set.flashcardDraft);
  const [showOverview, setShowOverview] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);

  // Collection state
  const [filter, setFilter] = useState<'all' | 'ai' | 'manual'>('all');
  const [editingCard, setEditingCard] = useState<Flashcard | null>(null);
  const [editFront, setEditFront] = useState('');
  const [editBack, setEditBack] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Flashcard | null>(null);
  const [collectionNotice, setCollectionNotice] = useState<string | null>(null);

  // Study mode state
  const [studyOrder, setStudyOrder] = useState<string[]>([]);
  const [studyIndex, setStudyIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [shuffled, setShuffled] = useState(false);
  const [sessionDone, setSessionDone] = useState(false);
  const [studyFilter, setStudyFilter] = useState<'all' | 'ai' | 'manual'>('all');
  const [sessionAnswers, setSessionAnswers] = useState<Record<string, 'known' | 'learning'>>({});
  const [studyNotice, setStudyNotice] = useState<string | null>(null);
  const [resultFilter, setResultFilter] = useState<'all' | 'known' | 'learning'>('all');
  const [cheer, setCheer] = useState(() => pickCheer('done'));
  const [doneCheer, setDoneCheer] = useState(() => pickCheer('done'));
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const didSwipeRef = useRef(false);

  const filteredCards = useMemo(() => {
    if (filter === 'all') return set.flashcards;
    return set.flashcards.filter((c) => c.source === filter);
  }, [set.flashcards, filter]);

  const aiCountInSet = set.flashcards.filter((c) => c.source === 'ai').length;
  const manualCountInSet = set.flashcards.filter((c) => c.source === 'manual').length;

  // Reset transient state when switching to a different study set
  useEffect(() => {
    setDraft(set.flashcardDraft);
    setShowOverview(false);
    setManualError(null);
    setGenError(null);
    setEditingCard(null);
    setDeleteTarget(null);
    setCollectionNotice(null);
    setStudyOrder([]);
    setStudyIndex(0);
    setFlipped(false);
    setSessionDone(false);
    setSessionAnswers({});
    setStudyNotice(null);
    setResultFilter('all');
  }, [set.id]);

  // Keep draft synced if parent changes
  useEffect(() => {
    if (mode === 'manual-edit' && !draft && set.flashcardDraft) {
      setDraft(set.flashcardDraft);
    }
  }, [mode, draft, set.flashcardDraft]);

  // Initialize study session deck cleanly & drop deleted cards
  const startStudyWithIds = (
    idsInput: string[],
    targetFilter: 'all' | 'ai' | 'manual' = filter,
    useShuffle = false
  ) => {
    const ids = [...idsInput];
    if (useShuffle) {
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
    }
    setStudyFilter(targetFilter);
    setStudyOrder(ids);
    setStudyIndex(0);
    setFlipped(false);
    setShuffled(useShuffle);
    setSessionDone(false);
    setSessionAnswers({});
    setStudyNotice(null);
    setResultFilter('all');
    onNavigate({ page: 'flashcards', id: set.id, mode: 'study' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const startStudy = (targetFilter: 'all' | 'ai' | 'manual' = filter, useShuffle = false) => {
    const pool = targetFilter === 'all' ? set.flashcards : set.flashcards.filter((c) => c.source === targetFilter);
    startStudyWithIds(pool.map((c) => c.id), targetFilter, useShuffle);
  };

  const studyDeck = useMemo(() => {
    const map = new Map(set.flashcards.map((c) => [c.id, c]));
    if (studyOrder.length === 0) {
      return studyFilter === 'all' ? set.flashcards : set.flashcards.filter((c) => c.source === studyFilter);
    }
    return studyOrder.map((id) => map.get(id)).filter((c): c is Flashcard => Boolean(c));
  }, [set.flashcards, studyOrder, studyFilter]);

  const safeStudyIndex = Math.min(studyIndex, Math.max(0, studyDeck.length - 1));
  const currentStudyCard = studyDeck[safeStudyIndex] ?? null;

  const completeSessionIfAllAnswered = (answersMap: Record<string, 'known' | 'learning'>) => {
    const firstUnanswered = studyDeck.findIndex((c) => !answersMap[c.id]);
    if (firstUnanswered !== -1) {
      setStudyIndex(firstUnanswered);
      setFlipped(false);
      setStudyNotice(`Please answer card ${firstUnanswered + 1} before finishing.`);
      return;
    }
    setStudyNotice(null);
    setDoneCheer(pickCheer('done'));
    setResultFilter('all');
    playSoftChime('complete', soundEnabled);
    setSessionDone(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const answerCurrentCard = (isKnown: boolean) => {
    if (!currentStudyCard) return;
    const nextAnswers: Record<string, 'known' | 'learning'> = {
      ...sessionAnswers,
      [currentStudyCard.id]: isKnown ? 'known' : 'learning',
    };
    setSessionAnswers(nextAnswers);
    setStudyNotice(null);
    onMarkFlashcard(set.id, currentStudyCard.id, isKnown);
    playSoftChime(isKnown ? 'correct' : 'wrong', soundEnabled);
    setCheer(pickCheer(isKnown ? 'correct' : 'wrong'));

    if (safeStudyIndex < studyDeck.length - 1) {
      setStudyIndex(safeStudyIndex + 1);
      setFlipped(false);
    } else {
      completeSessionIfAllAnswered(nextAnswers);
    }
  };

  // Keyboard shortcuts during focus study
  useEffect(() => {
    if (mode !== 'study' || sessionDone || !currentStudyCard) return;
    const isAnswered = Boolean(sessionAnswers[currentStudyCard.id]);
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => {
          playSoftChime('flip', soundEnabled);
          return !f;
        });
      } else if (e.code === 'ArrowRight') {
        if (!isAnswered) {
          setStudyNotice('Choose "Still learning" or "I know this" before moving on.');
          return;
        }
        setStudyNotice(null);
        if (safeStudyIndex < studyDeck.length - 1) {
          setStudyIndex(safeStudyIndex + 1);
          setFlipped(false);
        } else {
          completeSessionIfAllAnswered(sessionAnswers);
        }
      } else if (e.code === 'ArrowLeft') {
        if (safeStudyIndex > 0) {
          setStudyNotice(null);
          setStudyIndex(safeStudyIndex - 1);
          setFlipped(false);
        }
      } else if (e.key.toLowerCase() === 'k') {
        answerCurrentCard(true);
      } else if (e.key.toLowerCase() === 'r') {
        answerCurrentCard(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    mode,
    sessionDone,
    currentStudyCard,
    safeStudyIndex,
    studyDeck,
    sessionAnswers,
    soundEnabled,
  ]);

  // --- AI GENERATION ---
  const resolvedAiCount = () => {
    const num = customAiCount.trim() ? Number(customAiCount) : aiCount;
    if (!Number.isFinite(num) || num < 1) return 10;
    return Math.min(100, Math.round(num));
  };

  const runAiGenerate = async () => {
    if (inFlightRef.current) return;
    const count = resolvedAiCount();
    if (sources.length === 0) {
      setGenError('Add at least one study material before creating flashcards with Shelly.');
      onNavigate({ page: 'flashcards', id: set.id, mode: 'setup' });
      return;
    }

    inFlightRef.current = true;
    setGenError(null);
    onNavigate({ page: 'flashcards', id: set.id, mode: 'generating' });

    try {
      const res = await fetch('/api/ai/flashcards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sources, count }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Shelly could not generate flashcards right now.');
      }
      onReplaceAiFlashcards(set.id, data.cards ?? [], data.partialNote ?? null);
      setFilter('all');
      setCollectionNotice(
        data.partialNote
          ? data.partialNote
          : `Created ${data.generatedCount} unique flashcards. Your manual cards and matching progress were preserved.`
      );
      onNavigate({ page: 'flashcards', id: set.id, mode: 'collection' });
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Something went wrong while generating flashcards.');
    } finally {
      inFlightRef.current = false;
    }
  };

  // --- MANUAL BATCH BUILDER ---
  const startNewManualBatch = () => {
    const clamped = Math.max(1, Math.min(100, Math.round(Number(manualBatchSize) || 5)));
    const nextDraft: FlashcardDraft = {
      studySetId: set.id,
      batchSize: clamped,
      currentIndex: 0,
      cards: Array.from({ length: clamped }, () => ({
        id: createId('dr'),
        front: '',
        back: '',
      })),
      updatedAt: new Date().toISOString(),
    };
    setDraft(nextDraft);
    setShowOverview(false);
    setManualError(null);
    onSaveDraft(set.id, nextDraft);
    onNavigate({ page: 'flashcards', id: set.id, mode: 'manual-edit' });
  };

  const resumeDraft = () => {
    if (!set.flashcardDraft) return;
    setDraft(set.flashcardDraft);
    setShowOverview(false);
    setManualError(null);
    onNavigate({ page: 'flashcards', id: set.id, mode: 'manual-edit' });
  };

  const updateDraftCard = (idx: number, field: 'front' | 'back', value: string) => {
    if (!draft) return;
    const updated = draft.cards.map((c, i) => (i === idx ? { ...c, [field]: value } : c));
    setDraft({ ...draft, cards: updated, updatedAt: new Date().toISOString() });
  };

  const handleSaveDraftClick = () => {
    if (!draft) return;
    onSaveDraft(set.id, { ...draft, updatedAt: new Date().toISOString() });
    setCollectionNotice('Manual flashcard draft saved. You can continue anytime.');
    onNavigate({ page: 'flashcards', id: set.id, mode: 'hub' });
  };

  const handleSaveManualBatchSubmit = () => {
    if (!draft) return;
    const complete = draft.cards.filter((c) => c.front.trim() && c.back.trim());
    const partial = draft.cards.filter((c) => (c.front.trim() && !c.back.trim()) || (!c.front.trim() && c.back.trim()));

    if (complete.length === 0) {
      setManualError('Fill in both a question and answer for at least one card before saving.');
      return;
    }
    if (partial.length > 0) {
      setManualError(`${partial.length} ${partial.length === 1 ? 'card is' : 'cards are'} half-filled. Finish or clear ${partial.length === 1 ? 'it' : 'them'} before saving.`);
      return;
    }

    onSaveManualBatch(
      set.id,
      complete.map((c) => ({ front: c.front.trim(), back: c.back.trim() }))
    );
    onSaveDraft(set.id, null);
    setDraft(null);
    setCollectionNotice(`Saved ${complete.length} manual flashcards to your collection.`);
    setFilter('all');
    onNavigate({ page: 'flashcards', id: set.id, mode: 'collection' });
  };

  // --- MODE: HUB ---
  if (mode === 'hub') {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'study-set', id: set.id })}
          className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to {set.title}</span>
        </button>

        <header className="text-center max-w-xl mx-auto pt-4 space-y-2">
          <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b]">
            Your Study Collection
          </p>
          <h1 className="shelly-display text-3xl sm:text-4xl font-semibold text-[#594650]">
            Let&apos;s create your flashcards
          </h1>
          <p className="text-sm sm:text-base text-[#8c7380] leading-relaxed">
            Build cards for <strong>{set.title}</strong> with Shelly or write your own deck at your own pace.
          </p>
        </header>

        {collectionNotice && (
          <NoticeBanner tone="success" message={collectionNotice} onDismiss={() => setCollectionNotice(null)} />
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
          <article className="shelly-card p-7 flex flex-col justify-between gap-6">
            <div>
              <div className="w-12 h-12 rounded-2xl bg-[#fceaf0] text-[#a65f7b] flex items-center justify-center mb-4">
                <Sparkles className="w-6 h-6" />
              </div>
              <p className="text-xs font-bold tracking-wider uppercase text-[#a65f7b] mb-1">
                Smart Generation
              </p>
              <h2 className="shelly-display text-2xl font-semibold text-[#594650] mb-2">
                Create with Shelly
              </h2>
              <p className="text-sm text-[#8c7380] leading-relaxed mb-4">
                Generate accurate, non-repetitive flashcards straight from your uploaded study materials.
              </p>
              <ul className="space-y-1.5 text-sm text-[#594650]">
                <li>• Choose 10, 20, 30, 50, or up to 100 cards</li>
                <li>• Keeps manual cards safe on regeneration</li>
                <li>• Preserves matching card study progress</li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'setup' })}
              className="w-full min-h-[46px] rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] transition-colors inline-flex items-center justify-center gap-2"
            >
              <span>Continue</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </article>

          <article className="shelly-card p-7 flex flex-col justify-between gap-6">
            <div>
              <div className="w-12 h-12 rounded-2xl bg-[#fff3f6] text-[#a65f7b] flex items-center justify-center mb-4">
                <PenLine className="w-6 h-6" />
              </div>
              <p className="text-xs font-bold tracking-wider uppercase text-[#a65f7b] mb-1">
                Personal Deck
              </p>
              <h2 className="shelly-display text-2xl font-semibold text-[#594650] mb-2">
                Create Manually
              </h2>
              <p className="text-sm text-[#8c7380] leading-relaxed mb-4">
                Write your own questions and answers in a calm card-by-card batch editor with draft saving.
              </p>
              <ul className="space-y-1.5 text-sm text-[#594650]">
                <li>• Batch up to 100 cards at a time</li>
                <li>• Save unfinished drafts and resume later</li>
                <li>• Review and edit all cards before saving</li>
              </ul>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'manual-setup' })}
                className="w-full min-h-[46px] rounded-xl border border-[#e7a1b9] bg-[#fff3f6] text-[#84455e] text-sm font-bold hover:bg-[#fceaf0] transition-colors inline-flex items-center justify-center gap-2"
              >
                <span>Create manually</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              {set.flashcardDraft && (
                <button
                  type="button"
                  onClick={resumeDraft}
                  className="w-full min-h-[42px] rounded-xl text-xs font-bold text-[#a65f7b] hover:bg-[#fceaf0] transition-colors"
                >
                  Resume unfinished draft ({set.flashcardDraft.cards.filter((c) => c.front.trim() && c.back.trim()).length}/{set.flashcardDraft.batchSize} done)
                </button>
              )}
            </div>
          </article>
        </div>

        {set.flashcards.length > 0 && (
          <div className="text-center pt-2">
            <button
              type="button"
              onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'collection' })}
              className="text-sm font-bold text-[#a65f7b] underline underline-offset-4 hover:text-[#84455e]"
            >
              View saved collection ({set.flashcards.length} cards)
            </button>
          </div>
        )}
      </div>
    );
  }

  // --- MODE: AI SETUP ---
  if (mode === 'setup') {
    const selectedQty = customAiCount.trim() ? Number(customAiCount) : aiCount;
    const isInvalidQty = !Number.isFinite(selectedQty) || selectedQty < 1 || selectedQty > 100;

    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'hub' })}
          className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to creation options</span>
        </button>

        <header className="space-y-2">
          <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b]">
            Create with Shelly
          </p>
          <h1 className="shelly-display text-3xl sm:text-4xl font-semibold text-[#594650]">
            How many flashcards?
          </h1>
          <p className="text-sm text-[#8c7380] leading-relaxed">
            Shelly generates unique cards grounded strictly in your materials (maximum 100). If your source supports fewer cards, Shelly will tell you clearly instead of repeating.
          </p>
        </header>

        {genError && <NoticeBanner tone="error" message={genError} onDismiss={() => setGenError(null)} />}

        <div className="shelly-card p-6 space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {AI_QUANTITIES.map((q) => {
              const active = !customAiCount.trim() && aiCount === q;
              return (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    setAiCount(q);
                    setCustomAiCount('');
                  }}
                  className={`min-h-[64px] rounded-2xl border text-center transition-all ${
                    active
                      ? 'border-[#a65f7b] bg-[#fff3f6] text-[#a65f7b]'
                      : 'border-[#f0dce4] bg-[#fffdfb] text-[#594650] hover:border-[#e7a1b9]'
                  }`}
                >
                  <span className="block text-xl font-extrabold tabular-nums">{q}</span>
                  <span className="block text-[11px] font-bold text-[#8c7380]">cards</span>
                </button>
              );
            })}
          </div>

          <div>
            <label htmlFor="custom-card-count" className="block text-sm font-bold text-[#594650] mb-1.5">
              Or enter a custom number (1–100)
            </label>
            <input
              id="custom-card-count"
              type="number"
              min={1}
              max={100}
              value={customAiCount}
              onChange={(e) => setCustomAiCount(e.target.value)}
              placeholder="e.g., 15"
              className="w-full max-w-[180px] min-h-[44px] px-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm font-bold text-[#594650] tabular-nums"
            />
            {isInvalidQty && (
              <p className="text-xs font-bold text-[#a3435c] mt-1.5">Please choose a number between 1 and 100.</p>
            )}
          </div>

          <NoticeBanner
            tone="info"
            message={`Regenerating refreshes AI-generated cards while keeping your ${manualCountInSet} manual ${manualCountInSet === 1 ? 'card' : 'cards'} and matching progress safe.`}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#f7eaef]">
            <button
              type="button"
              onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'manual-setup' })}
              className="text-sm font-bold text-[#a65f7b] hover:text-[#84455e]"
            >
              Or create cards manually →
            </button>
            <button
              type="button"
              disabled={isInvalidQty || sources.length === 0}
              onClick={runAiGenerate}
              className="min-h-[46px] px-6 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] transition-colors inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>Generate {isInvalidQty ? '' : selectedQty} cards</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- MODE: GENERATING ---
  if (mode === 'generating') {
    return (
      <GeneratingState
        title="Crafting your flashcards"
        subtitle={`Shelly is creating up to ${resolvedAiCount()} unique cards from your study materials.`}
        previewKind="cards"
        steps={[
          'Scanning your study materials for testable facts',
          'Writing clear questions and exact answers',
          'Removing duplicate or vague cards',
          'Preparing your flashcard deck',
        ]}
        error={genError}
        onRetry={runAiGenerate}
        onCancel={() => {
          setGenError(null);
          onNavigate({ page: 'flashcards', id: set.id, mode: 'setup' });
        }}
      />
    );
  }

  // --- MODE: MANUAL SETUP ---
  if (mode === 'manual-setup') {
    return (
      <div className="max-w-xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'hub' })}
          className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to creation options</span>
        </button>

        <header className="space-y-2">
          <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b]">
            Create Manually
          </p>
          <h1 className="shelly-display text-3xl sm:text-4xl font-semibold text-[#594650]">
            Choose your batch size
          </h1>
          <p className="text-sm text-[#8c7380] leading-relaxed">
            Pick how many flashcards you want to write right now (up to 100). You can save a draft anytime and come back later.
          </p>
        </header>

        <div className="shelly-card p-6 space-y-6">
          <div className="grid grid-cols-4 gap-2.5">
            {[5, 10, 20, 30].map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => setManualBatchSize(size)}
                className={`min-h-[54px] rounded-xl border text-sm font-extrabold tabular-nums transition-colors ${
                  manualBatchSize === size
                    ? 'border-[#a65f7b] bg-[#fff3f6] text-[#a65f7b]'
                    : 'border-[#f0dce4] bg-[#fffdfb] text-[#594650] hover:border-[#e7a1b9]'
                }`}
              >
                {size}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="manual-batch-input" className="block text-sm font-bold text-[#594650] mb-1.5">
              Custom batch size (1–100)
            </label>
            <input
              id="manual-batch-input"
              type="number"
              min={1}
              max={100}
              value={manualBatchSize}
              onChange={(e) => setManualBatchSize(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
              className="w-full max-w-[160px] min-h-[44px] px-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm font-bold text-[#594650] tabular-nums"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#f7eaef]">
            {set.flashcardDraft ? (
              <button
                type="button"
                onClick={resumeDraft}
                className="text-sm font-bold text-[#a65f7b] hover:text-[#84455e]"
              >
                Continue saved draft →
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={startNewManualBatch}
              className="min-h-[46px] px-6 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] inline-flex items-center gap-2"
            >
              <span>Start writing cards</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- MODE: MANUAL BATCH EDITOR ---
  if (mode === 'manual-edit' && draft) {
    const completedCount = draft.cards.filter((c) => c.front.trim() && c.back.trim()).length;
    const progressPct = Math.round((completedCount / draft.batchSize) * 100);
    const activeCard = draft.cards[draft.currentIndex];

    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleSaveDraftClick}
            className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
          >
            <Save className="w-4 h-4" />
            <span>Save draft &amp; exit</span>
          </button>

          <button
            type="button"
            onClick={() => setShowOverview((v) => !v)}
            className="min-h-[40px] px-4 rounded-xl border border-[#f0dce4] bg-white text-xs font-bold text-[#84455e] hover:bg-[#fceaf0]"
          >
            {showOverview ? 'Back to card editor' : `Batch overview (${completedCount}/${draft.batchSize})`}
          </button>
        </div>

        <header className="space-y-2">
          <div className="flex items-baseline justify-between gap-4">
            <h1 className="shelly-display text-2xl sm:text-3xl font-semibold text-[#594650]">
              {showOverview ? 'Review your batch' : `Card ${draft.currentIndex + 1} of ${draft.batchSize}`}
            </h1>
            <span className="text-xs font-bold text-[#a65f7b] tabular-nums">
              {completedCount} completed · {draft.batchSize - completedCount} left
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#fceaf0] overflow-hidden">
            <div className="h-full rounded-full bg-[#e7a1b9] transition-all" style={{ width: `${progressPct}%` }} />
          </div>
        </header>

        {manualError && <NoticeBanner tone="error" message={manualError} onDismiss={() => setManualError(null)} />}

        {showOverview ? (
          <div className="shelly-card p-6 space-y-4">
            <ul className="divide-y divide-[#f7eaef]">
              {draft.cards.map((c, idx) => {
                const isDone = Boolean(c.front.trim() && c.back.trim());
                return (
                  <li key={c.id} className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#8c7380] tabular-nums">
                        Card {idx + 1} · {isDone ? 'Ready' : 'Unfinished'}
                      </p>
                      <p className="text-sm font-bold text-[#594650] truncate mt-0.5">
                        {c.front.trim() || 'No question written yet'}
                      </p>
                      <p className="text-xs text-[#8c7380] truncate">
                        {c.back.trim() || 'No answer written yet'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft({ ...draft, currentIndex: idx });
                        setShowOverview(false);
                      }}
                      className="min-h-[36px] px-3 rounded-lg border border-[#f0dce4] text-xs font-bold text-[#84455e] hover:bg-[#fceaf0] shrink-0"
                    >
                      Edit
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-[#f0dce4]">
              <button
                type="button"
                onClick={handleSaveDraftClick}
                className="min-h-[44px] px-5 rounded-xl border border-[#f0dce4] bg-white text-sm font-bold text-[#84455e]"
              >
                Save as draft
              </button>
              <button
                type="button"
                onClick={handleSaveManualBatchSubmit}
                className="min-h-[44px] px-6 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e]"
              >
                Save {completedCount} flashcards
              </button>
            </div>
          </div>
        ) : (
          <div className="shelly-card p-6 sm:p-8 space-y-5">
            <div>
              <label htmlFor="draft-front" className="block text-sm font-bold text-[#594650] mb-1.5">
                Front (Question or term)
              </label>
              <textarea
                id="draft-front"
                rows={3}
                value={activeCard.front}
                onChange={(e) => updateDraftCard(draft.currentIndex, 'front', e.target.value)}
                placeholder="Write a clear question or key term..."
                className="w-full p-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-base text-[#594650] leading-relaxed focus:border-[#e7a1b9] focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="draft-back" className="block text-sm font-bold text-[#594650] mb-1.5">
                Back (Answer)
              </label>
              <textarea
                id="draft-back"
                rows={4}
                value={activeCard.back}
                onChange={(e) => updateDraftCard(draft.currentIndex, 'back', e.target.value)}
                placeholder="Write the clear, accurate answer..."
                className="w-full p-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-base text-[#594650] leading-relaxed focus:border-[#e7a1b9] focus:bg-white"
              />
            </div>

            {/* Card Dots Strip */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {draft.cards.map((c, idx) => {
                const done = Boolean(c.front.trim() && c.back.trim());
                const current = idx === draft.currentIndex;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setDraft({ ...draft, currentIndex: idx })}
                    aria-label={`Go to card ${idx + 1}`}
                    className={`w-8 h-8 rounded-lg text-xs font-bold tabular-nums transition-colors ${
                      current
                        ? 'bg-[#a65f7b] text-white'
                        : done
                          ? 'bg-[#fceaf0] text-[#a65f7b]'
                          : 'bg-[#f8f1f4] text-[#8c7380]'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#f7eaef]">
              <button
                type="button"
                disabled={draft.currentIndex === 0}
                onClick={() => setDraft({ ...draft, currentIndex: Math.max(0, draft.currentIndex - 1) })}
                className="min-h-[44px] px-4 rounded-xl border border-[#f0dce4] bg-white text-sm font-bold text-[#84455e] disabled:opacity-40 inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>

              <div className="flex items-center gap-2.5">
                {draft.currentIndex < draft.batchSize - 1 ? (
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, currentIndex: draft.currentIndex + 1 })}
                    className="min-h-[44px] px-5 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] inline-flex items-center gap-1.5"
                  >
                    <span>Next card</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowOverview(true)}
                    className="min-h-[44px] px-5 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e]"
                  >
                    Review &amp; save batch
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- MODE: FOCUS STUDY ---
  if (mode === 'study') {
    const knownCards = studyDeck.filter((c) =>
      sessionAnswers[c.id] ? sessionAnswers[c.id] === 'known' : c.known
    );
    const learningCards = studyDeck.filter((c) =>
      sessionAnswers[c.id] ? sessionAnswers[c.id] === 'learning' : !c.known
    );
    const answeredCount = studyDeck.filter((c) => Boolean(sessionAnswers[c.id])).length;

    if (studyDeck.length === 0) {
      return (
        <div className="max-w-xl mx-auto py-10 space-y-6">
          <EmptyState
            title="No flashcards to study"
            description="Create flashcards with Shelly or add manual cards first, then come back to study."
            action={
              <button
                type="button"
                onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'hub' })}
                className="min-h-[44px] px-5 rounded-xl bg-[#a65f7b] text-white text-sm font-bold"
              >
                Create flashcards
              </button>
            }
          />
        </div>
      );
    }

    if (sessionDone) {
      const displayedResultCards = studyDeck.filter((c) => {
        const isKnown = sessionAnswers[c.id] ? sessionAnswers[c.id] === 'known' : c.known;
        if (resultFilter === 'known') return isKnown;
        if (resultFilter === 'learning') return !isKnown;
        return true;
      });

      return (
        <div className="max-w-3xl mx-auto py-6 sm:py-8 space-y-6">
          <section className="shelly-card p-7 sm:p-10 text-center space-y-4">
            <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b]">
              Session Complete
            </p>
            <h1 className="shelly-display text-3xl sm:text-4xl font-semibold text-[#594650] tabular-nums">
              {knownCards.length} / {studyDeck.length}
            </h1>
            <p className="text-sm sm:text-base text-[#8c7380]">{doneCheer}</p>

            {/* Known vs Still Learning Summary */}
            <div className="max-w-md mx-auto pt-2 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-[#c6e2ce] bg-[#eef7f1] py-3.5 px-4 text-center">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#356247]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Known
                  </span>
                  <p className="text-2xl font-extrabold text-[#284f38] tabular-nums mt-1">
                    {knownCards.length}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#efc2ce] bg-[#fff0f3] py-3.5 px-4 text-center">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#a3435c]">
                    <XCircle className="w-3.5 h-3.5" />
                    Still learning
                  </span>
                  <p className="text-2xl font-extrabold text-[#8d354c] tabular-nums mt-1">
                    {learningCards.length}
                  </p>
                </div>
              </div>
              <div
                className="h-3 w-full rounded-full bg-[#fce2e8] overflow-hidden flex"
                role="img"
                aria-label={`${knownCards.length} known and ${learningCards.length} still learning out of ${studyDeck.length}`}
              >
                <div
                  className="h-full bg-[#6cb889] transition-all duration-500"
                  style={{ width: `${studyDeck.length > 0 ? (knownCards.length / studyDeck.length) * 100 : 0}%` }}
                />
                <div
                  className="h-full bg-[#df8aa1] transition-all duration-500"
                  style={{ width: `${studyDeck.length > 0 ? (learningCards.length / studyDeck.length) * 100 : 0}%` }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
              {learningCards.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    startStudyWithIds(
                      learningCards.map((c) => c.id),
                      studyFilter,
                      false
                    )
                  }
                  className="min-h-[44px] px-5 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] inline-flex items-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Study still learning ({learningCards.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => startStudy(studyFilter, false)}
                className={`min-h-[44px] px-5 rounded-xl text-sm font-bold inline-flex items-center gap-2 ${
                  learningCards.length > 0
                    ? 'border border-[#f0dce4] bg-white text-[#84455e] hover:bg-[#fceaf0]'
                    : 'bg-[#a65f7b] text-white hover:bg-[#84455e]'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
                <span>Study again</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'collection' })}
                className="min-h-[44px] px-5 rounded-xl border border-[#f0dce4] bg-white text-sm font-bold text-[#84455e] hover:bg-[#fceaf0]"
              >
                Back to collection
              </button>
            </div>
          </section>

          {/* Filter Tabs */}
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#f7ebf0]">
            {(
              [
                { key: 'all', label: `All cards (${studyDeck.length})` },
                { key: 'known', label: `Known (${knownCards.length})` },
                { key: 'learning', label: `Still learning (${learningCards.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setResultFilter(tab.key)}
                className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold tabular-nums ${
                  resultFilter === tab.key ? 'bg-white text-[#a65f7b] shadow-xs' : 'text-[#8c7380]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {displayedResultCards.length === 0 ? (
            <div className="shelly-card p-6 text-center text-sm text-[#8c7380]">
              {resultFilter === 'known'
                ? 'No cards were marked known in this round yet.'
                : 'Amazing work—no cards left in still learning!'}
            </div>
          ) : (
            <div className="space-y-3">
              {displayedResultCards.map((c) => {
                const isKnown = sessionAnswers[c.id] ? sessionAnswers[c.id] === 'known' : c.known;
                return (
                  <article
                    key={c.id}
                    className={`shelly-card p-5 space-y-2 border-l-4 ${
                      isKnown ? 'border-l-[#6cb889]' : 'border-l-[#df8aa1]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="shelly-display text-base font-normal text-[#594650] leading-snug break-words">
                        {c.front}
                      </p>
                      {isKnown ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#eef7f1] border border-[#b7dcc3] px-2.5 py-0.5 text-xs font-bold text-[#284f38] shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Known
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#fff0f3] border border-[#efc2ce] px-2.5 py-0.5 text-xs font-bold text-[#8d354c] shrink-0">
                          <XCircle className="w-3.5 h-3.5" />
                          Still learning
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-[#6f5764] bg-[#fffafd] border border-[#f0dce4] rounded-xl p-3 leading-relaxed break-words">
                      {c.back}
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    const card = currentStudyCard!;
    const currentAnswer = sessionAnswers[card.id];
    const isCurrentAnswered = Boolean(currentAnswer);
    const progressPct = Math.round((answeredCount / Math.max(1, studyDeck.length)) * 100);

    return (
      <div className="max-w-2xl mx-auto py-4 sm:py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'collection' })}
            className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Exit study</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => startStudy(studyFilter, !shuffled)}
              className={`min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                shuffled
                  ? 'border-[#a65f7b] bg-[#fff3f6] text-[#a65f7b]'
                  : 'border-[#f0dce4] bg-white text-[#8c7380] hover:text-[#594650]'
              }`}
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>Shuffle</span>
            </button>
          </div>
        </div>

        {/* Progress */}
        <div className="space-y-2">
          <div className="flex items-baseline justify-between text-xs font-bold text-[#8c7380] tabular-nums">
            <span>
              Card {safeStudyIndex + 1} of {studyDeck.length}
              <span aria-hidden="true"> · </span>
              {card.source === 'ai' ? 'AI-generated' : 'Manual'}
            </span>
            <span className="text-[#a65f7b]">
              {answeredCount}/{studyDeck.length} answered
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#fceaf0] overflow-hidden">
            <div className="h-full rounded-full bg-[#e7a1b9] transition-all" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        {studyNotice && (
          <NoticeBanner tone="error" message={studyNotice} onDismiss={() => setStudyNotice(null)} />
        )}

        {/* 3D Flip Card with Swipe Left / Right */}
        <div className="flashcard-perspective relative select-none">
          {/* Swipe indicator badges */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-4 left-4 z-20 rounded-full border-2 border-[#6cb889] bg-[#eef7f1]/95 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-[#284f38] shadow-xs transition-opacity"
            style={{ opacity: dragOffset > 20 ? Math.min(1, (dragOffset - 20) / 65) : 0 }}
          >
            I know this ✓
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-4 right-4 z-20 rounded-full border-2 border-[#df8aa1] bg-[#fff0f3]/95 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-[#8d354c] shadow-xs transition-opacity"
            style={{ opacity: dragOffset < -20 ? Math.min(1, (-dragOffset - 20) / 65) : 0 }}
          >
            Still learning
          </div>

          <div
            style={{
              touchAction: 'pan-y',
              transform: `translateX(${dragOffset}px) rotate(${dragOffset * 0.04}deg)`,
              transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              didSwipeRef.current = false;
              dragStartRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
              setIsDragging(true);
            }}
            onPointerMove={(e) => {
              const start = dragStartRef.current;
              if (!start || start.pointerId !== e.pointerId) return;
              const dx = e.clientX - start.x;
              const dy = e.clientY - start.y;
              if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) {
                didSwipeRef.current = true;
                try {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }
                } catch {
                  // Ignore if pointer capture unsupported
                }
                setDragOffset(Math.max(-220, Math.min(220, dx)));
              }
            }}
            onPointerUp={(e) => {
              const start = dragStartRef.current;
              if (!start || start.pointerId !== e.pointerId) return;
              const dx = e.clientX - start.x;
              dragStartRef.current = null;
              setIsDragging(false);
              setDragOffset(0);

              if (dx >= 80) {
                didSwipeRef.current = true;
                answerCurrentCard(true);
              } else if (dx <= -80) {
                didSwipeRef.current = true;
                answerCurrentCard(false);
              }
            }}
            onPointerCancel={() => {
              dragStartRef.current = null;
              setIsDragging(false);
              setDragOffset(0);
            }}
          >
            <button
              type="button"
              onClick={() => {
                if (didSwipeRef.current) {
                  didSwipeRef.current = false;
                  return;
                }
                playSoftChime('flip', soundEnabled);
                setFlipped((f) => !f);
              }}
              aria-label={flipped ? 'Show question' : 'Flip card to show answer'}
              className="w-full text-left block cursor-grab active:cursor-grabbing"
            >
              <div className={`flashcard-inner ${flipped ? 'is-flipped' : ''}`}>
                <div className="flashcard-face shelly-card p-7 sm:p-10 flex flex-col items-center justify-center text-center">
                  <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b] mb-4">
                    Question
                  </span>
                  <p className="shelly-display text-xl sm:text-2xl font-normal text-[#594650] leading-relaxed max-w-xl break-words">
                    {card.front}
                  </p>
                  <span className="mt-6 text-xs font-bold text-[#8c7380]">
                    Tap to flip · Swipe left (still learning) or right (I know this)
                  </span>
                </div>
                <div className="flashcard-face flashcard-back shelly-card bg-[#fffafd] border-[#e7c5d2] p-7 sm:p-10 flex flex-col items-center justify-center text-center">
                  <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b] mb-4">
                    Answer
                  </span>
                  <p className="text-base sm:text-lg text-[#594650] leading-relaxed max-w-xl break-words">
                    {card.back}
                  </p>
                  <span className="mt-6 text-xs font-bold text-[#8c7380]">
                    Tap to flip back · Swipe left or right to answer
                  </span>
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Self-check buttons */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => answerCurrentCard(false)}
            className={`min-h-[48px] rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
              currentAnswer === 'learning'
                ? 'border-[#d67b95] bg-[#fce2e8] text-[#7c2940] ring-2 ring-[#df8aa1]/40'
                : 'border-[#efc2ce] bg-[#fff0f3] text-[#8d354c] hover:bg-[#fce2e8]'
            }`}
          >
            Still learning
          </button>
          <button
            type="button"
            onClick={() => answerCurrentCard(true)}
            className={`min-h-[48px] rounded-xl border text-sm font-bold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              currentAnswer === 'known'
                ? 'border-[#6cb889] bg-[#ddf1e3] text-[#1f422d] ring-2 ring-[#6cb889]/40'
                : 'border-[#c6e2ce] bg-[#eef7f1] text-[#356247] hover:bg-[#e1f1e6]'
            }`}
          >
            <Check className="w-4 h-4" />
            <span>I know this</span>
          </button>
        </div>

        <p className="text-center text-xs font-bold text-[#a65f7b]">{cheer}</p>

        {/* Nav arrows */}
        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between">
            <button
              type="button"
              disabled={safeStudyIndex === 0}
              onClick={() => {
                setStudyNotice(null);
                setStudyIndex((i) => Math.max(0, i - 1));
                setFlipped(false);
              }}
              className="min-h-[42px] px-4 rounded-xl border border-[#f0dce4] bg-white text-sm font-bold text-[#84455e] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={!isCurrentAnswered}
              title={!isCurrentAnswered ? 'Choose Still learning or I know this to continue' : undefined}
              onClick={() => {
                if (!isCurrentAnswered) {
                  setStudyNotice('Choose "Still learning" or "I know this" before moving on.');
                  return;
                }
                setStudyNotice(null);
                if (safeStudyIndex < studyDeck.length - 1) {
                  setStudyIndex(safeStudyIndex + 1);
                  setFlipped(false);
                } else {
                  completeSessionIfAllAnswered(sessionAnswers);
                }
              }}
              className="min-h-[42px] px-4 rounded-xl border border-[#f0dce4] bg-white text-sm font-bold text-[#84455e] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
            >
              <span>{safeStudyIndex < studyDeck.length - 1 ? 'Next' : 'Finish'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
          {!isCurrentAnswered && (
            <p className="text-right text-xs font-semibold text-[#9b8490]">
              Choose &ldquo;Still learning&rdquo; or &ldquo;I know this&rdquo; to continue.
            </p>
          )}
        </div>
      </div>
    );
  }

  // --- MODE: COMBINED COLLECTION ---
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'study-set', id: set.id })}
          className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to {set.title}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'hub' })}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl border border-[#f0dce4] bg-white text-xs font-bold text-[#84455e] hover:bg-[#fceaf0]"
          >
            <Plus className="w-4 h-4" />
            <span>Add or regenerate</span>
          </button>
          {filteredCards.length > 0 && (
            <button
              type="button"
              onClick={() => startStudy(filter, false)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-xl bg-[#a65f7b] text-white text-xs font-bold hover:bg-[#84455e]"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Study {filter === 'all' ? 'all' : filter} ({filteredCards.length})</span>
            </button>
          )}
        </div>
      </div>

      <header className="space-y-1">
        <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b]">
          Flashcards
        </p>
        <h1 className="shelly-display text-3xl sm:text-4xl font-semibold text-[#594650]">
          {set.title}
        </h1>
        <p className="text-xs text-[#8c7380] tabular-nums">
          {set.flashcards.length} total · {aiCountInSet} AI-generated · {manualCountInSet} manual
        </p>
      </header>

      {collectionNotice && (
        <NoticeBanner tone="success" message={collectionNotice} onDismiss={() => setCollectionNotice(null)} />
      )}
      {set.flashcardNote && !collectionNotice && (
        <NoticeBanner tone="info" message={set.flashcardNote} />
      )}

      {/* Segmented Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#f7ebf0]">
          {(
            [
              { key: 'all', label: `All (${set.flashcards.length})` },
              { key: 'ai', label: `AI-generated (${aiCountInSet})` },
              { key: 'manual', label: `Manual (${manualCountInSet})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap tabular-nums ${
                filter === tab.key
                  ? 'bg-white text-[#a65f7b] shadow-xs'
                  : 'text-[#8c7380] hover:text-[#594650]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {set.flashcardDraft && (
          <button
            type="button"
            onClick={resumeDraft}
            className="text-xs font-bold text-[#a65f7b] underline underline-offset-4 hover:text-[#84455e]"
          >
            Resume unfinished draft
          </button>
        )}
      </div>

      {filteredCards.length === 0 ? (
        <EmptyState
          showDeskArt
          title={set.flashcards.length === 0 ? 'No flashcards yet' : `No ${filter} flashcards yet`}
          description={
            set.flashcards.length === 0
              ? 'Generate a deck with Shelly or write your own manual cards to get started.'
              : 'Try another filter tab or add more cards to this collection.'
          }
          action={
            <button
              type="button"
              onClick={() => onNavigate({ page: 'flashcards', id: set.id, mode: 'hub' })}
              className="min-h-[44px] px-6 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] inline-flex items-center gap-2"
            >
              <Layers className="w-4 h-4" />
              <span>Create flashcards</span>
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredCards.map((card) => {
            const isEditing = editingCard?.id === card.id;
            return (
              <article key={card.id} className="shelly-card p-5 flex flex-col justify-between gap-4">
                {isEditing ? (
                  <div className="space-y-3">
                    <textarea
                      rows={2}
                      value={editFront}
                      onChange={(e) => setEditFront(e.target.value)}
                      className="w-full p-3 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm text-[#594650]"
                    />
                    <textarea
                      rows={3}
                      value={editBack}
                      onChange={(e) => setEditBack(e.target.value)}
                      className="w-full p-3 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm text-[#594650]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingCard(null)}
                        className="px-3 py-1.5 rounded-lg border border-[#f0dce4] text-xs font-bold text-[#84455e]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!editFront.trim() || !editBack.trim()) return;
                          onUpdateFlashcard(set.id, card.id, editFront.trim(), editBack.trim());
                          setEditingCard(null);
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-[#a65f7b] text-white text-xs font-bold"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2.5">
                      <p className="text-[11px] font-bold text-[#a65f7b]">
                        {card.source === 'ai' ? 'AI-generated' : 'Manual'}
                        <span aria-hidden="true"> · </span>
                        <span className={card.known ? 'text-[#356247]' : 'text-[#8c7380]'}>
                          {card.known ? 'Known' : card.reviewed ? 'Reviewed' : 'Not studied yet'}
                        </span>
                      </p>
                      <h3 className="text-sm font-normal text-[#594650] leading-snug break-words">
                        {card.front}
                      </h3>
                      <p className="text-sm text-[#8c7380] leading-relaxed break-words">
                        {card.back}
                      </p>
                    </div>
                    <div className="flex items-center justify-end gap-1 pt-2 border-t border-[#f7eaef]">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCard(card);
                          setEditFront(card.front);
                          setEditBack(card.back);
                        }}
                        aria-label="Edit flashcard"
                        className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#8c7380] hover:bg-[#fceaf0] hover:text-[#a65f7b]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(card)}
                        aria-label="Delete flashcard"
                        className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#8c7380] hover:bg-[#fff0f3] hover:text-[#a3435c]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this flashcard?"
        message="This card will be permanently removed from your collection and future study sessions."
        confirmLabel="Delete card"
        onConfirm={() => {
          if (deleteTarget) onDeleteFlashcard(set.id, deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

// Re-export helper so TypeScript sees clean usage across future extensions
export { normalizeMatchKey };
