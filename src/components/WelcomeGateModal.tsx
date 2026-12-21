import React, { useState } from 'react';
import {
  ArrowRight,
  FileUp,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  Mic,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { ElisaLogo } from './ElisaLogo';
import { signInWithGoogleFirebase } from '../lib/firebase';
import type { LegalDocTab } from './LegalModal';

interface WelcomeGateModalProps {
  isOpen: boolean;
  onContinueAsGuest: () => void;
  onAuthSuccess: () => void;
  onOpenLegal: (tab: LegalDocTab) => void;
}

function mapAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before finishing.';
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Popup was blocked. Please allow popups and try again.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    return `Domain (${typeof window !== 'undefined' ? window.location.hostname : 'this site'}) is not authorized in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  return raw || 'Google sign-in failed. Please try again.';
}

export const WelcomeGateModal: React.FC<WelcomeGateModalProps> = ({
  isOpen,
  onContinueAsGuest,
  onAuthSuccess,
  onOpenLegal,
}) => {
  const [busy, setBusy] = useState<'signin' | 'create' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleGoogleAuth = async (mode: 'signin' | 'create') => {
    setBusy(mode);
    setErrorMsg(null);
    try {
      const user = await signInWithGoogleFirebase();
      if (user) {
        onAuthSuccess();
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-gate-title"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200/80 bg-white text-slate-900 shadow-2xl dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-100">
        <div
          className="px-6 pt-7 pb-5 text-center"
          style={{
            background:
              'linear-gradient(135deg, rgba(14,165,233,0.12) 0%, rgba(99,102,241,0.10) 55%, rgba(250,204,21,0.10) 100%)',
          }}
        >
          <div className="mx-auto mb-3 flex items-center justify-center gap-3">
            <ElisaLogo size={54} />
          </div>
          <h1
            id="welcome-gate-title"
            className="font-display text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white"
          >
            ELISA VOICE
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
            Your multimodal AI assistant for chat, research, files, media &amp; live voice.
          </p>
        </div>

        <div className="space-y-4 p-6">
          <div className="grid grid-cols-2 gap-2.5 text-[11px]">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50">
              <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                <MessageSquareText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Guest Mode</span>
              </div>
              <p className="mt-1 text-slate-600 dark:text-slate-400">
                Free text-only Q&amp;A and conversations without login.
              </p>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 dark:border-sky-800/60 dark:bg-sky-950/35">
              <div className="flex items-center gap-1.5 font-bold text-sky-900 dark:text-sky-200">
                <Sparkles className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Google Account</span>
              </div>
              <p className="mt-1 text-sky-800/90 dark:text-sky-300/90">
                Unlocks uploads, images, video, audio, Deep Research &amp; docs.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <FileUp className="h-3 w-3 text-emerald-500" /> Files &amp; Docs
            </span>
            <span className="inline-flex items-center gap-1">
              <ImageIcon className="h-3 w-3 text-indigo-500" /> Image &amp; Video
            </span>
            <span className="inline-flex items-center gap-1">
              <Mic className="h-3 w-3 text-amber-500" /> Live Voice
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3 w-3 text-sky-500" /> Secured by Google
            </span>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleGoogleAuth('signin')}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-sky-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950"
            >
              {busy === 'signin' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1H12v2.9h5.35c-.24 1.4-1.64 4.1-5.35 4.1a5.98 5.98 0 0 1 0-11.96c1.7 0 2.84.72 3.49 1.35l2.38-2.3C16.34 3.74 14.37 2.9 12 2.9a9.1 9.1 0 1 0 0 18.2c5.25 0 8.74-3.69 8.74-8.89 0-.6-.06-1.06-.14-1.11Z"
                  />
                </svg>
              )}
              <span>Sign in with Google</span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleGoogleAuth('create')}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              {busy === 'create' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              )}
              <span>Create Account</span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={onContinueAsGuest}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <span>Continue as Guest (Text-only)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">
            By continuing, you agree to our{' '}
            <button
              type="button"
              onClick={() => onOpenLegal('privacy')}
              className="underline hover:text-sky-600 dark:hover:text-sky-400"
            >
              Privacy Policy
            </button>{' '}
            and{' '}
            <button
              type="button"
              onClick={() => onOpenLegal('terms')}
              className="underline hover:text-sky-600 dark:hover:text-sky-400"
            >
              Terms of Service
            </button>
            .
          </p>
        </div>
      </div>
    </div>
  );
};
