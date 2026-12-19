import { useEffect, useState, type ReactNode } from 'react';
import { AlertCircle, Check, CheckCircle2, Loader2, RefreshCw, X } from 'lucide-react';

export function ShellyShellSvg({ className = 'w-12 h-12' }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 155" className={className} aria-hidden="true">
      {/* Left Ear */}
      <ellipse
        cx="35"
        cy="47"
        rx="18"
        ry="46"
        transform="rotate(-13 35 47)"
        fill="#fff9fa"
        stroke="#d99aae"
        strokeWidth="3"
      />
      {/* Right Ear */}
      <ellipse
        cx="85"
        cy="47"
        rx="18"
        ry="46"
        transform="rotate(13 85 47)"
        fill="#fff9fa"
        stroke="#d99aae"
        strokeWidth="3"
      />
      {/* Head */}
      <ellipse
        cx="60"
        cy="104"
        rx="54"
        ry="47"
        fill="#fffafa"
        stroke="#d99aae"
        strokeWidth="3"
      />
      {/* Eyes */}
      <ellipse cx="42" cy="96" rx="3.8" ry="5.4" fill="#82616e" />
      <ellipse cx="78" cy="96" rx="3.8" ry="5.4" fill="#82616e" />
      {/* Rosy Cheeks */}
      <ellipse cx="26" cy="112" rx="8.5" ry="4" fill="#f2c5d4" />
      <ellipse cx="94" cy="112" rx="8.5" ry="4" fill="#f2c5d4" />
      {/* Nose */}
      <ellipse cx="60" cy="109" rx="4.5" ry="3.8" fill="#d98da7" />
      {/* Bow Ribbon */}
      <g transform="translate(94, 48) rotate(-12)">
        <path
          d="M0 0 C-14 -12, -22 -2, -16 8 C-12 13, -4 9, 0 2 C4 9, 12 13, 16 8 C22 -2, 14 -12, 0 0 Z"
          fill="#f4cfdb"
          stroke="#ca809c"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <ellipse cx="0" cy="2" rx="8" ry="5.5" fill="#d98da7" />
      </g>
    </svg>
  );
}

export function ShellyBunnyCard({ caption = 'take it one page at a time' }: { caption?: string }) {
  return (
    <section className="sidebar-illustration" aria-label="Shelly bunny illustration">
      <div className="illustration-gingham" />
      <div className="illustration-bunny">
        <div className="sidebar-bunny-ear left" />
        <div className="sidebar-bunny-ear right" />
        <div className="sidebar-bunny-head">
          <span className="sidebar-bunny-eye left" />
          <span className="sidebar-bunny-eye right" />
          <span className="sidebar-bunny-nose" />
          <span className="sidebar-bunny-cheek left" />
          <span className="sidebar-bunny-cheek right" />
        </div>
        <div className="sidebar-bunny-ribbon">
          <span />
        </div>
      </div>
      <div className="illustration-caption">
        <span>{caption}</span>
      </div>
    </section>
  );
}

export function ShellyBunnyBadge({
  size = 'md',
  className = '',
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const dims =
    size === 'sm'
      ? { box: 'w-16 h-16', scale: 0.36 }
      : size === 'lg'
        ? { box: 'w-40 h-40 sm:w-44 sm:h-44', scale: 0.88 }
        : { box: 'w-32 h-32', scale: 0.66 };

  return (
    <div
      aria-hidden="true"
      className={`relative overflow-hidden rounded-full border-2 border-[#f0dce4] bg-[#f9e5ed] flex items-center justify-center shrink-0 ${dims.box} ${className}`}
    >
      <div className="illustration-gingham" />
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: 120,
          height: 155,
          transform: `scale(${dims.scale})`,
          flexShrink: 0,
        }}
      >
        <div className="sidebar-bunny-ear left" />
        <div className="sidebar-bunny-ear right" />
        <div className="sidebar-bunny-head">
          <span className="sidebar-bunny-eye left" />
          <span className="sidebar-bunny-eye right" />
          <span className="sidebar-bunny-nose" />
          <span className="sidebar-bunny-cheek left" />
          <span className="sidebar-bunny-cheek right" />
        </div>
        <div className="sidebar-bunny-ribbon">
          <span />
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  destructive = true,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#594650]/35 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <div
        className="shelly-card w-full max-w-md p-6 relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close dialog"
          className="absolute right-4 top-4 w-9 h-9 rounded-xl flex items-center justify-center text-[#8c7380] hover:bg-[#fceaf0]"
        >
          <X className="w-4 h-4" />
        </button>
        <h3 className="shelly-display text-xl font-semibold text-[#594650] pr-8 mb-2">
          {title}
        </h3>
        <p className="text-sm text-[#8c7380] leading-relaxed mb-6">{message}</p>
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] px-4 rounded-xl border border-[#f0dce4] bg-white text-sm font-bold text-[#84455e] hover:bg-[#fceaf0] transition-colors whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[42px] px-5 rounded-xl text-sm font-bold text-white transition-colors whitespace-nowrap ${
              destructive
                ? 'bg-[#a3435c] hover:bg-[#823247]'
                : 'bg-[#e7a1b9] hover:bg-[#a65f7b]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function NoticeBanner({
  tone = 'info',
  message,
  onRetry,
  onDismiss,
}: {
  tone?: 'error' | 'success' | 'info';
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
}) {
  const styles =
    tone === 'error'
      ? 'bg-[#fff0f3] border-[#efc2ce] text-[#8d354c]'
      : tone === 'success'
        ? 'bg-[#eef7f1] border-[#c6e2ce] text-[#356247]'
        : 'bg-[#fff3f6] border-[#f0dce4] text-[#84455e]';

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex flex-wrap items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-sm leading-relaxed ${styles}`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        {tone === 'error' ? (
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        ) : tone === 'success' ? (
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
        ) : (
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 opacity-80" />
        )}
        <span className="font-medium break-words">{message}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-lg border border-current/20 bg-white/80 px-3 py-1.5 text-xs font-bold hover:bg-white transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notice"
            className="rounded-lg p-1 hover:bg-white/60 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  showDeskArt = false,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  showDeskArt?: boolean;
}) {
  return (
    <div className="shelly-card-soft border-dashed border-[#e8c6d4] p-8 sm:p-10 text-center">
      {showDeskArt ? (
        <div className="flex justify-center mb-5">
          <ShellyBunnyBadge size="md" />
        </div>
      ) : (
        <div className="mx-auto mb-4 w-16 h-16 flex items-center justify-center rounded-2xl bg-[#fceaf0]">
          <ShellyShellSvg className="w-12 h-12" />
        </div>
      )}
      <h3 className="shelly-display text-xl font-semibold text-[#594650] mb-2">{title}</h3>
      <p className="text-sm text-[#8c7380] max-w-md mx-auto leading-relaxed mb-6">{description}</p>
      {action && <div className="flex flex-wrap items-center justify-center gap-3">{action}</div>}
    </div>
  );
}

const DEFAULT_GEN_STEPS = [
  'Reading your study materials',
  'Extracting key facts and definitions',
  'Drafting accurate content',
  'Polishing final formatting',
];

function GenerationPreview({ kind }: { kind: 'notes' | 'cards' | 'quiz' }) {
  if (kind === 'cards') {
    return (
      <div className="grid grid-cols-2 gap-3 text-left" aria-hidden="true">
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="rounded-xl border border-[#f0dce4] bg-white/90 p-3.5 space-y-2.5 shadow-[0_4px_12px_rgba(166,95,123,0.05)]"
          >
            <div className="h-2 w-12 rounded-full shelly-skeleton-line" />
            <div className="h-2.5 w-full rounded-full shelly-skeleton-line" style={{ animationDelay: `${idx * 180}ms` }} />
            <div className="h-2.5 w-4/5 rounded-full shelly-skeleton-line" style={{ animationDelay: `${idx * 180 + 90}ms` }} />
            <div className="pt-1 border-t border-[#f7eaef]">
              <div className="h-2 w-2/3 rounded-full shelly-skeleton-line" style={{ animationDelay: `${idx * 180 + 140}ms` }} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (kind === 'quiz') {
    return (
      <div className="rounded-xl border border-[#f0dce4] bg-white/90 p-4 text-left space-y-2.5 shadow-[0_4px_12px_rgba(166,95,123,0.05)]" aria-hidden="true">
        <div className="h-2.5 w-4/5 rounded-full shelly-skeleton-line" />
        <div className="grid grid-cols-2 gap-2 pt-1">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-7 rounded-lg border border-[#f3e2e9] bg-[#fffafd] px-2.5 flex items-center gap-2"
            >
              <span className="w-3.5 h-3.5 rounded bg-[#f4dce6] shrink-0" />
              <span
                className="h-2 flex-1 rounded-full shelly-skeleton-line"
                style={{ animationDelay: `${idx * 120}ms` }}
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#f0dce4] bg-white/90 p-4 text-left space-y-2.5 shadow-[0_4px_12px_rgba(166,95,123,0.05)]" aria-hidden="true">
      <div className="flex items-center gap-2">
        <div className="h-3 w-1/3 rounded-full shelly-skeleton-line" />
        <span className="shelly-caret" />
      </div>
      <div className="h-2 w-full rounded-full shelly-skeleton-line" style={{ animationDelay: '100ms' }} />
      <div className="h-2 w-11/12 rounded-full shelly-skeleton-line" style={{ animationDelay: '200ms' }} />
      <div className="h-2 w-4/5 rounded-full shelly-skeleton-line" style={{ animationDelay: '300ms' }} />
    </div>
  );
}

export function GeneratingState({
  title,
  subtitle,
  statusText,
  steps,
  previewKind = 'notes',
  error,
  onRetry,
  onCancel,
}: {
  title: string;
  subtitle: string;
  statusText?: string;
  steps?: string[];
  previewKind?: 'notes' | 'cards' | 'quiz';
  error?: string | null;
  onRetry?: () => void;
  onCancel?: () => void;
}) {
  const stepList = steps && steps.length > 0 ? steps : DEFAULT_GEN_STEPS;
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (error) return;
    setElapsed(0);
    const timer = window.setInterval(() => {
      setElapsed((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [error, title]);

  // Smoothly advance visual progress up to 92% while waiting for the live AI response
  const progressPct = Math.min(92, Math.round(14 + 78 * (1 - Math.exp(-elapsed / 6.5))));
  const activeStepIdx = Math.min(
    stepList.length - 1,
    Math.floor((progressPct / 95) * stepList.length)
  );
  const liveStatus = stepList[activeStepIdx] ?? statusText ?? 'Reading your study materials carefully...';

  return (
    <div className="max-w-lg mx-auto py-8 sm:py-12 text-center">
      <div className="shelly-card relative overflow-hidden p-7 sm:p-9 bg-gradient-to-b from-[#fffdfb] to-[#fff5f8]">
        <span
          aria-hidden="true"
          className="absolute top-4 left-5 text-[#e4a5bf] text-lg pointer-events-none shelly-twinkle"
        >
          ✿
        </span>
        <span
          aria-hidden="true"
          className="absolute top-4 right-5 text-[#e4a5bf] text-lg pointer-events-none shelly-twinkle"
          style={{ animationDelay: '0.8s' }}
        >
          ୨୧
        </span>
        {!error && (
          <>
            <span
              aria-hidden="true"
              className="absolute top-20 left-10 text-[#d99bb0] text-sm pointer-events-none shelly-twinkle"
              style={{ animationDelay: '0.4s' }}
            >
              ✧
            </span>
            <span
              aria-hidden="true"
              className="absolute top-24 right-10 text-[#d99bb0] text-sm pointer-events-none shelly-twinkle"
              style={{ animationDelay: '1.2s' }}
            >
              ✧
            </span>
          </>
        )}

        <div className="relative flex items-center justify-center mb-5">
          {!error && (
            <div
              aria-hidden="true"
              className="absolute w-44 h-44 sm:w-48 sm:h-48 rounded-full bg-[#f5c8d8]/55 shelly-pulse-ring"
            />
          )}
          <ShellyBunnyBadge
            size="lg"
            className={`relative z-10 shadow-[0_8px_24px_rgba(166,95,123,0.14)] ${error ? '' : 'animate-gentle-bob'}`}
          />
        </div>

        <h1 className="shelly-display text-2xl sm:text-3xl font-semibold text-[#594650] mb-1.5">
          {error ? 'Shelly paused for a moment' : title}
          {!error && <span className="shelly-caret" aria-hidden="true" />}
        </h1>
        <p className="text-sm text-[#8c7380] leading-relaxed mb-5">
          {error ? 'Something interrupted this generation, so your saved materials are completely safe.' : subtitle}
        </p>

        {!error && (
          <div className="space-y-4">
            {/* Advancing shimmer progress bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#a65f7b] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span>{liveStatus}</span>
                  <span className="inline-flex items-center gap-1 ml-0.5" aria-hidden="true">
                    <span className="shelly-dot" style={{ animationDelay: '0ms' }} />
                    <span className="shelly-dot" style={{ animationDelay: '160ms' }} />
                    <span className="shelly-dot" style={{ animationDelay: '320ms' }} />
                  </span>
                </span>
                <span>{elapsed}s</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-[#fceaf0] overflow-hidden border border-[#f2d6e2]">
                <div
                  className="h-full rounded-full shelly-shimmer-bar transition-[width] duration-700 ease-out"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Live step-by-step checklist */}
            <ul className="rounded-xl border border-[#f2e0e8] bg-[#fffafd] px-4 py-3 text-left space-y-2">
              {stepList.map((label, idx) => {
                const done = idx < activeStepIdx;
                const active = idx === activeStepIdx;
                return (
                  <li
                    key={label}
                    className={`flex items-center gap-2.5 text-xs transition-colors ${
                      done
                        ? 'text-[#356247] font-bold'
                        : active
                          ? 'text-[#a65f7b] font-extrabold'
                          : 'text-[#b299a6] font-semibold'
                    }`}
                  >
                    {done ? (
                      <span className="w-4 h-4 rounded-full bg-[#eef7f1] border border-[#c6e2ce] flex items-center justify-center shrink-0">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                    ) : active ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#a65f7b]" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border border-[#e9d5de] bg-white shrink-0" />
                    )}
                    <span>{label}</span>
                  </li>
                );
              })}
            </ul>

            {/* Live shimmering preview card */}
            <GenerationPreview kind={previewKind} />
          </div>
        )}

        {error && (
          <div className="text-left mb-6">
            <NoticeBanner tone="error" message={error} />
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {error && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[44px] px-5 rounded-xl bg-[#e7a1b9] text-white font-bold text-sm hover:bg-[#a65f7b] transition-colors inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Try again
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[44px] px-5 rounded-xl border border-[#f0dce4] bg-white text-[#84455e] font-bold text-sm hover:bg-[#fceaf0] transition-colors"
            >
              {error ? 'Back to setup' : 'Cancel'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function ProgressRing({
  percent,
  label,
  sublabel,
  size = 128,
}: {
  percent: number;
  label: string;
  sublabel: string;
  size?: number;
}) {
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = c - (clamped / 100) * c;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#f8e3eb"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#e7a1b9"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 0.5s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-2xl font-extrabold text-[#a65f7b] tabular-nums leading-none">{label}</span>
        <span className="text-[11px] font-semibold text-[#8c7380] mt-1">{sublabel}</span>
      </div>
    </div>
  );
}
