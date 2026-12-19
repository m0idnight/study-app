import type { ShellyStore, StudyLogEntry, StudySet } from '../types/shelly';

const STORAGE_KEY = 'shelly_study_corner_v1';

export const SHELLY_CHEERS = {
  correct: [
    "You're shell-ebrating!",
    'Look at you go, genius!',
    'Pearl-fect answer!',
    'That brain is sparkling!',
    'Yay! I am cheering for you!',
    'Nailed it! Your hard work shows.',
    'So proud of that recall!',
    'Smooth sailing! Great job.',
    'Yes! You actually know this.',
    'Boom! Right on target.',
    'Your studying is paying off big time!',
    'Sharp memory right there!',
    'Gold star energy today!',
    'Keep trusting yourself—you got it!',
    'Whoa, clean and confident!',
    'Your future self is thanking you.',
    'Another win in the pocket!',
    'That clicked so nicely!',
  ],
  wrong: [
    "Oops, that's okay. Mistakes help you grow.",
    "So close! Let's learn it together.",
    'Every shell starts small. Try the next one!',
    "You've got this, keep going!",
    'No stress—missing it now means nailing it later.',
    'Tricky one! Read the why and keep moving.',
    'Progress beats perfection every single time.',
    'Take a breath—your brain is still learning this.',
    'One bump never ruins the whole trip.',
    'Good catch! Now you will remember it.',
    'Learning happens right here in the tough ones.',
    'Be kind to yourself—this is just practice.',
    "You're braver than a blank page. Keep going!",
    'Shake it off! The next one is yours.',
    'Every wrong pick teaches a sharper clue.',
    'Not quite yet—and "yet" is the magic word.',
    'Pause, absorb the why, and bounce back.',
    'You are building real memory right now.',
  ],
  streak: [
    "You're on a roll!",
    'Unstoppable! So proud of you.',
    'Keep shining, one question at a time.',
    'Streak alert! Your focus is unreal.',
    'Back-to-back brilliance!',
    'You are locked right in today!',
    'Look at that momentum go!',
    'Hot streak! Enjoy the flow.',
  ],
  done: [
    'You did it! Time for a little break.',
    'Amazing job studying today!',
    'Small steps count every day.',
    'Take a sip of water and breathe.',
    'One page at a time.',
    'Showing up is half the victory.',
    'Proud of you for finishing!',
    'Your effort today genuinely matters.',
    'Rest those eyes—you earned it.',
    'Every quiz brings you closer to ready.',
  ],
};

const lastCheerByBucket: Partial<Record<keyof typeof SHELLY_CHEERS, string>> = {};

export function pickCheer(bucket: keyof typeof SHELLY_CHEERS): string {
  const list = SHELLY_CHEERS[bucket];
  if (list.length <= 1) return list[0] ?? '';
  const prev = lastCheerByBucket[bucket];
  let pick = list[Math.floor(Math.random() * list.length)];
  if (pick === prev) {
    const others = list.filter((item) => item !== prev);
    pick = others[Math.floor(Math.random() * others.length)];
  }
  lastCheerByBucket[bucket] = pick;
  return pick;
}

export function createId(prefix = 'sh'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function getDefaultStore(): ShellyStore {
  return {
    version: 1,
    dailyGoal: 10,
    soundEnabled: true,
    studySets: [],
    studyLogs: [],
  };
}

export function loadStore(): ShellyStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultStore();
    const parsed = JSON.parse(raw) as Partial<ShellyStore>;
    return {
      version: 1,
      dailyGoal: typeof parsed.dailyGoal === 'number' && parsed.dailyGoal >= 1 ? Math.min(50, parsed.dailyGoal) : 10,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      studySets: Array.isArray(parsed.studySets) ? parsed.studySets : [],
      studyLogs: Array.isArray(parsed.studyLogs) ? parsed.studyLogs.slice(-500) : [],
    };
  } catch {
    return getDefaultStore();
  }
}

export function saveStore(store: ShellyStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...store, studyLogs: store.studyLogs.slice(-500) }));
  } catch {
    // Storage quota exceeded — caller can prompt export
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recently';
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeDashboardStats(store: ShellyStore) {
  const today = new Date();
  const todayKey = toLocalDateKey(today);
  const activeDays = new Set<string>();
  let todayCount = 0;
  let totalPoints = 0;

  for (const log of store.studyLogs) {
    const key = toLocalDateKey(new Date(log.createdAt));
    activeDays.add(key);
    totalPoints += log.points;
    if (key === todayKey) {
      todayCount += 1;
    }
  }

  // Calculate current streak
  const cursor = new Date(today);
  if (!activeDays.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  let streak = 0;
  while (activeDays.has(toLocalDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Calculate Mon–Sun week dots
  const dayOfWeek = today.getDay(); // 0=Sun
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(today);
  monday.setDate(today.getDate() + mondayOffset);
  const labels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const week = labels.map((label, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = toLocalDateKey(d);
    return {
      label,
      dateKey: key,
      done: activeDays.has(key),
      today: key === todayKey,
    };
  });

  const percent = Math.min(100, Math.round((todayCount / Math.max(1, store.dailyGoal)) * 100));

  // Weak topics (study sets with missed quiz questions or low accuracy)
  const weakSets = store.studySets
    .map((set) => {
      const missedCount = set.questions.filter((q) => q.missed).length;
      const attempts = set.quizAttempts;
      const avgAccuracy = attempts.length
        ? Math.round(attempts.reduce((sum, a) => sum + a.percent, 0) / attempts.length)
        : null;
      return { set, missedCount, avgAccuracy };
    })
    .filter((item) => item.missedCount > 0 || (item.avgAccuracy !== null && item.avgAccuracy < 75))
    .sort((a, b) => b.missedCount - a.missedCount)
    .slice(0, 3);

  return {
    todayCount,
    goal: store.dailyGoal,
    percent,
    streak,
    totalPoints,
    week,
    weakSets,
    recentLogs: [...store.studyLogs].reverse().slice(0, 6),
  };
}

export function getSetSources(set: StudySet): Array<{ title: string; text: string }> {
  const sources: Array<{ title: string; text: string }> = [];
  for (const m of set.materials) {
    if (m.sourceText.trim()) {
      sources.push({ title: m.originalName, text: m.sourceText });
    }
  }
  if (set.pastedNotes.trim()) {
    sources.push({ title: 'Pasted Notes', text: set.pastedNotes });
  }
  return sources;
}

export function normalizeMatchKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function getSetMastery(set: StudySet) {
  const totalCards = set.flashcards.length;
  const knownCards = set.flashcards.filter((c) => c.known).length;
  const reviewedCards = set.flashcards.filter((c) => c.reviewed).length;
  const flashcardPercent = totalCards > 0 ? Math.round((knownCards / totalCards) * 100) : 0;

  const totalAttempts = set.quizAttempts.length;
  const avgQuizPercent = totalAttempts > 0
    ? Math.round(set.quizAttempts.reduce((sum, a) => sum + a.percent, 0) / totalAttempts)
    : null;
  const missedQuestions = set.questions.filter((q) => q.missed).length;

  return {
    totalCards,
    knownCards,
    reviewedCards,
    flashcardPercent,
    totalAttempts,
    avgQuizPercent,
    missedQuestions,
  };
}

export function makeLogEntry(
  set: Pick<StudySet, 'id' | 'title'>,
  type: StudyLogEntry['type'],
  label: string,
  points: number,
  correct?: boolean
): StudyLogEntry {
  return {
    id: createId('log'),
    studySetId: set.id,
    studySetTitle: set.title,
    type,
    label,
    points,
    correct,
    createdAt: new Date().toISOString(),
  };
}
