import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Loader2,
  Lock,
  LogOut,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  deleteCurrentUserAccount,
  signInWithGoogleFirebase,
  signOutFirebase,
} from '../lib/firebase';
import { ElisaLogo } from './ElisaLogo';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  firebaseUid: string | null;
  firebaseUserEmail: string | null;
  firebaseUserName?: string | null;
  firebaseUserPhoto?: string | null;
  onAccountDeleted?: () => void;
}

function mapAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completing login.';
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Popup was blocked by your browser. Allow popups for Google sign-in.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    return `Current domain (${typeof window !== 'undefined' ? window.location.hostname : 'this app'}) is not listed in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  return raw || 'Google authentication failed. Please try again.';
}

const ACCESS_ROWS: Array<{ label: string; guest: boolean; loggedIn: boolean }> = [
  { label: 'Text chat & general Q&A', guest: true, loggedIn: true },
  { label: 'Image / PDF / Word / Excel uploads', guest: false, loggedIn: true },
  { label: 'Image generation & editing', guest: false, loggedIn: true },
  { label: 'Video & audio generation', guest: false, loggedIn: true },
  { label: 'Advanced Live Voice & camera', guest: false, loggedIn: true },
  { label: 'Deep Research & downloadable docs', guest: false, loggedIn: true },
  { label: 'Code & website project creation', guest: false, loggedIn: true },
];

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  firebaseUid,
  firebaseUserEmail,
  firebaseUserName,
  firebaseUserPhoto,
  onAccountDeleted,
}) => {
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setErrorMsg(null);
      setStatusMsg(null);
      setConfirmDelete(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleGoogleLogin = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const user = await signInWithGoogleFirebase();
      if (user) {
        setStatusMsg(`Signed in as ${user.email || user.displayName || 'Google User'}`);
      }
    } catch (err: unknown) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await signOutFirebase();
      setStatusMsg('Signed out. You are now in Guest Mode (text-only).');
    } catch (err: unknown) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteCurrentUserAccount();
      setConfirmDelete(false);
      onAccountDeleted?.();
      setStatusMsg('Your ELISA account and synced cloud data were permanently deleted.');
    } catch (err: unknown) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ElisaLogo size={28} />
            <div>
              <h2 id="auth-modal-title" className="font-display text-base font-bold">
                ELISA Account &amp; Access
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Google OAuth / Firebase Authentication
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close login modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="max-h-[80vh] overflow-y-auto p-5 space-y-4">
          {firebaseUid ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                <div className="flex items-center gap-3">
                  {firebaseUserPhoto ? (
                    <img
                      src={firebaseUserPhoto}
                      alt={firebaseUserName || 'Profile'}
                      referrerPolicy="no-referrer"
                      className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-emerald-400/70"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-base font-bold text-white">
                      {(firebaseUserName || firebaseUserEmail || 'E').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Registered Account</span>
                    </div>
                    <div className="mt-0.5 truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                      {firebaseUserName || 'ELISA User'}
                    </div>
                    <div className="truncate text-xs text-slate-600 dark:text-slate-400">
                      {firebaseUserEmail || 'Verified Google Account'}
                    </div>
                  </div>
                </div>
              </div>

              {confirmDelete ? (
                <div className="rounded-xl border border-red-300 bg-red-50/90 p-3.5 text-xs dark:border-red-900/70 dark:bg-red-950/40">
                  <p className="font-semibold text-red-800 dark:text-red-200">
                    Permanently delete your account &amp; synced cloud data?
                  </p>
                  <p className="mt-1 text-red-700/90 dark:text-red-300/90">
                    You may be asked to re-confirm with Google. This cannot be undone.
                  </p>
                  <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteAccount()}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                      <span>Delete Permanently</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1 rounded-xl border border-red-200 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete Account</span>
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSignOut()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
                    >
                      Continue
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                You are browsing in <strong>Guest Mode (text-only)</strong>. Sign in or create an account with Google to unlock uploads, media generation, Deep Research, documents, and cloud sync.
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleLogin()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
              >
                {busy ? (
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
                disabled={busy}
                onClick={() => void handleGoogleLogin()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <UserPlus className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Create Account</span>
              </button>
            </div>
          )}

          {/* Access levels matrix */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
            {firebaseUid ? (
              <>
                <div className="mb-2 grid grid-cols-[1fr_92px] text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <span>Feature</span>
                  <span className="text-center text-emerald-700 dark:text-emerald-400">Free Access</span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  {ACCESS_ROWS.map((row) => (
                    <div key={row.label} className="grid grid-cols-[1fr_92px] items-center">
                      <span className="text-slate-700 dark:text-slate-300">{row.label}</span>
                      <span className="flex items-center justify-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                        <Check className="h-3.5 w-3.5" />
                        <span className="text-[10px]">₹0</span>
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="mb-2 grid grid-cols-[1fr_54px_76px] text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <span>Feature</span>
                  <span className="text-center">Guest</span>
                  <span className="text-center">Free Sign-In</span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  {ACCESS_ROWS.map((row) => (
                    <div key={row.label} className="grid grid-cols-[1fr_54px_76px] items-center">
                      <span className="text-slate-700 dark:text-slate-300">{row.label}</span>
                      <span className="flex justify-center">
                        {row.guest ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Lock className="h-3 w-3 text-slate-400" />
                        )}
                      </span>
                      <span className="flex justify-center">
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {statusMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
              {statusMsg}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              {errorMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
