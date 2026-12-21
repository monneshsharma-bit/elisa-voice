import React, { useState } from 'react';
import { Loader2, Lock, UserPlus, X } from 'lucide-react';
import { signInWithGoogleFirebase } from '../lib/firebase';
import { ElisaLogo } from './ElisaLogo';

interface LoginRequiredModalProps {
  isOpen: boolean;
  featureLabel?: string;
  onCancel: () => void;
  onSuccess: () => void;
}

function mapAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completing login.';
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Popup was blocked by your browser. Please allow popups to sign in.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    return `Domain (${typeof window !== 'undefined' ? window.location.hostname : 'this app'}) must be added under Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  return raw || 'Google sign-in failed. Please try again.';
}

export const LoginRequiredModal: React.FC<LoginRequiredModalProps> = ({
  isOpen,
  featureLabel,
  onCancel,
  onSuccess,
}) => {
  const [busy, setBusy] = useState<'signin' | 'create' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAuth = async (mode: 'signin' | 'create') => {
    setBusy(mode);
    setErrorMsg(null);
    try {
      const user = await signInWithGoogleFirebase();
      if (user) {
        onSuccess();
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-required-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ElisaLogo size={26} />
            <h2
              id="login-required-title"
              className="flex items-center gap-1.5 font-display text-base font-bold"
            >
              <Lock className="h-4 w-4 text-amber-500" />
              <span>Login Required!</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel login prompt"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {featureLabel && (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              <Lock className="h-3 w-3" />
              <span>Locked for Guests: {featureLabel}</span>
            </div>
          )}

          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            Please sign in to your ELISA account to upload files, analyze images, access advanced AI tools and use all ELISA Voice features.
          </p>
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Sign in with Google to continue.
          </p>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleAuth('signin')}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-700 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950"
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
              onClick={() => void handleAuth('create')}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              {busy === 'create' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UserPlus className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              )}
              <span>Create Account</span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={onCancel}
              className="w-full rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
