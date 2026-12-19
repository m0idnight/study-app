import { useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, RefreshCw, Sparkles } from 'lucide-react';
import type { AppRoute, StudySet, SummaryFormat, SummaryLength, SummaryRecord } from '../types/shelly';
import { formatRelativeDate, getSetSources } from '../lib/storage';
import { MarkdownNotesView } from '../components/MarkdownNotesView';
import { GeneratingState, NoticeBanner } from '../components/ShellyPrimitives';

interface SummaryPageProps {
  set: StudySet;
  mode: 'view' | 'setup' | 'generating';
  onNavigate: (route: AppRoute) => void;
  onSaveSummary: (setId: string, summary: SummaryRecord) => void;
}

const LENGTH_OPTIONS: Array<{ value: SummaryLength; label: string; desc: string }> = [
  { value: 'quick', label: 'Quick', desc: 'Concise definitions and core facts.' },
  { value: 'balanced', label: 'Balanced', desc: 'Clear explanations without fluff.' },
  { value: 'detailed', label: 'Detailed', desc: 'Thorough coverage with examples.' },
];

const FORMAT_OPTIONS: Array<{ value: SummaryFormat; label: string; desc: string }> = [
  { value: 'organized', label: 'Organized', desc: 'Headings, explanations, and bullets.' },
  { value: 'key_points', label: 'Key Points', desc: 'High-yield bullet takeaways.' },
  { value: 'exam_revision', label: 'Exam Revision', desc: 'Definitions, comparisons, and bold terms.' },
  { value: 'table', label: 'Table Notes', desc: 'Multi-section Concept / Explanation / Details tables.' },
];

export function SummaryPage({ set, mode, onNavigate, onSaveSummary }: SummaryPageProps) {
  const [length, setLength] = useState<SummaryLength>(set.summary?.length ?? 'balanced');
  const [format, setFormat] = useState<SummaryFormat>(set.summary?.format ?? 'organized');
  const [focus, setFocus] = useState(set.summary?.focus ?? '');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const inFlightRef = useRef(false);

  const sources = getSetSources(set);

  const runGenerate = async () => {
    if (inFlightRef.current) return;
    if (sources.length === 0) {
      setError('Add at least one study file or pasted notes before generating study notes.');
      onNavigate({ page: 'summary', id: set.id, mode: 'setup' });
      return;
    }

    inFlightRef.current = true;
    setError(null);
    onNavigate({ page: 'summary', id: set.id, mode: 'generating' });

    try {
      const res = await fetch('/api/ai/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sources, length, format, focus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate study notes right now.');
      }
      if (!data.summary) {
        throw new Error('Shelly returned empty notes. Please try again.');
      }

      onSaveSummary(set.id, {
        markdown: data.summary,
        length,
        format,
        focus,
        updatedAt: new Date().toISOString(),
      });
      onNavigate({ page: 'summary', id: set.id, mode: 'view' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong while generating notes.');
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleCopy = async () => {
    if (!set.summary?.markdown) return;
    try {
      await navigator.clipboard.writeText(set.summary.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  if (mode === 'generating') {
    return (
      <GeneratingState
        title="Writing your study notes"
        subtitle={`Shelly is reading ${sources.length} ${sources.length === 1 ? 'source' : 'sources'} to craft clear ${format.replace('_', ' ')} notes.`}
        previewKind="notes"
        steps={[
          'Reading your study materials',
          'Pulling out definitions, formulas, and key facts',
          `Structuring your ${format.replace('_', ' ')} notes`,
          'Checking clarity and formatting',
        ]}
        error={error}
        onRetry={runGenerate}
        onCancel={() => {
          setError(null);
          onNavigate({ page: 'summary', id: set.id, mode: 'setup' });
        }}
      />
    );
  }

  if (mode === 'setup' || !set.summary) {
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

        <header className="space-y-2">
          <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b]">
            Study Notes Setup
          </p>
          <h1 className="shelly-display text-3xl sm:text-4xl font-semibold text-[#594650]">
            Summarize your materials
          </h1>
          <p className="text-sm sm:text-base text-[#8c7380] leading-relaxed">
            Choose the length and layout you prefer for <strong>{set.title}</strong>. Every detail stays grounded in your uploaded files.
          </p>
        </header>

        {error && <NoticeBanner tone="error" message={error} onDismiss={() => setError(null)} />}

        <div className="shelly-card p-6 space-y-6">
          {/* Length */}
          <div>
            <h2 className="text-sm font-extrabold text-[#594650] mb-3">Note length</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {LENGTH_OPTIONS.map((opt) => {
                const active = length === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setLength(opt.value)}
                    className={`p-4 rounded-2xl border text-left transition-all ${
                      active
                        ? 'border-[#a65f7b] bg-[#fff3f6]'
                        : 'border-[#f0dce4] bg-[#fffdfb] hover:border-[#e7a1b9]'
                    }`}
                  >
                    <p className="text-sm font-extrabold text-[#594650]">{opt.label}</p>
                    <p className="text-xs text-[#8c7380] mt-1 leading-relaxed">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Format */}
          <div>
            <h2 className="text-sm font-extrabold text-[#594650] mb-3">Note format</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {FORMAT_OPTIONS.map((opt) => {
                const active = format === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFormat(opt.value)}
                    className={`p-4 rounded-2xl border text-left transition-all ${
                      active
                        ? 'border-[#a65f7b] bg-[#fff3f6]'
                        : 'border-[#f0dce4] bg-[#fffdfb] hover:border-[#e7a1b9]'
                    }`}
                  >
                    <p className="text-sm font-extrabold text-[#594650]">{opt.label}</p>
                    <p className="text-xs text-[#8c7380] mt-1 leading-relaxed">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Focus Instructions */}
          <div>
            <label htmlFor="summary-focus" className="block text-sm font-extrabold text-[#594650] mb-1.5">
              Focus or topic instructions <span className="font-normal text-[#8c7380]">(optional)</span>
            </label>
            <textarea
              id="summary-focus"
              rows={3}
              maxLength={800}
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              placeholder="e.g., Pay extra attention to definitions, dates, and differences between mitosis and meiosis."
              className="w-full p-4 rounded-xl border border-[#f0dce4] bg-[#fffafd] text-sm text-[#594650] placeholder:text-[#b299a6] focus:border-[#e7a1b9] focus:bg-white"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#f7eaef]">
            {set.summary ? (
              <button
                type="button"
                onClick={() => onNavigate({ page: 'summary', id: set.id, mode: 'view' })}
                className="text-sm font-bold text-[#8c7380] hover:text-[#594650]"
              >
                View saved notes
              </button>
            ) : (
              <span className="text-xs text-[#8c7380]">
                {sources.length} {sources.length === 1 ? 'source' : 'sources'} ready
              </span>
            )}
            <button
              type="button"
              onClick={runGenerate}
              disabled={sources.length === 0}
              className="min-h-[46px] px-6 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e] transition-colors inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>{set.summary ? 'Regenerate notes' : 'Generate study notes'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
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
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-[#f0dce4] bg-white text-xs font-bold text-[#84455e] hover:bg-[#fceaf0]"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'summary', id: set.id, mode: 'setup' })}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#a65f7b] text-white text-xs font-bold hover:bg-[#84455e]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Customize &amp; regenerate</span>
          </button>
        </div>
      </div>

      <article className="shelly-card p-6 sm:p-10">
        <header className="mb-6 pb-5 border-b border-[#f0dce4]">
          <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#a65f7b] mb-1">
            Study Notes · {set.summary.format.replace('_', ' ')} · {set.summary.length}
          </p>
          <h1 className="shelly-display text-3xl sm:text-4xl font-semibold text-[#594650]">
            {set.title}
          </h1>
          <p className="text-xs text-[#8c7380] mt-2">
            Updated {formatRelativeDate(set.summary.updatedAt)}
            {set.summary.focus ? ` · Focus: ${set.summary.focus}` : ''}
          </p>
        </header>

        <MarkdownNotesView markdown={set.summary.markdown} />
      </article>
    </div>
  );
}
