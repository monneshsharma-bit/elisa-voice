import React from 'react';
import { LogIn, Sparkles, X } from 'lucide-react';

interface GuestReminderBannerProps {
  visible: boolean;
  messageCount?: number;
  variant?: 'inline' | 'toast';
  onSignIn: () => void;
  onDismiss: () => void;
}

export const GuestReminderBanner: React.FC<GuestReminderBannerProps> = ({
  visible,
  messageCount = 0,
  variant = 'inline',
  onSignIn,
  onDismiss,
}) => {
  if (!visible) return null;

  if (variant === 'toast') {
    return (
      <div
        role="status"
        className="fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-sky-200 bg-white/95 p-4 text-slate-900 shadow-2xl backdrop-blur-md dark:border-sky-800/70 dark:bg-slate-900/95 dark:text-slate-100"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-600 dark:bg-sky-900/50 dark:text-sky-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-slate-900 dark:text-white">
              Enjoying ELISA Voice?
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              Sign in with Google to unlock image generation, photo editing, file uploads, video creation, advanced voice and more.
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
              >
                <LogIn className="h-3 w-3" />
                <span>Sign in with Google</span>
              </button>
              <button
                type="button"
                onClick={onDismiss}
                className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                Maybe later
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss login reminder"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200/80 bg-sky-50/85 px-3 py-2 text-xs text-slate-800 sm:px-4 dark:border-sky-800/50 dark:bg-sky-950/35 dark:text-slate-100">
      <div className="flex min-w-0 items-center gap-2">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
        <span className="truncate">
          <strong>Guest Mode (Text-only)</strong>
          {messageCount > 0 ? ` · ${messageCount} msgs` : ''} — Sign in with Google to unlock uploads, images, video, audio &amp; Deep Research.
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onSignIn}
          className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
        >
          <LogIn className="h-3 w-3" />
          <span>Sign in</span>
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss guest banner"
          className="rounded-lg p-1 text-slate-500 hover:bg-sky-100 dark:text-slate-400 dark:hover:bg-sky-900/50"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
