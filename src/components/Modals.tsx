import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Globe,
  Keyboard,
  Laptop,
  Monitor,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { ThemePreference, UserProfile } from '../types/chat';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme: ThemePreference;
  onSetTheme: (theme: ThemePreference) => void;
  userProfile: UserProfile;
  onUpdateProfile: (profile: UserProfile) => void;
  onExportAll: () => void;
  onClearAll: () => void;
  conversationCount: number;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  theme,
  onSetTheme,
  userProfile,
  onUpdateProfile,
  onExportAll,
  onClearAll,
  conversationCount,
}) => {
  const [tab, setTab] = useState<'general' | 'profile' | 'shortcuts'>('general');
  const [draftProfile, setDraftProfile] = useState<UserProfile>(userProfile);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  if (!isOpen) return null;

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile(draftProfile);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 id="settings-title" className="font-display text-base font-bold">
            Workspace Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-slate-200 px-5 gap-6 text-xs font-medium dark:border-slate-800">
          <button
            type="button"
            onClick={() => setTab('general')}
            className={`py-3 border-b-2 transition-colors whitespace-nowrap ${
              tab === 'general'
                ? 'border-sky-600 text-sky-700 dark:border-sky-400 dark:text-sky-300'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Appearance & Data
          </button>
          <button
            type="button"
            onClick={() => {
              setDraftProfile(userProfile);
              setTab('profile');
            }}
            className={`flex items-center gap-1.5 py-3 border-b-2 transition-colors whitespace-nowrap ${
              tab === 'profile'
                ? 'border-sky-600 text-sky-700 dark:border-sky-400 dark:text-sky-300'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            <span>Profile & Instructions</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('shortcuts')}
            className={`flex items-center gap-1.5 py-3 border-b-2 transition-colors whitespace-nowrap ${
              tab === 'shortcuts'
                ? 'border-sky-600 text-sky-700 dark:border-sky-400 dark:text-sky-300'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" />
            <span>Keyboard Shortcuts</span>
          </button>
        </div>

        <div className="p-5 max-h-[70vh] overflow-y-auto">
          {tab === 'general' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-semibold">Theme Preference</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Choose your preferred interface appearance.
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2.5">
                  {(
                    [
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'system', label: 'System', icon: Monitor },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = theme === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSetTheme(item.id)}
                        className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                <h3 className="text-sm font-semibold">Conversation Storage</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {conversationCount} conversation{conversationCount === 1 ? '' : 's'} saved locally and synced to workspace storage.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onExportAll}
                    disabled={conversationCount === 0}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export All (JSON)</span>
                  </button>

                  {!confirmClear ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      disabled={conversationCount === 0}
                      className="flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Clear History</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClearAll();
                          setConfirmClear(false);
                        }}
                        className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        Confirm Delete All
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="rounded-xl px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Display Name
                  </label>
                  <input
                    type="text"
                    value={draftProfile.name}
                    onChange={(e) => setDraftProfile({ ...draftProfile, name: e.target.value })}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Workspace Role
                  </label>
                  <input
                    type="text"
                    value={draftProfile.role}
                    onChange={(e) => setDraftProfile({ ...draftProfile, role: e.target.value })}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Custom System Instructions
                </label>
                <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                  Applied to new and active conversations on this workspace.
                </p>
                <textarea
                  rows={4}
                  value={draftProfile.customInstruction}
                  onChange={(e) =>
                    setDraftProfile({ ...draftProfile, customInstruction: e.target.value })
                  }
                  placeholder="Optional instructions for tone, formatting, or domain specialization..."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                {savedNotice ? (
                  <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Profile saved.
                  </span>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                >
                  Save Changes
                </button>
              </div>
            </form>
          )}

          {tab === 'shortcuts' && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {[
                { label: 'Start new conversation', keys: ['Ctrl / ⌘', 'K'] },
                { label: 'Toggle sidebar', keys: ['Ctrl / ⌘', 'B'] },
                { label: 'Send message', keys: ['Enter'] },
                { label: 'Insert newline', keys: ['Shift', 'Enter'] },
                { label: 'Stop streaming or close modal', keys: ['Esc'] },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between py-3 text-xs">
                  <span className="text-slate-700 dark:text-slate-300">{row.label}</span>
                  <div className="flex items-center gap-1">
                    {row.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface RoadmapModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PHASES = [
  {
    phase: 'Phase 1',
    title: 'Core UI, Chat Engine & Theme System',
    status: 'completed' as const,
    summary:
      'ELISA circular brand system, light/dark themes, collapsible searchable sidebar, prompt suggestions, Markdown/KaTeX/code rendering, voice dictation, speech playback, and live Gemini streaming with direct internet search.',
  },
  {
    phase: 'Phase 2',
    title: 'Accounts, Auth & Persistent Database',
    status: 'upcoming' as const,
    summary: 'PostgreSQL/Firebase user authentication, cloud conversation sync, and encrypted storage.',
  },
  {
    phase: 'Phase 3',
    title: 'Multi-Provider AI Routing',
    status: 'upcoming' as const,
    summary: 'Credential verification and unified streaming adapters for OpenAI, Anthropic Claude, and custom endpoints.',
  },
  {
    phase: 'Phase 4',
    title: 'Document Intelligence & Data Analyst',
    status: 'upcoming' as const,
    summary: 'PDF/DOCX/XLSX/PPTX extraction, vector RAG indexing, and sandboxed spreadsheet analytics.',
  },
  {
    phase: 'Phase 5',
    title: 'Voice Studio, Image Studio & Web Research',
    status: 'upcoming' as const,
    summary: 'Real-time voice conversation mode, Gemini image generation/editing, and grounded web research citations.',
  },
  {
    phase: 'Phase 6',
    title: 'Coding Workspace, Agents, Projects & Memory',
    status: 'upcoming' as const,
    summary: 'Specialized multi-step AI agents, project knowledge bases, and user-managed memory controls.',
  },
  {
    phase: 'Phase 7',
    title: 'Subscriptions, Admin Console & Security Audit',
    status: 'upcoming' as const,
    summary: 'Free/Premium tier enforcement, admin telemetry, rate limiting, and audit logs.',
  },
  {
    phase: 'Phase 8',
    title: 'Desktop & Mobile Packaging',
    status: 'upcoming' as const,
    summary: 'Windows (Tauri/Electron) and Android/iOS (Capacitor) cross-platform builds.',
  },
];

export const RoadmapModal: React.FC<RoadmapModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="roadmap-title"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 id="roadmap-title" className="font-display text-base font-bold">
              ELISA-VOICE — Platform Architecture & Rollout
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Transparent module status across the 8-phase engineering plan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close roadmap"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto divide-y divide-slate-100 p-5 dark:divide-slate-800">
          {PHASES.map((item) => (
            <div key={item.phase} className="py-3.5 first:pt-0 last:pb-0 flex items-start gap-3">
              <div className="mt-0.5 shrink-0">
                {item.status === 'completed' ? (
                  <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Clock className="h-4.5 w-4.5 text-slate-400 dark:text-slate-500" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-display font-bold text-slate-900 dark:text-slate-100">
                    {item.phase}: {item.title}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      item.status === 'completed'
                        ? 'font-medium text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {item.status === 'completed' ? 'Active' : 'Scheduled'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {item.summary}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface AppsModalProps {
  isOpen: boolean;
  onClose: () => void;
  publicUrl?: string;
}

export const AppsModal: React.FC<AppsModalProps> = ({ isOpen, onClose, publicUrl }) => {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (!isOpen) return null;

  const websiteUrl =
    publicUrl || (typeof window !== 'undefined' ? window.location.origin : '');

  const copyWebsiteUrl = async () => {
    try {
      await navigator.clipboard.writeText(websiteUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apps-modal-title"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 id="apps-modal-title" className="font-display text-base font-bold">
              Website, Android App & Windows Desktop
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Install ELISA-VOICE across devices with automatic internet connectivity.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[72vh] overflow-y-auto p-5 space-y-4">
          {/* Website Card */}
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Globe className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span>Live Web Application</span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Open this link directly in Chrome, Edge, or Safari on any computer or phone (instead of double-clicking local source files).
            </p>
            <div className="mt-3 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={websiteUrl}
                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              />
              <button
                type="button"
                onClick={copyWebsiteUrl}
                className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 whitespace-nowrap"
              >
                {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedUrl ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
          </div>

          {/* Android App & APK */}
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Smartphone className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <span>Android Mobile App</span>
              </div>
              {isInstallable && !isInstalled && (
                <button
                  type="button"
                  onClick={install}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
                >
                  Install Now
                </button>
              )}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              <strong>Instant Android Install:</strong> Open the website link above in Android Chrome, tap the menu (⋮), and select <strong>Install app</strong> to add ELISA-VOICE as a full-screen app on your home screen.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              <strong>Native Android APK:</strong> Capacitor configuration (<code className="font-mono">capacitor.config.json</code>) and the automated APK build workflow (<code className="font-mono">.github/workflows/build-native-apps.yml</code>) are ready in the project repository so GitHub Actions or Android Studio can compile a signed <code className="font-mono">.apk</code> with Internet permissions enabled.
            </p>
          </div>

          {/* Windows Desktop Protection-Safe Install */}
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Laptop className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span>Windows Desktop App (SmartScreen-Safe)</span>
            </div>
            <div className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                Installing ELISA-VOICE directly via <strong>Microsoft Edge</strong> or <strong>Google Chrome</strong> (Address bar → <strong>Install ELISA-VOICE</strong>) creates a native Windows Start Menu and Taskbar app without triggering Windows Defender SmartScreen warnings. For standalone <code className="font-mono">.exe</code> / <code className="font-mono">.msi</code> distribution, sign the installer via a trusted Windows Code Signing certificate in CI.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
