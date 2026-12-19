import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  History,
  Play,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { AppRoute, QuizAttempt, QuizQuestion, QuizType, StudySet } from '../types/shelly';
import { createId, formatRelativeDate, getSetSources, pickCheer } from '../lib/storage';
import { playSoftChime } from '../lib/sound';
import { EmptyState, GeneratingState, NoticeBanner } from '../components/ShellyPrimitives';

interface QuizPageProps {
  set: StudySet;
  mode: 'setup' | 'generating' | 'play' | 'results' | 'history';
  soundEnabled: boolean;
  onNavigate: (route: AppRoute) => void;
  onSaveQuizQuestions: (setId: string, questions: QuizQuestion[], partialNote: string | null) => void;
  onSaveQuizAttempt: (setId: string, attempt: QuizAttempt) => void;
}

const QUIZ_TYPES: Array<{ value: QuizType; label: string; desc: string }> = [
  { value: 'multiple_choice', label: 'Multiple Choice', desc: 'Four options per question.' },
  { value: 'true_false', label: 'True / False', desc: 'Quick concept verification.' },
  { value: 'mixed', label: 'Mixed', desc: 'Both question formats combined.' },
];

export function QuizPage({
  set,
  mode,
  soundEnabled,
  onNavigate,
  onSaveQuizQuestions,
  onSaveQuizAttempt,
}: QuizPageProps) {
  const sources = getSetSources(set);
  const [quizType, setQuizType] = useState<QuizType>('multiple_choice');
  const [count, setCount] = useState(10);
  const [customInstructions, setCustomInstructions] = useState('');
  const [genError, setGenError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // Active play state
  const [activeQuestions, setActiveQuestions] = useState<QuizQuestion[]>(set.questions);
  const [qIndex, setQIndex] = useState(0);
  const [selections, setSelections] = useState<Record<string, number>>({});
  const [playError, setPlayError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [motivationPop, setMotivationPop] = useState<{
    text: string;
    tone: 'correct' | 'wrong';
    key: number;
  } | null>(null);
  const streakRef = useRef(0);

  useEffect(() => {
    if (!motivationPop) return;
    const timer = window.setTimeout(() => setMotivationPop(null), 3000);
    return () => window.clearTimeout(timer);
  }, [motivationPop]);

  // Results state
  const [latestAttempt, setLatestAttempt] = useState<QuizAttempt | null>(
    set.quizAttempts[set.quizAttempts.length - 1] ?? null
  );
  const [reviewOnlyMissed, setReviewOnlyMissed] = useState(false);

  // Keep attempt & active questions aligned if the user switches study sets
  useEffect(() => {
    setLatestAttempt(set.quizAttempts[set.quizAttempts.length - 1] ?? null);
    setActiveQuestions(set.questions);
    setQIndex(0);
    setSelections({});
    setMotivationPop(null);
    setReviewOnlyMissed(false);
    streakRef.current = 0;
  }, [set.id]);

  const activeAttempt =
    latestAttempt && latestAttempt.studySetId === set.id
      ? latestAttempt
      : (set.quizAttempts[set.quizAttempts.length - 1] ?? null);

  const resultCheer = useMemo(() => {
    if (!activeAttempt) return '';
    return activeAttempt.percent >= 70 ? pickCheer('done') : pickCheer('wrong');
  }, [activeAttempt?.id]);

  const startPlayWithQuestions = (questions: QuizQuestion[]) => {
    setActiveQuestions(questions);
    setQIndex(0);
    setSelections({});
    setPlayError(null);
    setSubmitting(false);
    setMotivationPop(null);
    setReviewOnlyMissed(false);
    streakRef.current = 0;
    onNavigate({ page: 'quiz', id: set.id, mode: 'play' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const runGenerate = async () => {
    if (inFlightRef.current) return;
    if (sources.length === 0) {
      setGenError('Add at least one study file or pasted notes before building a quiz.');
      onNavigate({ page: 'quiz', id: set.id, mode: 'setup' });
      return;
    }

    inFlightRef.current = true;
    setGenError(null);
    onNavigate({ page: 'quiz', id: set.id, mode: 'generating' });

    try {
      const res = await fetch('/api/ai/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sources,
          count: Math.max(1, Math.min(50, count)),
          type: quizType,
          customInstructions,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate a quiz right now.');
      }
      const mapped: QuizQuestion[] = (data.questions ?? []).map((q: Omit<QuizQuestion, 'id' | 'missed' | 'timesCorrect' | 'timesMissed'>) => ({
        id: createId('q'),
        question: q.question,
        type: q.type,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        missed: false,
        timesCorrect: 0,
        timesMissed: 0,
      }));
      onSaveQuizQuestions(set.id, mapped, data.partialNote ?? null);
      startPlayWithQuestions(mapped);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Something went wrong while building your quiz.');
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleSubmitQuiz = () => {
    if (submitting) return;
    const firstUnansweredIdx = activeQuestions.findIndex((q) => selections[q.id] === undefined);
    if (firstUnansweredIdx !== -1) {
      const unansweredCount = activeQuestions.filter((q) => selections[q.id] === undefined).length;
      setQIndex(firstUnansweredIdx);
      setPlayError(
        `Please answer all questions before submitting (${unansweredCount} left). Jumped to question ${firstUnansweredIdx + 1}.`
      );
      return;
    }
    setSubmitting(true);
    setMotivationPop(null);
    const answers = activeQuestions.map((q) => {
      const selectedIndex = selections[q.id];
      const isCorrect = selectedIndex === q.correctIndex;
      return {
        questionId: q.id,
        question: q.question,
        options: q.options,
        selectedIndex,
        correctIndex: q.correctIndex,
        isCorrect,
        explanation: q.explanation,
      };
    });
    const score = answers.filter((a) => a.isCorrect).length;
    const total = answers.length;
    const percent = Math.round((score / Math.max(1, total)) * 100);

    const attempt: QuizAttempt = {
      id: createId('qa'),
      studySetId: set.id,
      quizType,
      score,
      total,
      percent,
      answers,
      createdAt: new Date().toISOString(),
    };

    onSaveQuizAttempt(set.id, attempt);
    setLatestAttempt(attempt);
    setReviewOnlyMissed(false);
    playSoftChime(percent >= 70 ? 'complete' : 'gentle', soundEnabled);
    onNavigate({ page: 'quiz', id: set.id, mode: 'results' });
    setSubmitting(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // --- GENERATING ---
  if (mode === 'generating') {
    return (
      <GeneratingState
        title="Preparing your quiz"
        subtitle={`Shelly is writing up to ${count} ${quizType.replace('_', ' ')} questions from your study materials.`}
        previewKind="quiz"
        steps={[
          'Reviewing your study materials for testable concepts',
          'Writing questions with realistic choices',
          'Verifying every correct answer',
          'Adding clear explanations for each question',
        ]}
        error={genError}
        onRetry={runGenerate}
        onCancel={() => {
          setGenError(null);
          onNavigate({ page: 'quiz', id: set.id, mode: 'setup' });
        }}
      />
    );
  }

  // --- PLAY ---
  if (mode === 'play') {
    const questions = activeQuestions.length > 0 ? activeQuestions : set.questions;
    if (questions.length === 0) {
      return (
        <div className="max-w-xl mx-auto py-10">
          <EmptyState
            title="No quiz questions yet"
            description="Generate a quiz from your study materials to start practicing."
            action={
              <button
                type="button"
                onClick={() => onNavigate({ page: 'quiz', id: set.id, mode: 'setup' })}
                className="min-h-[44px] px-5 rounded-xl bg-[#a65f7b] text-white text-sm font-bold"
              >
                Go to quiz setup
              </button>
            }
          />
        </div>
      );
    }

    const safeQIndex = Math.min(qIndex, questions.length - 1);
    const q = questions[safeQIndex];
    const answeredCount = questions.filter((item) => selections[item.id] !== undefined).length;
    const correctSoFar = questions.filter(
      (item) => selections[item.id] !== undefined && selections[item.id] === item.correctIndex
    ).length;
    const progressPct = Math.round((answeredCount / questions.length) * 100);
    const chosenIndex = selections[q.id];
    const isAnswered = chosenIndex !== undefined;
    const isCorrectChoice = isAnswered && chosenIndex === q.correctIndex;

    const handleSelectOption = (idx: number) => {
      if (isAnswered) return; // Lock answer once revealed so feedback stays honest
      setSelections((prev) => ({ ...prev, [q.id]: idx }));
      setPlayError(null);
      if (idx === q.correctIndex) {
        streakRef.current += 1;
        playSoftChime('correct', soundEnabled);
        const cheerBucket = streakRef.current >= 3 ? 'streak' : 'correct';
        setMotivationPop({ text: pickCheer(cheerBucket), tone: 'correct', key: Date.now() });
      } else {
        streakRef.current = 0;
        playSoftChime('wrong', soundEnabled);
        setMotivationPop({ text: pickCheer('wrong'), tone: 'wrong', key: Date.now() });
      }
    };

    return (
      <div className="max-w-2xl mx-auto py-4 sm:py-8 space-y-6">
        {motivationPop && (
          <div
            key={motivationPop.key}
            role="status"
            aria-live="polite"
            className="fixed top-20 left-1/2 -translate-x-1/2 z-40 px-4 max-w-[calc(100vw-2rem)] pointer-events-auto"
          >
            <button
              type="button"
              onClick={() => setMotivationPop(null)}
              className={`shelly-pop-in flex items-center gap-2.5 rounded-full border px-5 py-2.5 text-sm font-bold shadow-[0_10px_28px_rgba(89,70,80,0.14)] backdrop-blur-xs cursor-pointer ${
                motivationPop.tone === 'correct'
                  ? 'bg-[#eef7f1]/95 border-[#9ed1b0] text-[#284f38]'
                  : 'bg-[#fff0f3]/95 border-[#ebb5c5] text-[#8d354c]'
              }`}
            >
              <span aria-hidden="true">{motivationPop.tone === 'correct' ? '✿' : '♡'}</span>
              <span>{motivationPop.text}</span>
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setMotivationPop(null);
              onNavigate({ page: 'quiz', id: set.id, mode: 'setup' });
            }}
            className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Exit quiz</span>
          </button>
          <span className="text-xs font-bold text-[#8c7380] tabular-nums">
            {answeredCount} of {questions.length} answered
            {answeredCount > 0 && (
              <span className="text-[#356247] ml-1.5">· {correctSoFar} right</span>
            )}
          </span>
        </div>

        <div className="h-2 rounded-full bg-[#fceaf0] overflow-hidden">
          <div className="h-full rounded-full bg-[#e7a1b9] transition-all duration-300" style={{ width: `${progressPct}%` }} />
        </div>

        {playError && <NoticeBanner tone="error" message={playError} onDismiss={() => setPlayError(null)} />}

        <section className="shelly-card p-6 sm:p-8 space-y-6">
          <div>
            <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b] mb-2 tabular-nums">
              Question {safeQIndex + 1} of {questions.length} · {q.type === 'true_false' ? 'True / False' : 'Multiple Choice'}
            </p>
            <h1 className="shelly-display text-xl sm:text-2xl font-normal text-[#594650] leading-snug">
              {q.question}
            </h1>
          </div>

          <div className="space-y-3">
            {q.options.map((opt, idx) => {
              const selected = chosenIndex === idx;
              const isRightOption = idx === q.correctIndex;
              const letter = String.fromCharCode(65 + idx);

              let optionStyle =
                'border-[#f0dce4] bg-[#fffdfb] text-[#594650] hover:border-[#e7a1b9] cursor-pointer';
              let badgeStyle = 'bg-[#fceaf0] text-[#a65f7b]';

              if (isAnswered) {
                if (isRightOption) {
                  optionStyle = 'border-[#86c59d] bg-[#eef7f1] text-[#284f38] cursor-default';
                  badgeStyle = 'bg-[#356247] text-white';
                } else if (selected && !isRightOption) {
                  optionStyle = 'border-[#e29bb0] bg-[#fff0f3] text-[#8d354c] cursor-default';
                  badgeStyle = 'bg-[#a3435c] text-white';
                } else {
                  optionStyle = 'border-[#f3e6ec] bg-[#fffdfb] text-[#9b8490] opacity-75 cursor-default';
                  badgeStyle = 'bg-[#f4e9ee] text-[#9b8490]';
                }
              }

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => handleSelectOption(idx)}
                  className={`w-full min-h-[52px] px-4 py-3 rounded-2xl border text-left transition-all flex items-center justify-between gap-3 ${optionStyle}`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-lg text-xs font-extrabold flex items-center justify-center shrink-0 transition-colors ${badgeStyle}`}
                    >
                      {q.type === 'true_false' ? (idx === 0 ? 'T' : 'F') : letter}
                    </span>
                    <span className="text-sm sm:text-base font-semibold leading-snug break-words">{opt}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Instant Answer Explanation */}
          {isAnswered && (
            <div
              role="status"
              aria-live="polite"
              className={`shelly-pop-in rounded-2xl border p-4 sm:p-5 ${
                isCorrectChoice
                  ? 'bg-[#eef7f1] border-[#b7dcc3] text-[#284f38]'
                  : 'bg-[#fff0f3] border-[#efc2ce] text-[#8d354c]'
              }`}
            >
              <p className="text-sm leading-relaxed text-[#4f3d46]">
                <strong
                  className={`font-extrabold tracking-wide ${
                    isCorrectChoice ? 'text-[#284f38]' : 'text-[#8d354c]'
                  }`}
                >
                  WHY:{' '}
                </strong>
                {q.explanation}
              </p>
            </div>
          )}

          <div className="space-y-2.5 pt-4 border-t border-[#f7eaef]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={safeQIndex === 0}
                onClick={() => {
                  setPlayError(null);
                  setQIndex((i) => Math.max(0, i - 1));
                }}
                className="min-h-[44px] px-4 rounded-xl border border-[#f0dce4] bg-white text-sm font-bold text-[#84455e] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>

              {safeQIndex < questions.length - 1 ? (
                <button
                  type="button"
                  disabled={!isAnswered}
                  title={!isAnswered ? 'Choose an answer to continue' : undefined}
                  onClick={() => {
                    if (!isAnswered) {
                      setPlayError('Please select an answer before moving to the next question.');
                      return;
                    }
                    setPlayError(null);
                    setQIndex((i) => Math.min(questions.length - 1, i + 1));
                  }}
                  className="min-h-[44px] px-5 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  <span>Next</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting || !isAnswered}
                  title={!isAnswered ? 'Choose an answer to submit' : undefined}
                  onClick={() => {
                    if (!isAnswered) {
                      setPlayError('Please select an answer before submitting your quiz.');
                      return;
                    }
                    handleSubmitQuiz();
                  }}
                  className="min-h-[44px] px-6 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Submit quiz
                </button>
              )}
            </div>
            {!isAnswered && (
              <p className="text-right text-xs font-semibold text-[#9b8490]">
                Choose an answer to continue.
              </p>
            )}
          </div>
        </section>
      </div>
    );
  }

  // --- RESULTS ---
  if (mode === 'results' && activeAttempt) {
    const indexedAnswers = activeAttempt.answers.map((a, i) => ({
      ...a,
      originalNumber: i + 1,
    }));
    const displayed = reviewOnlyMissed
      ? indexedAnswers.filter((a) => !a.isCorrect)
      : indexedAnswers;
    const missedCount = indexedAnswers.filter((a) => !a.isCorrect).length;

    const jumpToResultQuestion = (num: number, isCorrect: boolean) => {
      if (reviewOnlyMissed && isCorrect) {
        setReviewOnlyMissed(false);
        window.setTimeout(() => {
          document.getElementById(`result-q-${num}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 40);
      } else {
        document.getElementById(`result-q-${num}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };

    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'study-set', id: set.id })}
          className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to {set.title}</span>
        </button>

        <section className="shelly-card p-7 sm:p-9 text-center space-y-4">
          <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b]">
            Quiz Results
          </p>
          <h1 className="shelly-display text-4xl sm:text-5xl font-semibold text-[#594650] tabular-nums">
            {activeAttempt.score} / {activeAttempt.total} ({activeAttempt.percent}%)
          </h1>
          <p className="text-sm sm:text-base text-[#8c7380]">{resultCheer}</p>

          {/* Correct / Wrong Progress Breakdown */}
          <div className="max-w-md mx-auto pt-2 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-[#c6e2ce] bg-[#eef7f1] py-3.5 px-4 text-center">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#356247]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Correct
                </span>
                <p className="text-2xl font-extrabold text-[#284f38] tabular-nums mt-1">
                  {activeAttempt.score}
                </p>
              </div>
              <div className="rounded-2xl border border-[#efc2ce] bg-[#fff0f3] py-3.5 px-4 text-center">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#a3435c]">
                  <XCircle className="w-3.5 h-3.5" />
                  Wrong
                </span>
                <p className="text-2xl font-extrabold text-[#8d354c] tabular-nums mt-1">
                  {missedCount}
                </p>
              </div>
            </div>
            <div
              className="h-3 w-full rounded-full bg-[#fce2e8] overflow-hidden flex"
              role="img"
              aria-label={`${activeAttempt.score} correct and ${missedCount} wrong out of ${activeAttempt.total}`}
            >
              <div
                className="h-full bg-[#6cb889] transition-all duration-500"
                style={{ width: `${activeAttempt.total > 0 ? (activeAttempt.score / activeAttempt.total) * 100 : 0}%` }}
              />
              <div
                className="h-full bg-[#df8aa1] transition-all duration-500"
                style={{ width: `${activeAttempt.total > 0 ? (missedCount / activeAttempt.total) * 100 : 0}%` }}
              />
            </div>

            {/* Clickable question-number breakdown */}
            <div className="pt-2 space-y-2">
              <p className="text-[11px] font-bold tracking-[0.12em] uppercase text-[#8c7380]">
                Tap a number to jump to its review
              </p>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {indexedAnswers.map((a) => (
                  <button
                    key={`${a.questionId}-${a.originalNumber}`}
                    type="button"
                    onClick={() => jumpToResultQuestion(a.originalNumber, a.isCorrect)}
                    title={`Question ${a.originalNumber}: ${a.isCorrect ? 'Correct' : 'Wrong'}`}
                    aria-label={`Jump to question ${a.originalNumber}, ${a.isCorrect ? 'correct' : 'wrong'}`}
                    className={`min-w-[36px] h-9 px-2 rounded-lg border text-xs font-extrabold tabular-nums transition-transform hover:-translate-y-0.5 cursor-pointer ${
                      a.isCorrect
                        ? 'bg-[#eef7f1] border-[#86c59d] text-[#284f38]'
                        : 'bg-[#fff0f3] border-[#e29bb0] text-[#8d354c]'
                    }`}
                  >
                    {a.originalNumber}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-3">
            <button
              type="button"
              onClick={() => startPlayWithQuestions(set.questions.length > 0 ? set.questions : activeQuestions)}
              className="min-h-[44px] px-5 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] inline-flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Retake quiz</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'quiz', id: set.id, mode: 'setup' })}
              className="min-h-[44px] px-5 rounded-xl border border-[#f0dce4] bg-white text-sm font-bold text-[#84455e] hover:bg-[#fceaf0]"
            >
              New quiz
            </button>
          </div>
        </section>

        {missedCount > 0 && (
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#f7ebf0]">
            <button
              type="button"
              onClick={() => setReviewOnlyMissed(false)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold ${
                !reviewOnlyMissed ? 'bg-white text-[#a65f7b] shadow-xs' : 'text-[#8c7380]'
              }`}
            >
              All questions ({activeAttempt.total})
            </button>
            <button
              type="button"
              onClick={() => setReviewOnlyMissed(true)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold ${
                reviewOnlyMissed ? 'bg-white text-[#a65f7b] shadow-xs' : 'text-[#8c7380]'
              }`}
            >
              Wrong only ({missedCount})
            </button>
          </div>
        )}

        <div className="space-y-4">
          {displayed.map((a) => {
            const userAnswer = a.options[a.selectedIndex] ?? 'No answer';
            const rightAnswer = a.options[a.correctIndex] ?? '—';
            return (
              <article
                id={`result-q-${a.originalNumber}`}
                key={`${a.questionId}-${a.originalNumber}`}
                className={`shelly-card p-5 sm:p-6 space-y-3 border-l-4 ${
                  a.isCorrect ? 'border-l-[#6cb889]' : 'border-l-[#df8aa1]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.08em] tabular-nums ${
                      a.isCorrect ? 'text-[#284f38]' : 'text-[#8d354c]'
                    }`}
                  >
                    Question {a.originalNumber}
                  </span>
                  {a.isCorrect ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#eef7f1] border border-[#b7dcc3] px-2.5 py-0.5 text-xs font-bold text-[#284f38] shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Correct
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#fff0f3] border border-[#efc2ce] px-2.5 py-0.5 text-xs font-bold text-[#8d354c] shrink-0">
                      <XCircle className="w-3.5 h-3.5" />
                      Wrong
                    </span>
                  )}
                </div>

                <p className="shelly-display text-base sm:text-lg font-normal text-[#594650] leading-snug">
                  {a.question}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                      a.isCorrect
                        ? 'bg-[#eef7f1] border-[#b7dcc3] text-[#284f38]'
                        : 'bg-[#fff0f3] border-[#efc2ce] text-[#8d354c]'
                    }`}
                  >
                    <p className="font-bold uppercase tracking-[0.08em] text-[10px] opacity-80">
                      Your answer
                    </p>
                    <p className="text-sm font-semibold mt-0.5 break-words">{userAnswer}</p>
                  </div>
                  {!a.isCorrect && (
                    <div className="rounded-xl border bg-[#eef7f1] border-[#b7dcc3] text-[#284f38] px-3.5 py-2.5 text-xs leading-relaxed">
                      <p className="font-bold uppercase tracking-[0.08em] text-[10px] opacity-80">
                        Correct answer
                      </p>
                      <p className="text-sm font-semibold mt-0.5 break-words">{rightAnswer}</p>
                    </div>
                  )}
                </div>

                <p className="text-sm text-[#4f3d46] bg-[#fffafd] border border-[#f0dce4] rounded-xl p-3.5 leading-relaxed">
                  <strong className="font-extrabold text-[#a65f7b]">WHY: </strong>
                  {a.explanation}
                </p>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  // --- HISTORY ---
  if (mode === 'history') {
    const attempts = [...set.quizAttempts].reverse();
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'quiz', id: set.id, mode: 'setup' })}
          className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to quiz setup</span>
        </button>
        <h1 className="shelly-display text-3xl font-semibold text-[#594650]">Quiz history</h1>
        {attempts.length === 0 ? (
          <EmptyState
            title="No quiz attempts yet"
            description="Take a quiz to start tracking your accuracy over time."
          />
        ) : (
          <div className="shelly-card divide-y divide-[#f7eaef]">
            {attempts.map((a) => (
              <div key={a.id} className="p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-extrabold text-[#594650] tabular-nums">
                    {a.score} / {a.total} ({a.percent}%)
                  </p>
                  <p className="text-xs text-[#8c7380]">
                    {a.quizType.replace('_', ' ')} · {formatRelativeDate(a.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLatestAttempt(a);
                    setReviewOnlyMissed(false);
                    onNavigate({ page: 'quiz', id: set.id, mode: 'results' });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="min-h-[38px] px-4 rounded-xl border border-[#f0dce4] text-xs font-bold text-[#84455e] hover:bg-[#fceaf0]"
                >
                  Review answers
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // --- SETUP ---
  const missedQuestions = set.questions.filter((q) => q.missed);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'study-set', id: set.id })}
          className="inline-flex items-center gap-2 text-sm font-bold text-[#a65f7b] hover:text-[#84455e] min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to {set.title}</span>
        </button>

        {set.quizAttempts.length > 0 && (
          <button
            type="button"
            onClick={() => onNavigate({ page: 'quiz', id: set.id, mode: 'history' })}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-[#f0dce4] bg-white text-xs font-bold text-[#84455e] hover:bg-[#fceaf0]"
          >
            <History className="w-3.5 h-3.5" />
            <span>History ({set.quizAttempts.length})</span>
          </button>
        )}
      </div>

      <header className="space-y-2">
        <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b]">Quizzes</p>
        <h1 className="shelly-display text-3xl sm:text-4xl font-semibold text-[#594650]">
          Build a practice quiz
        </h1>
        <p className="text-sm text-[#8c7380] leading-relaxed">
          Every question and explanation comes strictly from your uploaded materials for <strong>{set.title}</strong>.
        </p>
      </header>

      {genError && <NoticeBanner tone="error" message={genError} onDismiss={() => setGenError(null)} />}
      {set.quizNote && <NoticeBanner tone="info" message={set.quizNote} />}

      {set.questions.length > 0 && (
        <section className="shelly-card-soft p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-extrabold text-[#594650]">
              Saved quiz ready ({set.questions.length} questions)
            </p>
            <p className="text-xs text-[#8c7380] tabular-nums">
              {missedQuestions.length > 0
                ? `${missedQuestions.length} missed ${missedQuestions.length === 1 ? 'question' : 'questions'} to revisit`
                : 'Jump right back in without regenerating.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {missedQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => startPlayWithQuestions(missedQuestions)}
                className="min-h-[40px] px-4 rounded-xl border border-[#f0dce4] bg-white text-xs font-bold text-[#84455e] hover:bg-[#fceaf0]"
              >
                Practice missed ({missedQuestions.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => startPlayWithQuestions(set.questions)}
              className="min-h-[40px] px-4 rounded-xl bg-[#e7a1b9] text-white text-xs font-bold hover:bg-[#a65f7b] inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Take saved quiz</span>
            </button>
          </div>
        </section>
      )}

      <div className="shelly-card p-6 space-y-6">
        <div>
          <h2 className="text-sm font-extrabold text-[#594650] mb-3">Question type</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {QUIZ_TYPES.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setQuizType(t.value)}
                className={`p-4 rounded-2xl border text-left transition-all ${
                  quizType === t.value
                    ? 'border-[#a65f7b] bg-[#fff3f6]'
                    : 'border-[#f0dce4] bg-[#fffdfb] hover:border-[#e7a1b9]'
                }`}
              >
                <p className="text-sm font-extrabold text-[#594650]">{t.label}</p>
                <p className="text-xs text-[#8c7380] mt-1">{t.desc}</p>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="quiz-count" className="block text-sm font-extrabold text-[#594650] mb-2">
            Number of questions (1–50)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {[5, 10, 15, 20].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setCount(n)}
                className={`min-h-[42px] px-4 rounded-xl border text-sm font-bold tabular-nums ${
                  count === n
                    ? 'border-[#a65f7b] bg-[#fff3f6] text-[#a65f7b]'
                    : 'border-[#f0dce4] bg-white text-[#594650] hover:border-[#e7a1b9]'
                }`}
              >
                {n}
              </button>
            ))}
            <input
              id="quiz-count"
              type="number"
              min={1}
              max={50}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              className="w-24 min-h-[42px] px-3 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm font-bold text-[#594650] tabular-nums"
            />
          </div>
        </div>

        <div>
          <label htmlFor="quiz-instructions" className="block text-sm font-extrabold text-[#594650] mb-1.5">
            Focus instructions <span className="font-normal text-[#8c7380]">(optional)</span>
          </label>
          <textarea
            id="quiz-instructions"
            rows={2}
            maxLength={600}
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            placeholder="e.g., Focus on key terms and cause-and-effect relationships."
            className="w-full p-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm text-[#594650] placeholder:text-[#b299a6]"
          />
        </div>

        <div className="flex justify-end pt-2 border-t border-[#f7eaef]">
          <button
            type="button"
            disabled={sources.length === 0}
            onClick={runGenerate}
            className="min-h-[46px] px-6 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] transition-colors inline-flex items-center gap-2 disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            <span>{set.questions.length > 0 ? 'Generate new quiz' : 'Generate quiz'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
