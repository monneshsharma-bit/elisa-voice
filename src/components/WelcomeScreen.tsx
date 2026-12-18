import React from 'react';
import { ArrowUpRight, Code2, FileSpreadsheet, Globe, Layers } from 'lucide-react';
import { ElisaLogo } from './ElisaLogo';
import { isPersonalizedUserName } from '../lib/nameExtractor';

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

interface WelcomeScreenProps {
  userName?: string;
  onSelectPrompt: (prompt: string) => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ userName, onSelectPrompt }) => {
  const hasName = isPersonalizedUserName(userName);

  return (
    <div className="flex min-h-full w-full flex-col items-center px-4 py-6 sm:px-8 sm:py-8">
      <div className="my-auto w-full max-w-3xl flex flex-col items-center text-center">
        {/* Circular ELISA Logo */}
        <div className="mb-5 rounded-full p-1.5 ring-1 ring-sky-500/20 bg-white shadow-sm dark:bg-slate-900 dark:ring-sky-400/20">
          <ElisaLogo size={68} />
        </div>

        {/* Platform Heading & Tagline */}
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">
          ELISA-VOICE
        </h1>
        <p className="mt-1.5 text-sm font-medium text-sky-700 dark:text-sky-400">
          One Platform. Unlimited Intelligence.
        </p>

        {/* Primary Greeting */}
        <h2
          className="mt-7 font-display text-2xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100"
          style={{ textWrap: 'balance' }}
        >
          {hasName ? `Hi ${userName}, how can I help you today?` : 'How can I help you today?'}
        </h2>

        {/* Intelligent Prompt Suggestions Grid */}
        <div className="mt-9 grid w-full grid-cols-1 gap-3 sm:grid-cols-2 text-left">
          {SUGGESTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.title}
                type="button"
                onClick={() => onSelectPrompt(item.prompt)}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-all duration-150 hover:border-sky-400/80 hover:bg-sky-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-slate-800 dark:bg-slate-900/75 dark:hover:border-sky-500/60 dark:hover:bg-slate-800/80"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <Icon className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                    <span>{item.category}</span>
                  </div>
                  <ArrowUpRight className="h-4 w-4 text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 group-hover:text-sky-600 dark:group-hover:text-sky-400" />
                </div>
                <div className="mt-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {item.title}
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {item.prompt}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
