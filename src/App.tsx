import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type {
  AppRoute,
  Flashcard,
  FlashcardDraft,
  QuizAttempt,
  QuizQuestion,
  ShellyStore,
  StudyMaterial,
  StudySet,
  SummaryRecord,
  UploadLimits,
} from './types/shelly';
import {
  createId,
  getDefaultStore,
  loadStore,
  makeLogEntry,
  normalizeMatchKey,
  saveStore,
} from './lib/storage';
import { auth, signInWithGoogle, signOutShelly } from './lib/firebase';
import {
  cloudAddStudyLog,
  cloudCreateOrUpdateStudySet,
  cloudDeleteAllUserData,
  cloudDeleteFlashcard,
  cloudDeleteMaterial,
  cloudDeleteStudySet,
  cloudReplaceQuizQuestions,
  cloudSaveDraft,
  cloudSaveQuizAttempt,
  cloudSaveSummary,
  cloudSyncFlashcards,
  cloudUpdateFlashcard,
  loadCloudStore,
  updateUserPreferences,
} from './lib/firestoreStore';
import { Layout } from './components/Layout';
import { EmptyState, NoticeBanner } from './components/ShellyPrimitives';
import { DashboardPage } from './pages/DashboardPage';
import { SignInPage } from './pages/SignInPage';
import { UploadPage } from './pages/UploadPage';
import { MyStudiesPage } from './pages/MyStudiesPage';
import { StudySetPage } from './pages/StudySetPage';
import { SummaryPage } from './pages/SummaryPage';
import { FlashcardsPage } from './pages/FlashcardsPage';
import { QuizPage } from './pages/QuizPage';

const DEFAULT_LIMITS: UploadLimits = {
  maxFileMb: 200,
  maxFiles: 10,
  maxCombinedMb: 200,
  supportedFormats: ['PDF', 'DOCX', 'PPTX', 'TXT', 'JPG', 'JPEG', 'PNG', 'WEBP'],
  aiConfigured: true,
};

export default function App() {
  const [store, setStore] = useState<ShellyStore>(() => loadStore());
  const [route, setRoute] = useState<AppRoute>({ page: 'dashboard' });
  const [limits, setLimits] = useState<UploadLimits>(DEFAULT_LIMITS);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ tone: 'info' | 'success' | 'error'; message: string } | null>(null);
  const [pendingLocalSets, setPendingLocalSets] = useState<StudySet[]>([]);
  const [, setAuthTick] = useState(0);

  // Fetch upload limits single source of truth from backend
  useEffect(() => {
    fetch('/api/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.maxFileMb === 'number') {
          setLimits(data as UploadLimits);
        }
      })
      .catch(() => {});
  }, []);

  // Auth readiness gate & cloud hydration
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setPendingLocalSets([]);
        setStore(loadStore());
        return;
      }

      if (!nextUser.emailVerified) {
        setPendingLocalSets([]);
        return;
      }

      try {
        const localBefore = loadStore();
        const cloud = await loadCloudStore(nextUser);
        setStore(cloud);

        const cloudIds = new Set(cloud.studySets.map((s) => s.id));
        const unmigrated = localBefore.studySets.filter((s) => !cloudIds.has(s.id));
        setPendingLocalSets(unmigrated);
      } catch (err) {
        setSyncNotice({
          tone: 'error',
          message: 'Could not load your cloud study sets right now. Showing local copy.',
        });
        console.error(err);
      }
    });
    return unsubscribe;
  }, []);

  // Persist to localStorage when signed out (and keep offline mirror when signed in)
  useEffect(() => {
    if (!user) {
      saveStore(store);
    }
  }, [store, user]);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const updateStore = useCallback((updater: (prev: ShellyStore) => ShellyStore) => {
    setStore((prev) => updater(prev));
  }, []);

  const handleSignIn = async (): Promise<boolean> => {
    setSyncNotice(null);
    try {
      await signInWithGoogle();
      return true;
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      const msg = err instanceof Error ? err.message : '';
      if (
        code !== 'auth/popup-closed-by-user' &&
        code !== 'auth/cancelled-popup-request' &&
        !/popup-closed-by-user|cancelled-popup-request/i.test(msg)
      ) {
        throw err;
      }
      return false;
    }
  };

  const handleSignOut = async () => {
    await signOutShelly();
    setPendingLocalSets([]);
    setSyncNotice({ tone: 'info', message: 'Signed out. Your cloud study sets remain safely saved.' });
    navigate({ page: 'dashboard' });
  };

  const handleDeleteAccountData = async () => {
    if (!user) return;
    try {
      await cloudDeleteAllUserData(user.uid, store);
      setStore(getDefaultStore());
      setSyncNotice({ tone: 'success', message: 'All of your Shelly cloud data has been deleted.' });
      navigate({ page: 'dashboard' });
    } catch {
      setSyncNotice({ tone: 'error', message: 'Could not delete cloud data right now. Please try again.' });
    }
  };

  const handleMigrateLocalToCloud = async () => {
    if (!user || pendingLocalSets.length === 0) return;
    try {
      for (const s of pendingLocalSets) {
        await cloudCreateOrUpdateStudySet(user.uid, s, s.materials, true);
        if (s.flashcards.length > 0) {
          await cloudSyncFlashcards(user.uid, s.id, s.flashcards, [], s.flashcardNote);
        }
        if (s.flashcardDraft) {
          await cloudSaveDraft(user.uid, s.id, s.flashcardDraft);
        }
        if (s.questions.length > 0) {
          await cloudReplaceQuizQuestions(user.uid, s.id, [], s.questions, s.quizNote);
        }
      }
      const refreshed = await loadCloudStore(user);
      setStore(refreshed);
      setPendingLocalSets([]);
      setSyncNotice({ tone: 'success', message: 'Synced your local study sets to the cloud.' });
    } catch {
      setSyncNotice({ tone: 'error', message: 'Could not finish syncing local sets. Please retry.' });
    }
  };

  const runCloudTask = useCallback((task: () => Promise<unknown>) => {
    void task().catch((err) => {
      console.error('Cloud sync error:', err);
      setSyncNotice({
        tone: 'error',
        message: 'A change could not sync to the cloud right now. Please check your connection.',
      });
    });
  }, []);

  const handleSaveStudySet = useCallback(
    (payload: {
      existingSetId?: string;
      title: string;
      description: string;
      pastedNotes: string;
      materials: StudyMaterial[];
    }): StudySet => {
      const now = new Date().toISOString();
      if (payload.existingSetId) {
        const existingId = payload.existingSetId;
        const current = store.studySets.find((s) => s.id === existingId);
        const updated: StudySet = current
          ? {
              ...current,
              title: payload.title,
              description: payload.description,
              pastedNotes: payload.pastedNotes,
              materials: [...current.materials, ...payload.materials],
              updatedAt: now,
            }
          : {
              id: existingId,
              title: payload.title,
              description: payload.description,
              pastedNotes: payload.pastedNotes,
              materials: payload.materials,
              summary: null,
              flashcards: [],
              flashcardDraft: null,
              flashcardNote: null,
              questions: [],
              quizNote: null,
              quizAttempts: [],
              createdAt: now,
              updatedAt: now,
            };

        const log = payload.materials.length > 0
          ? makeLogEntry(
              updated,
              'upload',
              `Added ${payload.materials.length} study ${payload.materials.length === 1 ? 'file' : 'files'}`,
              3
            )
          : null;

        updateStore((prev) => ({
          ...prev,
          studySets: prev.studySets.some((s) => s.id === existingId)
            ? prev.studySets.map((s) => (s.id === existingId ? updated : s))
            : [updated, ...prev.studySets],
          studyLogs: log ? [...prev.studyLogs, log] : prev.studyLogs,
        }));

        if (user) {
          runCloudTask(async () => {
            await cloudCreateOrUpdateStudySet(user.uid, updated, payload.materials, !current);
            if (log) await cloudAddStudyLog(user.uid, log);
          });
        }
        return updated;
      }

      const newSet: StudySet = {
        id: createId('set'),
        title: payload.title,
        description: payload.description,
        pastedNotes: payload.pastedNotes,
        materials: payload.materials,
        summary: null,
        flashcards: [],
        flashcardDraft: null,
        flashcardNote: null,
        questions: [],
        quizNote: null,
        quizAttempts: [],
        createdAt: now,
        updatedAt: now,
      };
      const log = makeLogEntry(newSet, 'upload', 'Created study set', 5);

      updateStore((prev) => ({
        ...prev,
        studySets: [newSet, ...prev.studySets],
        studyLogs: [...prev.studyLogs, log],
      }));

      if (user) {
        runCloudTask(async () => {
          await cloudCreateOrUpdateStudySet(user.uid, newSet, payload.materials, true);
          await cloudAddStudyLog(user.uid, log);
        });
      }
      return newSet;
    },
    [store.studySets, updateStore, user, runCloudTask]
  );

  const handleUpdateSetMeta = useCallback(
    (id: string, title: string, description: string, pastedNotes: string) => {
      const now = new Date().toISOString();
      const target = store.studySets.find((s) => s.id === id);
      const updated = target ? { ...target, title, description, pastedNotes, updatedAt: now } : null;
      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === id ? { ...s, title, description, pastedNotes, updatedAt: now } : s
        ),
      }));
      if (user && updated) {
        runCloudTask(() => cloudCreateOrUpdateStudySet(user.uid, updated, [], false));
      }
    },
    [store.studySets, updateStore, user, runCloudTask]
  );

  const handleDeleteMaterial = useCallback(
    (setId: string, materialId: string) => {
      const now = new Date().toISOString();
      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId
            ? { ...s, materials: s.materials.filter((m) => m.id !== materialId), updatedAt: now }
            : s
        ),
      }));
      if (user) {
        runCloudTask(() => cloudDeleteMaterial(user.uid, setId, materialId));
      }
    },
    [updateStore, user, runCloudTask]
  );

  const handleDeleteSet = useCallback(
    (id: string) => {
      const target = store.studySets.find((s) => s.id === id);
      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.filter((s) => s.id !== id),
      }));
      if (user && target) {
        runCloudTask(() => cloudDeleteStudySet(user.uid, target));
      }
    },
    [store.studySets, updateStore, user, runCloudTask]
  );

  const handleSaveSummary = useCallback(
    (setId: string, summary: SummaryRecord) => {
      const target = store.studySets.find((s) => s.id === setId);
      const log = target
        ? makeLogEntry(target, 'summary', `Generated ${summary.format.replace('_', ' ')} notes`, 5)
        : null;
      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId ? { ...s, summary, updatedAt: summary.updatedAt } : s
        ),
        studyLogs: log ? [...prev.studyLogs, log] : prev.studyLogs,
      }));
      if (user) {
        runCloudTask(async () => {
          await cloudSaveSummary(user.uid, setId, summary);
          if (log) await cloudAddStudyLog(user.uid, log);
        });
      }
    },
    [store.studySets, updateStore, user, runCloudTask]
  );

  const handleReplaceAiFlashcards = useCallback(
    (setId: string, newCards: Array<{ front: string; back: string }>, partialNote: string | null) => {
      const now = new Date().toISOString();
      const target = store.studySets.find((s) => s.id === setId);
      if (!target) return;

      const manualCards = target.flashcards.filter((c) => c.source === 'manual');
      const oldAiCards = target.flashcards.filter((c) => c.source === 'ai');
      const existingAiByFront = new Map(oldAiCards.map((c) => [normalizeMatchKey(c.front), c]));
      const seen = new Set(manualCards.map((c) => normalizeMatchKey(c.front)));

      const nextAiCards: Flashcard[] = [];
      for (const item of newCards) {
        const key = normalizeMatchKey(item.front);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const matched = existingAiByFront.get(key);
        nextAiCards.push({
          id: matched?.id ?? createId('fc'),
          front: item.front,
          back: item.back,
          source: 'ai',
          known: matched?.known ?? false,
          reviewed: matched?.reviewed ?? false,
          createdAt: matched?.createdAt ?? now,
          updatedAt: now,
        });
      }

      const nextAiIds = new Set(nextAiCards.map((c) => c.id));
      const deletedAiIds = oldAiCards.filter((c) => !nextAiIds.has(c.id)).map((c) => c.id);
      const log = makeLogEntry(target, 'flashcard', `Generated ${nextAiCards.length} flashcards`, 5);

      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId
            ? { ...s, flashcards: [...nextAiCards, ...manualCards], flashcardNote: partialNote, updatedAt: now }
            : s
        ),
        studyLogs: [...prev.studyLogs, log],
      }));

      if (user) {
        runCloudTask(async () => {
          await cloudSyncFlashcards(user.uid, setId, nextAiCards, deletedAiIds, partialNote);
          await cloudAddStudyLog(user.uid, log);
        });
      }
    },
    [store.studySets, updateStore, user, runCloudTask]
  );

  const handleSaveManualBatch = useCallback(
    (setId: string, cards: Array<{ front: string; back: string }>) => {
      const now = new Date().toISOString();
      const target = store.studySets.find((s) => s.id === setId);
      if (!target) return;

      const created: Flashcard[] = cards.map((c) => ({
        id: createId('fc'),
        front: c.front,
        back: c.back,
        source: 'manual',
        known: false,
        reviewed: false,
        createdAt: now,
        updatedAt: now,
      }));
      const log = makeLogEntry(target, 'flashcard', `Added ${created.length} manual flashcards`, 4);

      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId ? { ...s, flashcards: [...created, ...s.flashcards], updatedAt: now } : s
        ),
        studyLogs: [...prev.studyLogs, log],
      }));

      if (user) {
        runCloudTask(async () => {
          await cloudSyncFlashcards(user.uid, setId, created, [], target.flashcardNote);
          await cloudAddStudyLog(user.uid, log);
        });
      }
    },
    [store.studySets, updateStore, user, runCloudTask]
  );

  const handleSaveDraft = useCallback(
    (setId: string, draft: FlashcardDraft | null) => {
      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId ? { ...s, flashcardDraft: draft } : s
        ),
      }));
      if (user) {
        runCloudTask(() => cloudSaveDraft(user.uid, setId, draft));
      }
    },
    [updateStore, user, runCloudTask]
  );

  const handleUpdateFlashcard = useCallback(
    (setId: string, cardId: string, front: string, back: string) => {
      const now = new Date().toISOString();
      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId
            ? {
                ...s,
                flashcards: s.flashcards.map((c) =>
                  c.id === cardId ? { ...c, front, back, updatedAt: now } : c
                ),
                updatedAt: now,
              }
            : s
        ),
      }));
      if (user) {
        runCloudTask(() => cloudUpdateFlashcard(user.uid, setId, cardId, { front, back }));
      }
    },
    [updateStore, user, runCloudTask]
  );

  const handleDeleteFlashcard = useCallback(
    (setId: string, cardId: string) => {
      const now = new Date().toISOString();
      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId
            ? { ...s, flashcards: s.flashcards.filter((c) => c.id !== cardId), updatedAt: now }
            : s
        ),
      }));
      if (user) {
        runCloudTask(() => cloudDeleteFlashcard(user.uid, setId, cardId));
      }
    },
    [updateStore, user, runCloudTask]
  );

  const handleMarkFlashcard = useCallback(
    (setId: string, cardId: string, known: boolean) => {
      const now = new Date().toISOString();
      const target = store.studySets.find((s) => s.id === setId);
      const log = target
        ? makeLogEntry(target, 'flashcard', known ? 'Marked flashcard known' : 'Reviewed flashcard', known ? 3 : 2, known)
        : null;
      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId
            ? {
                ...s,
                flashcards: s.flashcards.map((c) =>
                  c.id === cardId ? { ...c, known, reviewed: true, updatedAt: now } : c
                ),
              }
            : s
        ),
        studyLogs: log ? [...prev.studyLogs, log] : prev.studyLogs,
      }));
      if (user) {
        runCloudTask(async () => {
          await cloudUpdateFlashcard(user.uid, setId, cardId, { known, reviewed: true });
          if (log) await cloudAddStudyLog(user.uid, log);
        });
      }
    },
    [store.studySets, updateStore, user, runCloudTask]
  );

  const handleSaveQuizQuestions = useCallback(
    (setId: string, questions: QuizQuestion[], partialNote: string | null) => {
      const now = new Date().toISOString();
      const target = store.studySets.find((s) => s.id === setId);
      const oldIds = target ? target.questions.map((q) => q.id) : [];
      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId ? { ...s, questions, quizNote: partialNote, updatedAt: now } : s
        ),
      }));
      if (user) {
        runCloudTask(() => cloudReplaceQuizQuestions(user.uid, setId, oldIds, questions, partialNote));
      }
    },
    [store.studySets, updateStore, user, runCloudTask]
  );

  const handleSaveQuizAttempt = useCallback(
    (setId: string, attempt: QuizAttempt) => {
      const target = store.studySets.find((s) => s.id === setId);
      const answerMap = new Map(attempt.answers.map((a) => [a.questionId, a.isCorrect]));
      const updatedQuestions = target
        ? target.questions.map((q) => {
            if (!answerMap.has(q.id)) return q;
            const ok = Boolean(answerMap.get(q.id));
            return {
              ...q,
              missed: !ok,
              timesCorrect: q.timesCorrect + (ok ? 1 : 0),
              timesMissed: q.timesMissed + (ok ? 0 : 1),
            };
          })
        : [];
      const log = target
        ? makeLogEntry(target, 'quiz', `Scored ${attempt.score}/${attempt.total} (${attempt.percent}%)`, attempt.score * 4 + 2, attempt.percent >= 70)
        : null;

      updateStore((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId
            ? {
                ...s,
                questions: updatedQuestions,
                quizAttempts: [...s.quizAttempts, attempt],
                updatedAt: attempt.createdAt,
              }
            : s
        ),
        studyLogs: log ? [...prev.studyLogs, log] : prev.studyLogs,
      }));

      if (user) {
        runCloudTask(async () => {
          await cloudSaveQuizAttempt(user.uid, setId, attempt, updatedQuestions);
          if (log) await cloudAddStudyLog(user.uid, log);
        });
      }
    },
    [store.studySets, updateStore, user, runCloudTask]
  );

  const activeSet =
    'id' in route ? store.studySets.find((s) => s.id === route.id) : undefined;
  const uploadExistingSet =
    route.page === 'upload' && route.studySetId
      ? store.studySets.find((s) => s.id === route.studySetId)
      : undefined;

  const isGenerating =
    (route.page === 'summary' && route.mode === 'generating') ||
    (route.page === 'flashcards' && route.mode === 'generating') ||
    (route.page === 'quiz' && route.mode === 'generating');

  const isFocus =
    (route.page === 'flashcards' && (route.mode === 'study' || route.mode === 'manual-edit')) ||
    (route.page === 'quiz' && route.mode === 'play');

  const handleRefreshVerification = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    const refreshed = auth.currentUser;
    if (refreshed.emailVerified) {
      setUser(refreshed);
      setAuthTick((n) => n + 1);
      try {
        const localBefore = loadStore();
        const cloud = await loadCloudStore(refreshed);
        setStore(cloud);
        const cloudIds = new Set(cloud.studySets.map((s) => s.id));
        setPendingLocalSets(localBefore.studySets.filter((s) => !cloudIds.has(s.id)));
        navigate({ page: 'dashboard' });
      } catch (err) {
        console.error(err);
      }
      return true;
    }
    return false;
  };

  const renderContent = () => {
    if (route.page === 'dashboard' || route.page === 'sign-in') {
      return (
        <div className="space-y-5">
          {pendingLocalSets.length > 0 && user && (
            <NoticeBanner
              tone="info"
              message={`You have ${pendingLocalSets.length} local study ${pendingLocalSets.length === 1 ? 'set' : 'sets'} saved on this device. Would you like to sync them to your account?`}
              onRetry={handleMigrateLocalToCloud}
              onDismiss={() => setPendingLocalSets([])}
            />
          )}
          <DashboardPage
            store={store}
            onNavigate={navigate}
            onDeleteSet={handleDeleteSet}
            onUpdateGoal={(goal) => {
              updateStore((prev) => ({ ...prev, dailyGoal: goal }));
              if (user) runCloudTask(() => updateUserPreferences(user.uid, { dailyGoal: goal }));
            }}
          />
        </div>
      );
    }

    if (route.page === 'upload') {
      return (
        <UploadPage
          existingSet={uploadExistingSet}
          limits={limits}
          onNavigate={navigate}
          onSaveStudySet={handleSaveStudySet}
        />
      );
    }

    if (route.page === 'my-studies') {
      return (
        <MyStudiesPage
          store={store}
          onNavigate={navigate}
          onDeleteSet={handleDeleteSet}
          onImportBackup={(data) => {
            const nextStore: ShellyStore = {
              version: 1,
              dailyGoal: typeof data.dailyGoal === 'number' ? data.dailyGoal : 10,
              soundEnabled: typeof data.soundEnabled === 'boolean' ? data.soundEnabled : true,
              studySets: Array.isArray(data.studySets) ? data.studySets : [],
              studyLogs: Array.isArray(data.studyLogs) ? data.studyLogs : [],
            };
            setStore(nextStore);
            if (user) {
              setPendingLocalSets(nextStore.studySets);
              setSyncNotice({
                tone: 'info',
                message: 'Backup loaded. Click Retry on Home to sync these sets into your cloud account.',
              });
            }
          }}
        />
      );
    }

    if (!activeSet) {
      return (
        <div className="max-w-lg mx-auto py-12">
          <EmptyState
            title="Study set not found"
            description="This study set may have been deleted or moved."
            action={
              <button
                type="button"
                onClick={() => navigate({ page: 'my-studies' })}
                className="min-h-[44px] px-5 rounded-xl bg-[#a65f7b] text-white text-sm font-bold"
              >
                Go to My Studies
              </button>
            }
          />
        </div>
      );
    }

    if (route.page === 'study-set') {
      return (
        <StudySetPage
          set={activeSet}
          onNavigate={navigate}
          onUpdateSetMeta={handleUpdateSetMeta}
          onDeleteSet={handleDeleteSet}
        />
      );
    }

    if (route.page === 'summary') {
      return (
        <SummaryPage
          set={activeSet}
          mode={route.mode ?? (activeSet.summary ? 'view' : 'setup')}
          onNavigate={navigate}
          onSaveSummary={handleSaveSummary}
        />
      );
    }

    if (route.page === 'flashcards') {
      return (
        <FlashcardsPage
          set={activeSet}
          mode={route.mode ?? (activeSet.flashcards.length > 0 ? 'collection' : 'hub')}
          soundEnabled={store.soundEnabled}
          onNavigate={navigate}
          onReplaceAiFlashcards={handleReplaceAiFlashcards}
          onSaveManualBatch={handleSaveManualBatch}
          onSaveDraft={handleSaveDraft}
          onUpdateFlashcard={handleUpdateFlashcard}
          onDeleteFlashcard={handleDeleteFlashcard}
          onMarkFlashcard={handleMarkFlashcard}
        />
      );
    }

    if (route.page === 'quiz') {
      return (
        <QuizPage
          set={activeSet}
          mode={route.mode ?? 'setup'}
          soundEnabled={store.soundEnabled}
          onNavigate={navigate}
          onSaveQuizQuestions={handleSaveQuizQuestions}
          onSaveQuizAttempt={handleSaveQuizAttempt}
        />
      );
    }

    return null;
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <p className="text-sm font-bold text-[#a65f7b]" style={{ fontFamily: 'Georgia, serif' }}>
          Opening Shelly...
        </p>
      </div>
    );
  }

  if (!user || !user.emailVerified) {
    return (
      <div className="min-h-screen flex flex-col">
        <main className="flex-1 w-full max-w-[1168px] mx-auto px-4 sm:px-6 pt-safe pb-10">
          <SignInPage
            onGoogleSignIn={handleSignIn}
            unverifiedUser={user && !user.emailVerified ? user : null}
            onRefreshVerification={handleRefreshVerification}
            onSignOut={handleSignOut}
          />
        </main>
      </div>
    );
  }

  return (
    <Layout
      route={route}
      onNavigate={navigate}
      focusMode={isFocus}
      hideNavOnGenerating={isGenerating}
      user={user}
      authReady={authReady}
      onSignOut={handleSignOut}
      onDeleteAccountData={handleDeleteAccountData}
    >
      {syncNotice && !isFocus && !isGenerating && (
        <div className="mb-5">
          <NoticeBanner
            tone={syncNotice.tone}
            message={syncNotice.message}
            onDismiss={() => setSyncNotice(null)}
          />
        </div>
      )}
      {renderContent()}
    </Layout>
  );
}
