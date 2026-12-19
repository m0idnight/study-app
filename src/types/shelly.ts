export type SummaryLength = 'quick' | 'balanced' | 'detailed';
export type SummaryFormat = 'organized' | 'key_points' | 'exam_revision' | 'table';
export type QuizType = 'multiple_choice' | 'true_false' | 'mixed';
export type FlashcardSource = 'ai' | 'manual';

export interface UploadLimits {
  maxFileMb: number;
  maxFiles: number;
  maxCombinedMb: number;
  supportedFormats: string[];
  aiConfigured: boolean;
}

export interface StudyMaterial {
  id: string;
  originalName: string;
  extension: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  sourceText: string;
  pageCount?: number;
  usedOcr?: boolean;
  warnings: string[];
  createdAt: string;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  source: FlashcardSource;
  known: boolean;
  reviewed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FlashcardDraftCard {
  id: string;
  front: string;
  back: string;
}

export interface FlashcardDraft {
  studySetId: string;
  batchSize: number;
  currentIndex: number;
  cards: FlashcardDraftCard[];
  updatedAt: string;
}

export interface QuizQuestion {
  id: string;
  question: string;
  type: 'true_false' | 'multiple_choice';
  options: string[];
  correctIndex: number;
  explanation: string;
  missed: boolean;
  timesCorrect: number;
  timesMissed: number;
}

export interface QuizAttemptAnswer {
  questionId: string;
  question: string;
  options: string[];
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
}

export interface QuizAttempt {
  id: string;
  studySetId: string;
  quizType: QuizType;
  score: number;
  total: number;
  percent: number;
  answers: QuizAttemptAnswer[];
  createdAt: string;
}

export interface SummaryRecord {
  markdown: string;
  length: SummaryLength;
  format: SummaryFormat;
  focus: string;
  updatedAt: string;
}

export interface StudySet {
  id: string;
  title: string;
  description: string;
  pastedNotes: string;
  materials: StudyMaterial[];
  summary: SummaryRecord | null;
  flashcards: Flashcard[];
  flashcardDraft: FlashcardDraft | null;
  flashcardNote: string | null;
  questions: QuizQuestion[];
  quizNote: string | null;
  quizAttempts: QuizAttempt[];
  createdAt: string;
  updatedAt: string;
}

export interface StudyLogEntry {
  id: string;
  studySetId: string;
  studySetTitle: string;
  type: 'flashcard' | 'quiz' | 'summary' | 'upload';
  label: string;
  correct?: boolean;
  points: number;
  createdAt: string;
}

export interface ShellyStore {
  version: number;
  dailyGoal: number;
  soundEnabled: boolean;
  studySets: StudySet[];
  studyLogs: StudyLogEntry[];
}

export type AppRoute =
  | { page: 'dashboard' }
  | { page: 'sign-in' }
  | { page: 'upload'; studySetId?: string }
  | { page: 'my-studies' }
  | { page: 'study-set'; id: string }
  | { page: 'summary'; id: string; mode?: 'view' | 'setup' | 'generating' }
  | { page: 'flashcards'; id: string; mode?: 'hub' | 'setup' | 'generating' | 'manual-setup' | 'manual-edit' | 'collection' | 'study' }
  | { page: 'quiz'; id: string; mode?: 'setup' | 'generating' | 'play' | 'results' | 'history' };
