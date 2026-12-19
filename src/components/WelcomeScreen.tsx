import React from 'react';
import { ArrowUpRight, Code2, FileSpreadsheet, Globe, Layers } from 'lucide-react';
import { ElisaLogo } from './ElisaLogo';

interface PromptSuggestion {
  category: string;
  title: string;
  prompt: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SUGGESTIONS: PromptSuggestion[] = [
  {
    category: 'Live Web Research',
    title: 'Latest breakthroughs in AI & software',
    prompt:
      'Search the web for the latest major developments in AI models and web platform engineering this month, and summarize the top takeaways with source links.',
    icon: Globe,
  },
  {
    category: 'Architecture & Strategy',
    title: 'Design a scalable multi-region API',
    prompt:
      'Architect a production-ready multi-region REST and WebSocket gateway with rate limiting, zero-downtime deployments, and observability. Present the architecture in a clean comparison table.',
    icon: Layers,
  },
  {
    category: 'Code & Engineering',
    title: 'Write a streaming SSE parser in TypeScript',
    prompt:
      'Write a resilient TypeScript utility for parsing Server-Sent Events (SSE) streams using Fetch and AbortController, including clean error propagation and unit test cases.',
    icon: Code2,
  },
  {
    category: 'Data & Executive Brief',
    title: 'Structure a quarterly SaaS metrics review',
    prompt:
      'Create an executive SaaS KPI framework covering Net Revenue Retention, CAC payback, gross margin, and cohort retention with benchmark formulas.',
    icon: FileSpreadsheet,
  },
];

export const WelcomeScreen: React.FC = () => {
  return (
    <div className="flex min-h-full w-full flex-col items-center justify-center px-4 py-8 sm:px-8">
      {/* Restored ELISA-VOICE Logo Lockup above greeting */}
      <div
        className="mb-5 inline-flex items-center gap-3 rounded-full px-4 py-2 shadow-xs ring-1"
        style={{
          backgroundColor: 'var(--elisa-surface-bg)',
          borderColor: 'var(--elisa-border-tint)',
          boxShadow: '0 2px 12px -4px var(--elisa-primary-ring)',
        }}
      >
        <ElisaLogo size={42} />
        <span className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">
          ELISA-VOICE
        </span>
      </div>

      <h1
        className="text-center font-display text-2xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100"
        style={{ textWrap: 'balance' }}
      >
        Hi, how can I help you today?
      </h1>
    </div>
  );
};

interface PromptSuggestionsGridProps {
  onSelectPrompt: (prompt: string) => void;
}

export const PromptSuggestionsGrid: React.FC<PromptSuggestionsGridProps> = ({
  onSelectPrompt,
}) => {
  return (
    <div className="w-full shrink-0 px-1.5 pb-3 sm:px-2.5">
      <div className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-left">
        {SUGGESTIONS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.title}
              type="button"
              onClick={() => onSelectPrompt(item.prompt)}
              className="group flex flex-col justify-between rounded-xl border px-3.5 py-3 text-left transition-all duration-150 hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2"
              style={{
                backgroundColor: 'var(--elisa-surface-bg)',
                borderColor: 'var(--elisa-border-tint)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.category}</span>
                </div>
                <ArrowUpRight
                  className="h-3.5 w-3.5 shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
                  style={{ color: 'var(--elisa-primary)' }}
                />
              </div>
              <div className="mt-1.5 font-display text-[13px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
                {item.title}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
