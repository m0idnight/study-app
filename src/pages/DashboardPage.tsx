import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { AppRoute, ShellyStore, StudySet } from '../types/shelly';
import { computeDashboardStats, getSetMastery, pickCheer } from '../lib/storage';
import { ConfirmDialog, ShellyBunnyCard } from '../components/ShellyPrimitives';

interface DashboardPageProps {
  store: ShellyStore;
  onNavigate: (route: AppRoute) => void;
  onUpdateGoal: (goal: number) => void;
  onDeleteSet: (id: string) => void;
}

export function DashboardPage({ store, onNavigate, onUpdateGoal, onDeleteSet }: DashboardPageProps) {
  const stats = computeDashboardStats(store);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalInput, setGoalInput] = useState(String(store.dailyGoal));
  const [cheerMessage] = useState(() => pickCheer('done'));
  const [deleteTarget, setDeleteTarget] = useState<StudySet | null>(null);
  const [activeTab, setActiveTab] = useState<'studies' | 'tools'>('studies');

  const sets = [...store.studySets].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  const firstSet = sets[0];

  const handleSaveGoal = () => {
    const parsed = Math.max(1, Math.min(50, Math.round(Number(goalInput) || 10)));
    onUpdateGoal(parsed);
    setGoalInput(String(parsed));
    setEditingGoal(false);
  };

  const scrollToSection = (tab: 'studies' | 'tools', sectionId: string) => {
    setActiveTab(tab);
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="shelly-planner">
      {/* Original gingham decorative banner */}
      <section className="planner-banner" aria-label="Shelly study banner">
        <div className="banner-pattern" aria-hidden="true" />
        <div className="banner-center">
          <span className="banner-small">A LITTLE SPACE FOR LEARNING</span>
          <span className="banner-title">study, bloom &amp; grow</span>
          <span className="banner-subtitle">your own little study world</span>
        </div>
        <span className="banner-bow banner-bow-one" aria-hidden="true" />
        <span className="banner-bow banner-bow-two" aria-hidden="true" />
        <span className="banner-flower banner-flower-one" aria-hidden="true">✿</span>
        <span className="banner-flower banner-flower-two" aria-hidden="true">✿</span>
        <span className="banner-butterfly" aria-hidden="true">♡</span>
      </section>

      {/* Original page heading */}
      <div className="planner-heading">
        <div>
          <span className="heading-kicker">WELCOME TO SHELLY</span>
          <h1>
            study corner<span>୨୧</span>
          </h1>
          <p>A calm little place to organize your learning.</p>
        </div>
      </div>

      {/* Main two-column planner layout */}
      <div className="planner-layout">
        {/* Left Sidebar */}
        <aside className="planner-sidebar">
          {/* Original study corner gingham bunny */}
          <ShellyBunnyCard />

          {/* Daily progress */}
          <section className="sidebar-widget">
            <div className="widget-heading justify-between">
              <div className="flex items-center gap-[9px]">
                <span className="widget-flower" aria-hidden="true">✿</span>
                <h3>daily progress</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setGoalInput(String(store.dailyGoal));
                  setEditingGoal((v) => !v);
                }}
                aria-label="Edit daily goal"
                className="text-[#a65f7b] hover:text-[#84455e] bg-transparent border-0 p-1 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>

            {editingGoal && (
              <div className="flex items-center gap-2 mb-3 p-2 rounded border border-[#f0dce4] bg-white">
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={goalInput}
                  onChange={(e) => setGoalInput(e.target.value)}
                  className="w-14 px-2 py-1 rounded border border-[#e7c5d2] text-xs font-bold text-[#594650] tabular-nums"
                />
                <button
                  type="button"
                  onClick={handleSaveGoal}
                  className="ml-auto px-2.5 py-1 rounded bg-[#e7a1b9] text-white text-[11px] font-bold hover:bg-[#a65f7b] cursor-pointer"
                >
                  Save
                </button>
              </div>
            )}

            <div className="sidebar-progress">
              <div className="sidebar-progress-top">
                <span>Today&apos;s goal</span>
                <strong className="tabular-nums">{stats.percent}%</strong>
              </div>
              <div className="sidebar-progress-track">
                <span style={{ width: `${stats.percent}%` }} />
              </div>
              <p className="tabular-nums">
                {Math.min(stats.todayCount, stats.goal)} of {stats.goal} activities completed
              </p>
            </div>
            <div className="sidebar-stat-row">
              <span>Study streak</span>
              <strong className="tabular-nums">
                {stats.streak} {stats.streak === 1 ? 'day' : 'days'}
              </strong>
            </div>
            <div className="sidebar-stat-row">
              <span>Total points</span>
              <strong className="tabular-nums">{stats.totalPoints.toLocaleString()}</strong>
            </div>
          </section>

          {/* Weekly activity */}
          <section className="sidebar-widget">
            <div className="widget-heading">
              <span className="widget-flower" aria-hidden="true">✿</span>
              <h3>weekly activity</h3>
            </div>
            <div className="sidebar-week">
              {stats.week.map((d) => (
                <div key={d.dateKey} className="sidebar-week-day">
                  <span
                    className={`sidebar-week-dot ${d.done ? 'completed' : ''} ${
                      d.today ? 'current' : ''
                    }`}
                  >
                    {d.done ? '✓' : ''}
                  </span>
                  <span className={d.today ? 'current-day' : ''}>{d.label}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Quick links */}
          <section className="sidebar-widget sidebar-links">
            <div className="widget-heading">
              <span className="widget-flower" aria-hidden="true">✿</span>
              <h3>study corner</h3>
            </div>
            <button type="button" onClick={() => onNavigate({ page: 'dashboard' })}>
              My dashboard
            </button>
            <button type="button" onClick={() => onNavigate({ page: 'upload' })}>
              Upload materials
            </button>
            <button type="button" onClick={() => scrollToSection('studies', 'my-study-sets')}>
              My study sets
            </button>
          </section>
        </aside>

        {/* Main Column */}
        <div className="planner-main">
          <div className="planner-tabs">
            <button
              type="button"
              onClick={() => scrollToSection('studies', 'my-study-sets')}
              className={`planner-tab ${activeTab === 'studies' ? 'active' : ''}`}
            >
              <span aria-hidden="true">▤</span> My studies
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('tools', 'study-tools')}
              className={`planner-tab ${activeTab === 'tools' ? 'active' : ''}`}
            >
              <span aria-hidden="true">▧</span> Study tools
            </button>
            <span className="planner-tab-note">your learning collection</span>
          </div>

          {/* Study sets table */}
          <section className="planner-table-section" id="my-study-sets">
            <div className="table-heading">
              <div>
                <span className="table-heading-icon" aria-hidden="true">☷</span>
                <h2>
                  my study sets <span>୨୧</span>
                </h2>
              </div>
              {sets.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'upload' })}
                  className="table-add-link"
                >
                  + Add study set
                </button>
              )}
            </div>

            {sets.length > 0 ? (
              <div className="study-table-wrap">
                <table className="study-table">
                  <thead>
                    <tr>
                      <th>Study material</th>
                      <th>Quiz activity</th>
                      <th>Accuracy</th>
                      <th>Open</th>
                      <th>Manage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sets.map((s) => {
                      const mastery = getSetMastery(s);
                      const answered = s.quizAttempts.reduce((sum, a) => sum + a.total, 0);
                      const accuracy = mastery.avgQuizPercent ?? 0;
                      return (
                        <tr key={s.id}>
                          <td>
                            <button
                              type="button"
                              onClick={() => onNavigate({ page: 'study-set', id: s.id })}
                              className="table-set-name"
                            >
                              {s.title}
                            </button>
                          </td>
                          <td>
                            {answered > 0 ? (
                              <span className="table-pill in-progress tabular-nums">
                                {answered} answers
                              </span>
                            ) : (
                              <span className="table-pill not-started">Not started</span>
                            )}
                          </td>
                          <td>
                            <span className="accuracy-label tabular-nums">{accuracy}%</span>
                          </td>
                          <td>
                            <button
                              type="button"
                              onClick={() => onNavigate({ page: 'study-set', id: s.id })}
                              className="table-open"
                            >
                              View →
                            </button>
                          </td>
                          <td>
                            <div className="table-actions">
                              <button
                                type="button"
                                onClick={() => onNavigate({ page: 'upload', studySetId: s.id })}
                                className="manage-edit"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(s)}
                                className="manage-delete"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="planner-empty">
                <div className="empty-bow" aria-hidden="true" />
                <h3>Your study collection is waiting.</h3>
                <p>Upload your first learning material to get started.</p>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'upload' })}
                  className="add-set-button"
                >
                  <span>+</span> Create a study set
                </button>
              </div>
            )}
          </section>

          {/* Study tools */}
          <section className="tools-section" id="study-tools">
            <div className="main-section-heading">
              <div>
                <span className="heading-kicker">YOUR LEARNING SPACE</span>
                <h2>study tools</h2>
              </div>
            </div>
            <div className="tools-grid">
              {firstSet ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate({
                        page: 'flashcards',
                        id: firstSet.id,
                        mode: firstSet.flashcards.length ? 'collection' : 'hub',
                      })
                    }
                    className="tool-card"
                  >
                    <span className="tool-art" aria-hidden="true">
                      <span className="flashcard-icon" />
                    </span>
                    <h3>Flashcards</h3>
                    <p>Review and remember key ideas.</p>
                    <span className="tool-link">Start reviewing →</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'quiz', id: firstSet.id, mode: 'setup' })}
                    className="tool-card"
                  >
                    <span className="tool-art" aria-hidden="true">
                      <span className="quiz-icon">?</span>
                    </span>
                    <h3>Practice quiz</h3>
                    <p>Check what you have learned.</p>
                    <span className="tool-link">Take a quiz →</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate({
                        page: 'summary',
                        id: firstSet.id,
                        mode: firstSet.summary ? 'view' : 'setup',
                      })
                    }
                    className="tool-card"
                  >
                    <span className="tool-art" aria-hidden="true">
                      <span className="notes-icon">
                        <i />
                        <i />
                        <i />
                      </span>
                    </span>
                    <h3>Study summaries</h3>
                    <p>Read through your generated notes.</p>
                    <span className="tool-link">View summaries →</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'upload' })}
                  className="tool-card"
                >
                  <span className="tool-art" aria-hidden="true">
                    <span className="upload-icon">+</span>
                  </span>
                  <h3>Upload materials</h3>
                  <p>Create your first study set.</p>
                  <span className="tool-link">Get started →</span>
                </button>
              )}
            </div>
          </section>

          {/* My learning collection gingham cover cards */}
          <section className="gallery-section">
            <div className="main-section-heading">
              <div>
                <span className="heading-kicker">KEEP EVERYTHING TOGETHER</span>
                <h2>my learning collection</h2>
              </div>
            </div>
            {sets.length > 0 ? (
              <div className="collection-grid">
                {sets.map((s) => {
                  const mastery = getSetMastery(s);
                  const answered = s.quizAttempts.reduce((sum, a) => sum + a.total, 0);
                  const accuracy = mastery.avgQuizPercent ?? 0;
                  return (
                    <article key={s.id} className="collection-card">
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'study-set', id: s.id })}
                        className="collection-card-link"
                      >
                        <div className="collection-cover">
                          <span className="cover-decoration" aria-hidden="true">✿</span>
                          <span className="cover-label">SHELLY STUDY NOTES</span>
                          <span className="cover-title">{s.title}</span>
                          <span className="cover-bottom">a little progress every day</span>
                        </div>
                        <div className="collection-info">
                          <h3>{s.title}</h3>
                          <p className="tabular-nums">
                            {answered} quiz answers
                            <span>·</span>
                            {accuracy}% accuracy
                          </p>
                        </div>
                      </button>
                      <div className="collection-actions">
                        <button
                          type="button"
                          onClick={() => onNavigate({ page: 'upload', studySetId: s.id })}
                          className="collection-edit"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="collection-delete"
                        >
                          Delete
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="gallery-empty">
                Your learning collection will appear here after you upload materials.
              </p>
            )}
          </section>

          {/* Gentle weak topic suggestions (only appears when needed) */}
          {stats.weakSets.length > 0 && (
            <section className="sidebar-widget mt-6">
              <div className="widget-heading">
                <span className="widget-flower" aria-hidden="true">✿</span>
                <h3>gentle review suggestions</h3>
              </div>
              <div className="divide-y divide-[#f0e1e6]">
                {stats.weakSets.map(({ set, missedCount, avgAccuracy }) => (
                  <div
                    key={set.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#594650] truncate">{set.title}</p>
                      <p className="text-[11px] text-[#9b8490] tabular-nums">
                        {missedCount > 0 ? `${missedCount} missed` : ''}
                        {missedCount > 0 && avgAccuracy !== null ? ' · ' : ''}
                        {avgAccuracy !== null ? `${avgAccuracy}% avg` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'quiz', id: set.id, mode: 'setup' })}
                      className="manage-edit"
                    >
                      Practice again
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Encouragement note */}
          <section className="planner-note">
            <span className="note-bow" aria-hidden="true" />
            <div>
              <span className="heading-kicker">A LITTLE REMINDER</span>
              <p>{cheerMessage}</p>
            </div>
            <span className="note-flower" aria-hidden="true">✿</span>
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete "${deleteTarget?.title}"?`}
        message="This will permanently remove this study set and all of its materials, summaries, flashcards, drafts, and quiz history."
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
