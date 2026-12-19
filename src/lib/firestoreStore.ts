import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import type {
  Flashcard,
  FlashcardDraft,
  QuizAttempt,
  QuizQuestion,
  ShellyStore,
  StudyLogEntry,
  StudyMaterial,
  StudySet,
  SummaryRecord,
} from '../types/shelly';
import { db, handleFirestoreError, OperationType } from './firebase';

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function clamp(str: string, max: number): string {
  return str.length > max ? str.slice(0, max) : str;
}

export async function ensureUserProfile(user: User, defaults: { dailyGoal: number; soundEnabled: boolean }) {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        displayName: clamp(user.displayName ?? 'Student', 100),
        email: clamp(user.email ?? '', 160),
        dailyGoal: Math.max(1, Math.min(50, Math.round(defaults.dailyGoal || 10))),
        soundEnabled: Boolean(defaults.soundEnabled),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { dailyGoal: defaults.dailyGoal, soundEnabled: defaults.soundEnabled };
    }
    const data = snap.data();
    return {
      dailyGoal: typeof data.dailyGoal === 'number' ? data.dailyGoal : 10,
      soundEnabled: typeof data.soundEnabled === 'boolean' ? data.soundEnabled : true,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  uid: string,
  prefs: Partial<{ dailyGoal: number; soundEnabled: boolean; displayName: string; email: string }>
) {
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (prefs.dailyGoal !== undefined) payload.dailyGoal = Math.max(1, Math.min(50, Math.round(prefs.dailyGoal)));
    if (prefs.soundEnabled !== undefined) payload.soundEnabled = Boolean(prefs.soundEnabled);
    if (prefs.displayName !== undefined) payload.displayName = clamp(prefs.displayName, 100);
    if (prefs.email !== undefined) payload.email = clamp(prefs.email, 160);
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function loadCloudStore(user: User): Promise<ShellyStore> {
  const uid = user.uid;
  const prefs = await ensureUserProfile(user, { dailyGoal: 10, soundEnabled: true });

  const setsPath = `users/${uid}/studySets`;
  let setDocs;
  try {
    setDocs = await getDocs(query(collection(db, 'users', uid, 'studySets'), where('ownerId', '==', uid), limit(50)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, setsPath);
  }

  const studySets: StudySet[] = [];
  for (const sDoc of setDocs.docs) {
    const d = sDoc.data();
    const setId = sDoc.id;

    const [matSnap, fcSnap, draftSnap, qSnap, qaSnap] = await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'studySets', setId, 'materials'), where('ownerId', '==', uid), limit(30))),
      getDocs(query(collection(db, 'users', uid, 'studySets', setId, 'flashcards'), where('ownerId', '==', uid), limit(200))),
      getDoc(doc(db, 'users', uid, 'studySets', setId, 'drafts', 'manual')),
      getDocs(query(collection(db, 'users', uid, 'studySets', setId, 'questions'), where('ownerId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'users', uid, 'studySets', setId, 'quizAttempts'), where('ownerId', '==', uid), limit(50))),
    ]);

    const materials: StudyMaterial[] = matSnap.docs.map((m) => {
      const md = m.data();
      return {
        id: m.id,
        originalName: String(md.originalName ?? ''),
        extension: String(md.extension ?? 'txt'),
        mimeType: String(md.mimeType ?? ''),
        fileSize: Number(md.fileSize ?? 0),
        sha256: String(md.sha256 ?? ''),
        sourceText: String(md.sourceText ?? ''),
        pageCount: Number(md.pageCount ?? 0) || undefined,
        usedOcr: Boolean(md.usedOcr),
        warnings: Array.isArray(md.warnings) ? md.warnings.map(String) : [],
        createdAt: toIso(md.createdAt),
      };
    });

    const flashcards: Flashcard[] = fcSnap.docs.map((f) => {
      const fd = f.data();
      return {
        id: f.id,
        front: String(fd.front ?? ''),
        back: String(fd.back ?? ''),
        source: fd.source === 'manual' ? 'manual' : 'ai',
        known: Boolean(fd.known),
        reviewed: Boolean(fd.reviewed),
        createdAt: toIso(fd.createdAt),
        updatedAt: toIso(fd.updatedAt),
      };
    });

    let flashcardDraft: FlashcardDraft | null = null;
    if (draftSnap.exists()) {
      const dd = draftSnap.data();
      flashcardDraft = {
        studySetId: setId,
        batchSize: Number(dd.batchSize ?? 5),
        currentIndex: Number(dd.currentIndex ?? 0),
        cards: Array.isArray(dd.cards) ? dd.cards : [],
        updatedAt: toIso(dd.updatedAt),
      };
    }

    const questions: QuizQuestion[] = qSnap.docs.map((q) => {
      const qd = q.data();
      return {
        id: q.id,
        question: String(qd.question ?? ''),
        type: qd.type === 'true_false' ? 'true_false' : 'multiple_choice',
        options: Array.isArray(qd.options) ? qd.options.map(String) : [],
        correctIndex: Number(qd.correctIndex ?? 0),
        explanation: String(qd.explanation ?? ''),
        missed: Boolean(qd.missed),
        timesCorrect: Number(qd.timesCorrect ?? 0),
        timesMissed: Number(qd.timesMissed ?? 0),
      };
    });

    const quizAttempts: QuizAttempt[] = qaSnap.docs
      .map((a) => {
        const ad = a.data();
        return {
          id: a.id,
          studySetId: setId,
          quizType: (ad.quizType === 'true_false' || ad.quizType === 'mixed' ? ad.quizType : 'multiple_choice') as QuizAttempt['quizType'],
          score: Number(ad.score ?? 0),
          total: Number(ad.total ?? 1),
          percent: Number(ad.percent ?? 0),
          answers: Array.isArray(ad.answers) ? ad.answers : [],
          createdAt: toIso(ad.createdAt),
        };
      })
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    const summary: SummaryRecord | null =
      typeof d.summaryMarkdown === 'string' && d.summaryMarkdown.trim().length > 0
        ? {
            markdown: d.summaryMarkdown,
            length: d.summaryLength === 'quick' || d.summaryLength === 'detailed' ? d.summaryLength : 'balanced',
            format:
              d.summaryFormat === 'key_points' || d.summaryFormat === 'exam_revision' || d.summaryFormat === 'table'
                ? d.summaryFormat
                : 'organized',
            focus: String(d.summaryFocus ?? ''),
            updatedAt: toIso(d.updatedAt),
          }
        : null;

    studySets.push({
      id: setId,
      title: String(d.title ?? 'Untitled study set'),
      description: String(d.description ?? ''),
      pastedNotes: String(d.pastedNotes ?? ''),
      materials,
      summary,
      flashcards,
      flashcardDraft,
      flashcardNote: typeof d.flashcardNote === 'string' && d.flashcardNote ? d.flashcardNote : null,
      questions,
      quizNote: typeof d.quizNote === 'string' && d.quizNote ? d.quizNote : null,
      quizAttempts,
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    });
  }

  studySets.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const logsPath = `users/${uid}/studyLogs`;
  let logDocs;
  try {
    logDocs = await getDocs(query(collection(db, 'users', uid, 'studyLogs'), where('ownerId', '==', uid), limit(200)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, logsPath);
  }

  const studyLogs: StudyLogEntry[] = logDocs.docs
    .map((l) => {
      const ld = l.data();
      return {
        id: l.id,
        studySetId: String(ld.studySetId ?? ''),
        studySetTitle: String(ld.studySetTitle ?? ''),
        type: (ld.type === 'flashcard' || ld.type === 'quiz' || ld.type === 'summary' ? ld.type : 'upload') as StudyLogEntry['type'],
        label: String(ld.label ?? ''),
        points: Number(ld.points ?? 0),
        createdAt: toIso(ld.createdAt),
      };
    })
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  return {
    version: 1,
    dailyGoal: prefs.dailyGoal,
    soundEnabled: prefs.soundEnabled,
    studySets,
    studyLogs,
  };
}

export async function cloudCreateOrUpdateStudySet(
  uid: string,
  set: StudySet,
  newMaterials: StudyMaterial[],
  isNew: boolean
) {
  const path = `users/${uid}/studySets/${set.id}`;
  try {
    const ref = doc(db, 'users', uid, 'studySets', set.id);
    if (isNew) {
      await setDoc(ref, {
        ownerId: uid,
        title: clamp(set.title, 120),
        description: clamp(set.description, 220),
        pastedNotes: clamp(set.pastedNotes, 120000),
        summaryMarkdown: clamp(set.summary?.markdown ?? '', 120000),
        summaryLength: set.summary?.length ?? 'none',
        summaryFormat: set.summary?.format ?? 'none',
        summaryFocus: clamp(set.summary?.focus ?? '', 800),
        flashcardNote: clamp(set.flashcardNote ?? '', 600),
        quizNote: clamp(set.quizNote ?? '', 600),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title: clamp(set.title, 120),
        description: clamp(set.description, 220),
        pastedNotes: clamp(set.pastedNotes, 120000),
        updatedAt: serverTimestamp(),
      });
    }

    for (const m of newMaterials) {
      await setDoc(doc(db, 'users', uid, 'studySets', set.id, 'materials', m.id), {
        ownerId: uid,
        studySetId: set.id,
        originalName: clamp(m.originalName, 180),
        extension: clamp(m.extension, 12),
        mimeType: clamp(m.mimeType, 120),
        fileSize: Math.max(0, Math.round(m.fileSize)),
        sha256: clamp(m.sha256, 128),
        sourceText: clamp(m.sourceText, 250000),
        pageCount: Math.max(0, Math.round(m.pageCount ?? 0)),
        usedOcr: Boolean(m.usedOcr),
        warnings: (m.warnings ?? []).slice(0, 10).map((w) => clamp(String(w), 300)),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function cloudSaveSummary(uid: string, setId: string, summary: SummaryRecord) {
  const path = `users/${uid}/studySets/${setId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'studySets', setId), {
      summaryMarkdown: clamp(summary.markdown, 120000),
      summaryLength: summary.length,
      summaryFormat: summary.format,
      summaryFocus: clamp(summary.focus, 800),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudDeleteMaterial(uid: string, setId: string, materialId: string) {
  const path = `users/${uid}/studySets/${setId}/materials/${materialId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'studySets', setId, 'materials', materialId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function cloudDeleteStudySet(uid: string, set: StudySet) {
  const path = `users/${uid}/studySets/${set.id}`;
  try {
    const batch = writeBatch(db);
    for (const m of set.materials) batch.delete(doc(db, 'users', uid, 'studySets', set.id, 'materials', m.id));
    for (const f of set.flashcards) batch.delete(doc(db, 'users', uid, 'studySets', set.id, 'flashcards', f.id));
    for (const q of set.questions) batch.delete(doc(db, 'users', uid, 'studySets', set.id, 'questions', q.id));
    for (const a of set.quizAttempts) batch.delete(doc(db, 'users', uid, 'studySets', set.id, 'quizAttempts', a.id));
    batch.delete(doc(db, 'users', uid, 'studySets', set.id, 'drafts', 'manual'));
    batch.delete(doc(db, 'users', uid, 'studySets', set.id));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function cloudSyncFlashcards(
  uid: string,
  setId: string,
  toUpsert: Flashcard[],
  toDeleteIds: string[],
  flashcardNote: string | null
) {
  const path = `users/${uid}/studySets/${setId}/flashcards`;
  try {
    const batch = writeBatch(db);
    for (const cardId of toDeleteIds) {
      batch.delete(doc(db, 'users', uid, 'studySets', setId, 'flashcards', cardId));
    }
    for (const card of toUpsert) {
      batch.set(doc(db, 'users', uid, 'studySets', setId, 'flashcards', card.id), {
        ownerId: uid,
        studySetId: setId,
        front: clamp(card.front, 2000),
        back: clamp(card.back, 4000),
        source: card.source,
        known: Boolean(card.known),
        reviewed: Boolean(card.reviewed),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'users', uid, 'studySets', setId), {
      flashcardNote: clamp(flashcardNote ?? '', 600),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function cloudUpdateFlashcard(
  uid: string,
  setId: string,
  cardId: string,
  patch: Partial<{ front: string; back: string; known: boolean; reviewed: boolean }>
) {
  const path = `users/${uid}/studySets/${setId}/flashcards/${cardId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.front !== undefined) payload.front = clamp(patch.front, 2000);
    if (patch.back !== undefined) payload.back = clamp(patch.back, 4000);
    if (patch.known !== undefined) payload.known = Boolean(patch.known);
    if (patch.reviewed !== undefined) payload.reviewed = Boolean(patch.reviewed);
    await updateDoc(doc(db, 'users', uid, 'studySets', setId, 'flashcards', cardId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudDeleteFlashcard(uid: string, setId: string, cardId: string) {
  const path = `users/${uid}/studySets/${setId}/flashcards/${cardId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'studySets', setId, 'flashcards', cardId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function cloudSaveDraft(uid: string, setId: string, draft: FlashcardDraft | null) {
  const path = `users/${uid}/studySets/${setId}/drafts/manual`;
  try {
    const ref = doc(db, 'users', uid, 'studySets', setId, 'drafts', 'manual');
    if (!draft) {
      await deleteDoc(ref);
      return;
    }
    await setDoc(ref, {
      ownerId: uid,
      studySetId: setId,
      batchSize: Math.max(1, Math.min(100, draft.batchSize)),
      currentIndex: Math.max(0, Math.min(99, draft.currentIndex)),
      cards: draft.cards.slice(0, 100),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function cloudReplaceQuizQuestions(
  uid: string,
  setId: string,
  oldIds: string[],
  newQuestions: QuizQuestion[],
  quizNote: string | null
) {
  const path = `users/${uid}/studySets/${setId}/questions`;
  try {
    const batch = writeBatch(db);
    for (const id of oldIds) {
      batch.delete(doc(db, 'users', uid, 'studySets', setId, 'questions', id));
    }
    for (const q of newQuestions) {
      batch.set(doc(db, 'users', uid, 'studySets', setId, 'questions', q.id), {
        ownerId: uid,
        studySetId: setId,
        question: clamp(q.question, 2000),
        type: q.type,
        options: q.options.slice(0, 4).map((o) => clamp(o, 500)),
        correctIndex: q.correctIndex,
        explanation: clamp(q.explanation, 2000),
        missed: false,
        timesCorrect: 0,
        timesMissed: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'users', uid, 'studySets', setId), {
      quizNote: clamp(quizNote ?? '', 600),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function cloudSaveQuizAttempt(
  uid: string,
  setId: string,
  attempt: QuizAttempt,
  updatedQuestions: QuizQuestion[]
) {
  const path = `users/${uid}/studySets/${setId}/quizAttempts/${attempt.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid, 'studySets', setId, 'quizAttempts', attempt.id), {
      ownerId: uid,
      studySetId: setId,
      quizType: attempt.quizType,
      score: attempt.score,
      total: attempt.total,
      percent: attempt.percent,
      answers: attempt.answers.slice(0, 100),
      createdAt: serverTimestamp(),
    });
    for (const q of updatedQuestions) {
      batch.update(doc(db, 'users', uid, 'studySets', setId, 'questions', q.id), {
        missed: q.missed,
        timesCorrect: q.timesCorrect,
        timesMissed: q.timesMissed,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function cloudAddStudyLog(uid: string, log: StudyLogEntry) {
  const path = `users/${uid}/studyLogs/${log.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'studyLogs', log.id), {
      ownerId: uid,
      studySetId: clamp(log.studySetId, 128),
      studySetTitle: clamp(log.studySetTitle, 120),
      type: log.type,
      label: clamp(log.label, 200),
      points: Math.max(0, Math.min(500, Math.round(log.points))),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudDeleteAllUserData(uid: string, store: ShellyStore) {
  for (const set of store.studySets) {
    await cloudDeleteStudySet(uid, set);
  }
  const logBatch = writeBatch(db);
  for (const log of store.studyLogs) {
    logBatch.delete(doc(db, 'users', uid, 'studyLogs', log.id));
  }
  logBatch.delete(doc(db, 'users', uid));
  await logBatch.commit();
}
