import { useEffect, useState, type ReactNode } from 'react';
import { BookOpen, Home, LogIn, LogOut, Trash2, UploadCloud, User } from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import type { AppRoute } from '../types/shelly';
import { OfflineIndicator, PWAInstallButton } from './PWAControls';
import { ConfirmDialog, ShellyBunnyBadge } from './ShellyPrimitives';

interface LayoutProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  focusMode?: boolean;
  hideNavOnGenerating?: boolean;
  user: FirebaseUser | null;
  authReady: boolean;
  onSignOut: () => void;
  onDeleteAccountData: () => void;
  children: ReactNode;
}

const MASCOT_MSGS = [
  "Hi! I'm Shelly",
  'You can do this!',
  'Small steps count',
  'Study time = glow up',
  'Take a sip of water',
  'I believe in you!',
  'Your brain is amazing',
  'One page at a time',
];

export function Layout({
  route,
  onNavigate,
  focusMode = false,
  hideNavOnGenerating = false,
  user,
  authReady,
  onSignOut,
  onDeleteAccountData,
  children,
}: LayoutProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [msgIndex, setMsgIndex] = useState(0);

  useEffect(() => {
    if (focusMode || hideNavOnGenerating) return;
    const id = window.setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % MASCOT_MSGS.length);
    }, 6000);
    return () => window.clearInterval(id);
  }, [focusMode, hideNavOnGenerating]);

  const isHome = route.page === 'dashboard';
  const isUpload = route.page === 'upload';
  const isStudies =
    route.page === 'my-studies' ||
    route.page === 'study-set' ||
    route.page === 'summary' ||
    route.page === 'flashcards' ||
    route.page === 'quiz';

  if (focusMode || hideNavOnGenerating) {
    return (
      <div className="min-h-screen flex flex-col">
        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-safe pb-12">
          {children}
        </main>
        <OfflineIndicator />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Subtle original side ribbons */}
      <div
        aria-hidden="true"
        className="hidden xl:block fixed top-0 bottom-0 left-0 w-2 pointer-events-none opacity-75"
        style={{
          background:
            'repeating-linear-gradient(180deg, #fbcfe0 0 18px, #fffafd 18px 25px, #fde4ef 25px 43px)',
        }}
      />
      <div
        aria-hidden="true"
        className="hidden xl:block fixed top-0 bottom-0 right-0 w-2 pointer-events-none opacity-75"
        style={{
          background:
            'repeating-linear-gradient(180deg, #fbcfe0 0 18px, #fffafd 18px 25px, #fde4ef 25px 43px)',
        }}
      />

      {/* Original Single Floating Header with Bunny Logo & Pill Active Nav */}
      <div className="no-print w-full max-w-[1168px] mx-auto px-4 sm:px-6 pt-3">
        <header className="shelly-site-header">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'dashboard' })}
            className="inline-flex items-center gap-3 shrink-0 text-left bg-transparent border-0 p-0 cursor-pointer"
          >
            <span className="shelly-brand-mark" aria-hidden="true">
              <span className="shelly-logo-bunny">
                <span className="shelly-logo-ear left" />
                <span className="shelly-logo-ear right" />
              </span>
            </span>
            <span className="shelly-brand-name">
              shel<span>ly</span>
            </span>
          </button>

          <div className="flex items-center gap-2 sm:gap-3">
            <nav aria-label="Main navigation" className="hidden md:flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate({ page: 'dashboard' })}
                aria-current={isHome ? 'page' : undefined}
                className={`shelly-nav-link ${isHome ? 'active' : ''}`}
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'upload' })}
                aria-current={isUpload ? 'page' : undefined}
                className={`shelly-nav-link ${isUpload ? 'active' : ''}`}
              >
                Upload materials
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'my-studies' })}
                aria-current={isStudies ? 'page' : undefined}
                className={`shelly-nav-link ${isStudies ? 'active' : ''}`}
              >
                My studies
              </button>
            </nav>

            <div className="relative flex items-center shrink-0">
              {authReady && !user && (
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'sign-in' })}
                  aria-current={route.page === 'sign-in' ? 'page' : undefined}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-full border text-xs font-extrabold transition-colors whitespace-nowrap cursor-pointer ${
                    route.page === 'sign-in'
                      ? 'border-[#d99bb0] bg-[#fceaf0] text-[#84455e]'
                      : 'border-[#e8cbd7] bg-[#fff5f8] text-[#a65f7b] hover:bg-[#fceaf0]'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5 shrink-0" />
                  <span>Sign in</span>
                </button>
              )}

              {authReady && user && (
                <>
                  <button
                    type="button"
                    onClick={() => setMenuOpen((v) => !v)}
                    aria-label="Account menu"
                    aria-expanded={menuOpen}
                    className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-full border border-[#f0dce4] bg-[#fff3f6] text-xs font-extrabold text-[#84455e] hover:bg-[#fceaf0] transition-colors whitespace-nowrap"
                  >
                    <User className="w-4 h-4 shrink-0 text-[#a65f7b]" />
                    <span className="max-w-[96px] truncate hidden sm:inline">
                      {user.displayName?.split(' ')[0] || 'Account'}
                    </span>
                  </button>

                  {menuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setMenuOpen(false)}
                        aria-hidden="true"
                      />
                      <div className="absolute right-0 top-[48px] z-50 w-60 shelly-card p-3 space-y-2">
                        <div className="px-2 py-1.5 border-b border-[#f7eaef]">
                          <p className="text-xs font-extrabold text-[#594650] truncate">
                            {user.displayName || 'Shelly Student'}
                          </p>
                          <p className="text-[11px] text-[#8c7380] truncate">{user.email}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onSignOut();
                          }}
                          className="w-full min-h-[38px] px-2.5 rounded-lg text-left text-xs font-bold text-[#594650] hover:bg-[#fceaf0] flex items-center gap-2"
                        >
                          <LogOut className="w-3.5 h-3.5 text-[#a65f7b]" />
                          <span>Sign out</span>
                        </button>
                        <div className="pt-1 border-t border-[#f7eaef]">
                          <PWAInstallButton compact />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setConfirmDelete(true);
                          }}
                          className="w-full min-h-[38px] px-2.5 rounded-lg text-left text-xs font-bold text-[#a3435c] hover:bg-[#fff0f3] flex items-center gap-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete cloud data</span>
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </header>
      </div>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1168px] mx-auto px-4 sm:px-6 pt-7 sm:pt-10 pb-24 md:pb-14">
        {children}
      </main>

      {/* Original Footer with Butterfly & Ribbon */}
      <footer className="no-print hidden md:flex justify-center items-center flex-wrap gap-3 py-6 px-4 border-t border-[#f0dce4] text-[#a88d99] text-xs max-w-[1120px] w-[calc(100%-48px)] mx-auto">
        <span className="shelly-butterfly" aria-hidden="true" />
        <span>A gentle space to learn and grow.</span>
        <span className="shelly-ribbon" aria-hidden="true" />
        <PWAInstallButton compact />
      </footer>

      {/* Consistent Study Corner Bunny Mascot (desktop/wide screens only so it never overlaps touch controls) */}
      <div
        aria-hidden="true"
        className="no-print hidden 2xl:flex fixed left-4 bottom-6 z-10 items-end gap-2.5 pointer-events-none max-w-[260px]"
      >
        <ShellyBunnyBadge
          size="sm"
          className="animate-gentle-bob shadow-[0_4px_12px_rgba(190,24,93,0.16)]"
        />
        <div className="px-3 py-2 border-2 border-[#f9c9dc] rounded-[18px_18px_18px_4px] bg-white text-[#a65f7b] text-[11px] font-bold leading-snug shadow-[0_4px_10px_rgba(244,114,182,0.18)]">
          {MASCOT_MSGS[msgIndex]}
        </div>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#f0dce4] bg-[#fffdfb]/96 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-3 h-[60px] max-w-md mx-auto">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'dashboard' })}
            aria-current={isHome ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors ${
              isHome ? 'text-[#a65f7b]' : 'text-[#8c7380]'
            }`}
          >
            <Home className="w-5 h-5" />
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'upload' })}
            aria-current={isUpload ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors ${
              isUpload ? 'text-[#a65f7b]' : 'text-[#8c7380]'
            }`}
          >
            <UploadCloud className="w-5 h-5" />
            <span>Upload</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'my-studies' })}
            aria-current={isStudies ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors ${
              isStudies ? 'text-[#a65f7b]' : 'text-[#8c7380]'
            }`}
          >
            <BookOpen className="w-5 h-5" />
            <span>My Studies</span>
          </button>
        </div>
      </nav>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete all your Shelly cloud data?"
        message="This permanently removes your profile preferences, study sets, materials, flashcards, drafts, quizzes, and study logs from Firebase."
        confirmLabel="Delete everything"
        onConfirm={() => {
          setConfirmDelete(false);
          onDeleteAccountData();
        }}
        onCancel={() => setConfirmDelete(false)}
      />

      <OfflineIndicator />
    </div>
  );
}
