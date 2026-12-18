import React, { useState } from 'react';
import { Download, ShieldCheck, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleInstallClick()}
        title="Install ELISA-VOICE as a standalone Mobile / Desktop App without 3rd-party APK warnings"
        className="flex h-9 items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0"
      >
        {isInstallable ? <Download className="h-3.5 w-3.5" /> : <Smartphone className="h-3.5 w-3.5" />}
        <span className="hidden xs:inline sm:inline">Install App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
                <h3 className="font-display text-sm font-bold">
                  {isIOS ? 'Install on iPhone / iPad' : 'Direct Android App Install'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                <li>
                  1. Safari toolbar me <strong>Share</strong> icon tap karein.
                </li>
                <li>
                  2. Neeche scroll karke <strong>Add to Home Screen</strong> select karein.
                </li>
                <li>
                  3. Top right me <strong>Add</strong> dabaye — ELISA-VOICE app ready hai.
                </li>
              </ol>
            ) : (
              <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                <p className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
                  <strong>No Harmful 3rd-Party Warning:</strong> Chrome se WebAPK install karne par Play Protect ka unknown/harmful APK popup nahi aata — direct phone me app icon ban jata hai.
                </p>
                <ol className="space-y-1.5">
                  <li>
                    1. Android Chrome me right-top menu (<strong>⋮</strong>) par tap karein.
                  </li>
                  <li>
                    2. <strong>Install app</strong> ya <strong>Add to Home screen</strong> choose karein.
                  </li>
                  <li>
                    3. <strong>Install</strong> tap karein — App Drawer me icon aa jayega aur fullscreen chalega.
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-xl bg-sky-600 py-2.5 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 shadow-md dark:border-yellow-500/40 dark:bg-slate-900 dark:text-yellow-200">
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Offline Mode — Cached workspace loaded.</span>
    </div>
  );
};
