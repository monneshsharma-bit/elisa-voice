import React, { useEffect, useState } from 'react';
import {
  Brain,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Download,
  Edit3,
  FolderOpen,
  Globe,
  KeyRound,
  Keyboard,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  User,
  X,
} from 'lucide-react';
import {
  AvatarSettings,
  MemoryCategory,
  MemoryItem,
  ProviderOption,
  ThemePreference,
  UserProfile,
  VaultProviderKey,
  VaultStatusResponse,
  WorkspaceLanguage,
} from '../types/chat';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AvatarSettingsPanel } from './AvatarSettingsPanel';
import { speakWithElisaVoice } from '../lib/avatarSettings';
import { stripSensitiveFromMemory } from '../lib/memoryManager';
import { apiUrl } from '../lib/nameExtractor';
import { signInWithGoogleFirebase, signOutFirebase } from '../lib/firebase';

export type SettingsTab = 'general' | 'vault' | 'memory' | 'avatar' | 'profile' | 'shortcuts';

interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: SettingsTab;
  onClose: () => void;
  theme: ThemePreference;
  onSetTheme: (theme: ThemePreference) => void;
  userProfile: UserProfile;
  onUpdateProfile: (profile: UserProfile) => void;
  avatarSettings: AvatarSettings;
  onUpdateAvatarSettings: (settings: AvatarSettings) => void;
  onExportAll: () => void;
  onClearAll: () => void;
  conversationCount: number;
  providers: ProviderOption[];
  onRefreshProviders: () => Promise<void>;
  memories: MemoryItem[];
  memoryEnabled: boolean;
  onToggleMemoryEnabled: (next: boolean) => void;
  onUpdateMemories: (next: MemoryItem[]) => void;
  firebaseUid: string | null;
  firebaseUserEmail: string | null;
  onOpenAuth?: () => void;
  onSyncNow: () => Promise<{ ok: boolean; message: string }>;
  lastCloudSyncAt: number | null;
  workspaceLanguage?: WorkspaceLanguage;
  onChangeLanguage?: (lang: WorkspaceLanguage) => void;
}

const VAULT_FIELDS: Array<{
  key: VaultProviderKey;
  testProvider: 'gemini' | 'openai' | 'anthropic' | 'ollama' | 'sd';
  label: string;
  placeholder: string;
  hint: string;
  isUrl?: boolean;
}> = [
  {
    key: 'GEMINI_API_KEY',
    testProvider: 'gemini',
    label: 'Google Gemini API Key',
    placeholder: 'AIza...',
    hint: 'Free Tier supported (recommended default). Get free key at Google AI Studio.',
  },
  {
    key: 'OPENAI_API_KEY',
    testProvider: 'openai',
    label: 'OpenAI API Key (Optional GPT-4o)',
    placeholder: 'sk-...',
    hint: 'Requires your own paid OpenAI API key. Billed directly to your OpenAI account.',
  },
  {
    key: 'ANTHROPIC_API_KEY',
    testProvider: 'anthropic',
    label: 'Anthropic Claude API Key (Optional)',
    placeholder: 'sk-ant-...',
    hint: 'Requires your own Anthropic API key. Never synced to cloud.',
  },
  {
    key: 'OLLAMA_BASE_URL',
    testProvider: 'ollama',
    label: 'Local Ollama Endpoint (Free Offline AI)',
    placeholder: 'http://127.0.0.1:11434',
    hint: '100% local & free on Windows. Must stay localhost / 127.0.0.1.',
    isUrl: true,
  },
  {
    key: 'SD_WEBUI_URL',
    testProvider: 'sd',
    label: 'Local Stable Diffusion WebUI URL (Optional)',
    placeholder: 'http://127.0.0.1:7860',
    hint: 'Local AUTOMATIC1111 / Forge started with --api for Image Studio.',
    isUrl: true,
  },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab = 'general',
  onClose,
  theme,
  onSetTheme,
  userProfile,
  onUpdateProfile,
  avatarSettings,
  onUpdateAvatarSettings,
  onExportAll,
  onClearAll,
  conversationCount,
  providers,
  onRefreshProviders,
  memories,
  memoryEnabled,
  onToggleMemoryEnabled,
  onUpdateMemories,
  firebaseUid,
  firebaseUserEmail,
  onOpenAuth,
  onSyncNow,
  lastCloudSyncAt,
  workspaceLanguage = 'auto',
  onChangeLanguage,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [draftProfile, setDraftProfile] = useState<UserProfile>(userProfile);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  // Vault state
  const [vaultStatus, setVaultStatus] = useState<VaultStatusResponse | null>(null);
  const [vaultDrafts, setVaultDrafts] = useState<Partial<Record<VaultProviderKey, string>>>({});
  const [vaultMsg, setVaultMsg] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);

  // Memory state
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCat, setNewMemoryCat] = useState<MemoryCategory>('preference');
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemText, setEditingMemText] = useState('');

  // Lock & Cloud Sync state
  const [lockEnabled, setLockEnabled] = useState(false);
  const [newLockPass, setNewLockPass] = useState('');
  const [curLockPass, setCurLockPass] = useState('');
  const [lockMsg, setLockMsg] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const hasDesktopVault =
    typeof window !== 'undefined' && Boolean(window.elisaDesktop?.vault);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    if (window.elisaDesktop?.vault) {
      void window.elisaDesktop.vault.getStatus().then(setVaultStatus).catch(() => {});
    }
    void fetch(apiUrl('/api/profile-lock/status'))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { enabled?: boolean } | null) => {
        if (d && typeof d.enabled === 'boolean') setLockEnabled(d.enabled);
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile(draftProfile);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleSaveVaultKey = async (key: VaultProviderKey) => {
    const val = (vaultDrafts[key] || '').trim();
    if (!val || !window.elisaDesktop?.vault) return;
    setVaultMsg(null);
    const res = await window.elisaDesktop.vault.setKey(key, val);
    if (!res.ok) {
      setVaultMsg(res.error || 'Failed to save credential.');
      return;
    }
    if (res.status) setVaultStatus(res.status);
    setVaultDrafts((prev) => ({ ...prev, [key]: '' }));
    setVaultMsg(`Saved ${key} encrypted via Windows DPAPI Vault.`);
    await onRefreshProviders();
  };

  const handleDeleteVaultKey = async (key: VaultProviderKey) => {
    if (!window.elisaDesktop?.vault) return;
    const res = await window.elisaDesktop.vault.deleteKey(key);
    if (res.status) setVaultStatus(res.status);
    setVaultMsg(`Removed ${key} from Windows Vault.`);
    await onRefreshProviders();
  };

  const handleTestProvider = async (
    provider: 'gemini' | 'openai' | 'anthropic' | 'ollama' | 'sd'
  ) => {
    setTestingProvider(provider);
    setVaultMsg(null);
    try {
      if (window.elisaDesktop?.vault) {
        const res = await window.elisaDesktop.vault.testProvider(provider);
        setVaultMsg(res.message);
      } else {
        const res = await fetch(apiUrl('/api/providers/test'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider }),
        });
        const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
        setVaultMsg(data.message || data.error || 'Verification complete.');
      }
      await onRefreshProviders();
    } catch {
      setVaultMsg('Failed to reach provider verification endpoint.');
    } finally {
      setTestingProvider(null);
    }
  };

  const handleAddMemory = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = stripSensitiveFromMemory(newMemoryText);
    if (!cleaned || cleaned.length < 3) return;
    const now = Date.now();
    onUpdateMemories([
      {
        id: `mem-${now}-${Math.random().toString(36).slice(2, 6)}`,
        category: newMemoryCat,
        content: cleaned.slice(0, 320),
        enabled: true,
        createdAt: now,
        updatedAt: now,
      },
      ...memories,
    ]);
    setNewMemoryText('');
  };

  const handleSetLock = async (e: React.FormEvent) => {
    e.preventDefault();
    setLockMsg(null);
    try {
      const res = await fetch(apiUrl('/api/profile-lock/set'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: newLockPass,
          currentPassword: curLockPass || undefined,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setLockMsg(data.error || 'Unable to set profile lock.');
        return;
      }
      setLockEnabled(true);
      setNewLockPass('');
      setCurLockPass('');
      setLockMsg('Local profile lock enabled (salted scrypt hash stored on this PC).');
    } catch {
      setLockMsg('Server unavailable to update lock.');
    }
  };

  const handleRemoveLock = async () => {
    setLockMsg(null);
    try {
      const res = await fetch(apiUrl('/api/profile-lock/remove'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: curLockPass }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setLockMsg(data.error || 'Enter current password to remove lock.');
        return;
      }
      setLockEnabled(false);
      setCurLockPass('');
      setLockMsg('Local profile password lock removed.');
    } catch {
      setLockMsg('Server unavailable.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 id="settings-title" className="font-display text-base font-bold">
            ELISA-VOICE 2.0 Settings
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

        <div className="flex overflow-x-auto border-b border-slate-200 px-5 gap-4 text-xs font-medium dark:border-slate-800">
          {(
            [
              { id: 'general', label: 'Appearance', icon: Monitor },
              { id: 'vault', label: 'API Keys & AI', icon: KeyRound },
              { id: 'memory', label: `Memory (${memories.length})`, icon: Brain },
              { id: 'avatar', label: 'Voice & Avatar', icon: Sparkles },
              { id: 'profile', label: 'Security & Sync', icon: ShieldCheck },
              { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'profile') setDraftProfile(userProfile);
                  setTab(item.id);
                }}
                className={`flex items-center gap-1.5 py-3 border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-sky-600 text-sky-700 dark:border-sky-400 dark:text-sky-300'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-5 max-h-[72vh] overflow-y-auto">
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

              {onChangeLanguage && (
                <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                  <h3 className="text-sm font-semibold">Chat &amp; Voice Language</h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Controls how ELISA replies across text chat, Gemini Live Voice, and singing prompts.
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      [
                        { id: 'auto', label: 'Auto Detect' },
                        { id: 'en', label: 'English' },
                        { id: 'hi', label: 'हिंदी (Hindi)' },
                        { id: 'hinglish', label: 'Hinglish' },
                      ] as const
                    ).map((langOpt) => {
                      const active = workspaceLanguage === langOpt.id;
                      return (
                        <button
                          key={langOpt.id}
                          type="button"
                          onClick={() => onChangeLanguage(langOpt.id)}
                          className={`rounded-xl border py-2 px-3 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          {langOpt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                <h3 className="text-sm font-semibold">Conversation Storage</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {conversationCount} conversation{conversationCount === 1 ? '' : 's'} saved locally.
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

          {tab === 'vault' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">
                      {hasDesktopVault
                        ? 'Windows DPAPI Encrypted Key Vault'
                        : 'Multi-Provider AI Credentials'}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {hasDesktopVault
                        ? `Keys encrypted locally via ${vaultStatus?.encryptionBackend || 'OS DPAPI'} — never stored in plaintext JSON or synced to cloud.`
                        : 'Gemini free tier uses the server key. In Windows Desktop (.exe), store keys in encrypted DPAPI Vault; in Web mode, set keys via Secrets / .env.'}
                    </p>
                  </div>
                  {hasDesktopVault && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void window.elisaDesktop?.system?.importEnvFile().then((r) => {
                            if (r?.message) setVaultMsg(r.message);
                            void window.elisaDesktop?.vault.getStatus().then(setVaultStatus);
                            void onRefreshProviders();
                          });
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        Import .env
                      </button>
                      <button
                        type="button"
                        onClick={() => void window.elisaDesktop?.system?.openVaultFolder()}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <FolderOpen className="h-3 w-3" />
                        <span>Folder</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {vaultMsg && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
                  {vaultMsg}
                </div>
              )}

              <div className="space-y-3">
                {VAULT_FIELDS.map((field) => {
                  const entry = vaultStatus?.entries?.[field.key];
                  const providerMeta = providers.find((p) => p.id === field.testProvider);
                  const isConnected = entry ? entry.configured : Boolean(providerMeta?.configured);

                  return (
                    <div
                      key={field.key}
                      className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {field.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {field.hint}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold ${
                            isConnected
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {entry?.configured
                            ? `${entry.preview} (${entry.source.toUpperCase()})`
                            : isConnected
                              ? 'Connected'
                              : 'Not configured'}
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        {hasDesktopVault && (
                          <>
                            <input
                              type={field.isUrl ? 'text' : 'password'}
                              value={vaultDrafts[field.key] ?? ''}
                              onChange={(e) =>
                                setVaultDrafts((prev) => ({ ...prev, [field.key]: e.target.value }))
                              }
                              placeholder={field.placeholder}
                              aria-label={field.label}
                              className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                            <button
                              type="button"
                              disabled={!(vaultDrafts[field.key] || '').trim()}
                              onClick={() => void handleSaveVaultKey(field.key)}
                              className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
                            >
                              Save
                            </button>
                            {entry?.source === 'dpapi' && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteVaultKey(field.key)}
                                aria-label={`Delete ${field.key}`}
                                className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
                              >
                                Delete
                              </button>
                            )}
                          </>
                        )}

                        <button
                          type="button"
                          disabled={testingProvider === field.testProvider}
                          onClick={() => void handleTestProvider(field.testProvider)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {testingProvider === field.testProvider ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3 w-3" />
                          )}
                          <span>Test</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'memory' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                <div>
                  <div className="text-xs font-semibold">Enable Persistent Personal Memory</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Injects enabled memories into chat context. Secrets &amp; keys are automatically stripped.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={memoryEnabled}
                  aria-label="Toggle persistent memory"
                  onClick={() => onToggleMemoryEnabled(!memoryEnabled)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    memoryEnabled ? 'bg-sky-600 dark:bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      memoryEnabled ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <form onSubmit={handleAddMemory} className="flex flex-wrap gap-2">
                <select
                  value={newMemoryCat}
                  onChange={(e) => setNewMemoryCat(e.target.value as MemoryCategory)}
                  aria-label="Memory category"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="preference">Preference</option>
                  <option value="personal">Personal</option>
                  <option value="work">Work</option>
                  <option value="instruction">Instruction</option>
                  <option value="fact">Fact</option>
                </select>
                <input
                  type="text"
                  value={newMemoryText}
                  onChange={(e) => setNewMemoryText(e.target.value)}
                  placeholder="e.g. Always reply with concise TypeScript examples..."
                  className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={newMemoryText.trim().length < 3}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </form>

              {memories.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  No memories saved yet. Add one above or confirm when ELISA detects a preference in chat.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {memories.map((mem) => (
                    <div key={mem.id} className="flex items-start justify-between gap-3 p-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          <span>{mem.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{mem.enabled ? 'Active' : 'Paused'}</span>
                        </div>
                        {editingMemId === mem.id ? (
                          <div className="mt-1.5 flex gap-1.5">
                            <input
                              type="text"
                              value={editingMemText}
                              onChange={(e) => setEditingMemText(e.target.value)}
                              className="flex-1 rounded-lg border border-sky-500 bg-white px-2.5 py-1 text-xs dark:bg-slate-950"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = stripSensitiveFromMemory(editingMemText);
                                if (clean) {
                                  onUpdateMemories(
                                    memories.map((m) =>
                                      m.id === mem.id
                                        ? { ...m, content: clean, updatedAt: Date.now() }
                                        : m
                                    )
                                  );
                                }
                                setEditingMemId(null);
                              }}
                              className="rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <p className="mt-0.5 text-xs text-slate-800 dark:text-slate-200">
                            {mem.content}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateMemories(
                              memories.map((m) =>
                                m.id === mem.id
                                  ? { ...m, enabled: !m.enabled, updatedAt: Date.now() }
                                  : m
                              )
                            )
                          }
                          className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {mem.enabled ? 'Pause' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMemId(mem.id);
                            setEditingMemText(mem.content);
                          }}
                          aria-label="Edit memory"
                          className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateMemories(memories.filter((m) => m.id !== mem.id))}
                          aria-label="Delete memory"
                          className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'avatar' && (
            <AvatarSettingsPanel
              settings={avatarSettings}
              userName={userProfile.name}
              onChange={onUpdateAvatarSettings}
              onTestVoice={(phrase, speed) =>
                speakWithElisaVoice(phrase, speed, undefined, {
                  preferredVoiceURI: avatarSettings.preferredVoiceURI,
                  voiceLanguage: avatarSettings.voiceLanguage,
                })
              }
            />
          )}

          {tab === 'profile' && (
            <div className="space-y-6">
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
                  <textarea
                    rows={3}
                    value={draftProfile.customInstruction}
                    onChange={(e) =>
                      setDraftProfile({ ...draftProfile, customInstruction: e.target.value })
                    }
                    placeholder="Optional instructions for tone, formatting, or domain specialization..."
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div className="flex items-center justify-between">
                  {savedNotice ? (
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      Profile saved.
                    </span>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
                  >
                    Save Profile
                  </button>
                </div>
              </form>

              {/* Local Profile Password Lock */}
              <div className="border-t border-slate-200 pt-5 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {lockEnabled ? (
                      <Lock className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Unlock className="h-4 w-4 text-slate-400" />
                    )}
                    <div>
                      <h3 className="text-sm font-semibold">Local Profile Password Lock</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Protect this Windows workspace at startup with a salted scrypt password.
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {lockEnabled ? 'Enabled' : 'Off'}
                  </span>
                </div>

                <form onSubmit={handleSetLock} className="flex flex-wrap gap-2">
                  {lockEnabled && (
                    <input
                      type="password"
                      value={curLockPass}
                      onChange={(e) => setCurLockPass(e.target.value)}
                      placeholder="Current password"
                      className="min-w-[150px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  )}
                  <input
                    type="password"
                    value={newLockPass}
                    onChange={(e) => setNewLockPass(e.target.value)}
                    placeholder={lockEnabled ? 'New password (min 4 chars)' : 'Set lock password (min 4 chars)'}
                    className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    disabled={newLockPass.length < 4}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
                  >
                    {lockEnabled ? 'Update Lock' : 'Enable Lock'}
                  </button>
                  {lockEnabled && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveLock()}
                      className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400"
                    >
                      Remove
                    </button>
                  )}
                </form>
                {lockMsg && (
                  <p className="text-xs text-sky-700 dark:text-sky-300">{lockMsg}</p>
                )}
              </div>

              {/* Optional Cross-Device Firebase Sync */}
              <div className="border-t border-slate-200 pt-5 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Cloud className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                    <div>
                      <h3 className="text-sm font-semibold">Optional Cloud Sync (Windows ↔ Android)</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Syncs chats, memories &amp; preferences via Firebase Spark free tier. API keys stay strictly local &amp; are NEVER synced.
                      </p>
                    </div>
                  </div>
                </div>

                {firebaseUid ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                    <div className="text-xs">
                      <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                        Signed in: {firebaseUserEmail || firebaseUid.slice(0, 12)}
                      </div>
                      {lastCloudSyncAt && (
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-300 tabular-nums">
                          Last synced: {new Date(lastCloudSyncAt).toLocaleTimeString()}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={syncBusy}
                        onClick={() => {
                          setSyncBusy(true);
                          setSyncMsg(null);
                          void onSyncNow()
                            .then((r) => setSyncMsg(r.message))
                            .finally(() => setSyncBusy(false));
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                      >
                        {syncBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                        <span>Sync Now</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void signOutFirebase()}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSyncMsg(null);
                        void signInWithGoogleFirebase().catch((err: unknown) => {
                          setSyncMsg(
                            err instanceof Error ? err.message : 'Google Sign-In popup failed or was cancelled.'
                          );
                        });
                      }}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <User className="h-3.5 w-3.5 text-sky-600" />
                      <span>Sign in with Gmail</span>
                    </button>
                  </div>
                )}

                {syncMsg && <p className="text-xs text-sky-700 dark:text-sky-300">{syncMsg}</p>}
              </div>
            </div>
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
    phase: 'v1.0 Core',
    title: 'ELISA Chat, Singing Studio & Avatar UI',
    status: 'completed' as const,
    summary:
      'Circular ELISA branding, dark/light themes, real portrait rotation, Hindi/English singing synthesis, Markdown/KaTeX/code rendering, and live Gemini streaming.',
  },
  {
    phase: 'v2.0 Desktop Vault',
    title: 'Windows DPAPI Key Vault & Hardened Electron IPC',
    status: 'completed' as const,
    summary:
      'OS-encrypted credential storage via Electron safeStorage (DPAPI), frame-origin IPC checks, and loopback-only local runtime isolation.',
  },
  {
    phase: 'v2.0 Multi-AI',
    title: 'Gemini, OpenAI GPT, Anthropic Claude & Local Ollama',
    status: 'completed' as const,
    summary:
      'Unified SSE streaming interface routing across free-tier Gemini, local Ollama (llama3.2/qwen2.5/mistral), and optional OpenAI/Claude keys.',
  },
  {
    phase: 'v2.0 Documents',
    title: 'Local PDF, Word (.docx), Excel (.xlsx/.xls) & CSV Intelligence',
    status: 'completed' as const,
    summary:
      'Client-side extraction via pdfjs-dist, mammoth, and JSZip spreadsheet XML parser with formula visibility and explicit cloud privacy consent.',
  },
  {
    phase: 'v2.0 Voice & Memory',
    title: 'Continuous Voice Chat, OS Voices & Persistent Memory',
    status: 'completed' as const,
    summary:
      'Hindi + English turn-taking, echo guard, barge-in interruption, installed Windows voice selection, and user-approved personalization memory.',
  },
  {
    phase: 'v2.0 Sync & Lock',
    title: 'Scrypt Local Lock & Optional Cross-Device Firestore Sync',
    status: 'completed' as const,
    summary:
      'Local profile password lock plus optional Google-authenticated Firestore sync for chats and memories (excluding API keys).',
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
              ELISA-VOICE 2.0 — Platform Architecture
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Verified capabilities across Desktop, Multi-Provider AI, Documents, Voice &amp; Sync.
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
            <div key={item.title} className="py-3.5 first:pt-0 last:pb-0 flex items-start gap-3">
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
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">Active</span>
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
  const [apkInfo, setApkInfo] = useState<{
    available: boolean;
    sizeBytes: number;
    downloadUrl?: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    fetch('/api/apk-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.available === 'boolean') {
          setApkInfo(data);
        }
      })
      .catch(() => {
        // Ignore status check failures
      });
  }, [isOpen]);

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
              Website, Android App &amp; Windows Desktop 2.0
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
              Open this link directly in Chrome, Edge, or Safari on any computer or phone.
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

          {/* Windows Desktop Software 2.0 */}
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Laptop className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span>Windows 10 / 11 Desktop Software 2.0 (.exe Installer)</span>
            </div>
            <div className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                <strong>ELISA-VOICE 2.0 Installer:</strong> Run{' '}
                <code className="font-mono">BUILD-WINDOWS-SOFTWARE.bat</code> on Windows to generate{' '}
                <code className="font-mono">ELISA-VOICE-2.0.0-Setup.exe</code> and{' '}
                <code className="font-mono">ELISA-VOICE-2.0.0-Portable.exe</code> via{' '}
                <code className="font-mono">desktop/</code>. Includes Windows DPAPI Key Vault, local Ollama &amp; multi-provider AI routing, PDF/Word/Excel document parsing, and optional Firebase sync. Unsigned builds trigger Windows SmartScreen (&ldquo;More info → Run anyway&rdquo;) unless signed with a code-signing certificate.
              </span>
            </div>
          </div>

          {/* Android App & APK */}
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Smartphone className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <span>Android Mobile App (Existing Build Intact)</span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`ELISA-VOICE Mobile AI App install karo:\n${websiteUrl}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950"
                >
                  Share on WhatsApp
                </a>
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
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {apkInfo?.available && (
                <a
                  href="/downloads/ELISA-VOICE-1.0.0.apk"
                  download="ELISA-VOICE-1.0.0.apk"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    Download Standalone APK ({(apkInfo.sizeBytes / (1024 * 1024)).toFixed(1)} MB)
                  </span>
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
