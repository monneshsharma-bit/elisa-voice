/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { Check, Lock, Sparkles, X } from 'lucide-react';
import {
  ActiveSection,
  Attachment,
  AvatarSettings,
  ChatMessage,
  Conversation,
  LibraryVisualAsset,
  MemoryItem,
  PendingMemorySuggestion,
  PluginSettings,
  ProviderOption,
  ScheduledTask,
  SidebarPrefs,
  ThemePreference,
  TokenUsage,
  UserProfile,
  WebSource,
  WorkspaceLanguage,
} from './types/chat';
import type { SettingsTab } from './components/Modals';
import type { LegalDocTab } from './components/LegalModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { PromptSuggestionsGrid, WelcomeScreen } from './components/WelcomeScreen';
import { ChatMessageList } from './components/ChatMessageList';
import { Composer } from './components/Composer';
import { ElisaWakeOrb } from './components/ElisaWakeOrb';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/PWAInstallButton';
import {
  CustomThemeConfig,
  applyCustomThemeToDom,
  loadCustomTheme,
  saveCustomTheme,
} from './lib/themeConfig';
import { speakAnswerAloud, stopAllSpeech } from './lib/speechEngine';
import {
  FALLBACK_PUBLIC_URL,
  apiUrl,
  detectNameInChatMessage,
  isPersonalizedUserName,
} from './lib/nameExtractor';
import { loadAvatarSettings, saveAvatarSettings } from './lib/avatarSettings';
import { getInstantLocalAnswer, saveCachedQaAnswer } from './lib/instantAnswer';
import {
  detectMemorySuggestion,
  loadMemories,
  saveMemories,
  stripSensitiveFromMemory,
} from './lib/memoryManager';
import { pushAndMergeCloudSync } from './lib/firebaseSync';

const AppsModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.AppsModal }))
);
const RoadmapModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.RoadmapModal }))
);
const SettingsModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.SettingsModal }))
);
const CustomizeSidebarModal = lazy(() =>
  import('./components/WorkspaceViews').then((m) => ({ default: m.CustomizeSidebarModal }))
);
const ImagesView = lazy(() =>
  import('./components/WorkspaceViews').then((m) => ({ default: m.ImagesView }))
);
const LibraryView = lazy(() =>
  import('./components/WorkspaceViews').then((m) => ({ default: m.LibraryView }))
);
const MapsView = lazy(() =>
  import('./components/WorkspaceViews').then((m) => ({ default: m.MapsView }))
);
const PluginsView = lazy(() =>
  import('./components/WorkspaceViews').then((m) => ({ default: m.PluginsView }))
);
const ScheduledView = lazy(() =>
  import('./components/WorkspaceViews').then((m) => ({ default: m.ScheduledView }))
);
const ShareModal = lazy(() =>
  import('./components/ShareModal').then((m) => ({ default: m.ShareModal }))
);
const SongStudioModal = lazy(() =>
  import('./components/SongStudioModal').then((m) => ({ default: m.SongStudioModal }))
);
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const ElisaVoiceAvatar = lazy(() =>
  import('./components/ElisaVoiceAvatar').then((m) => ({ default: m.ElisaVoiceAvatar }))
);
const GlobalJobAgentView = lazy(() =>
  import('./components/GlobalJobAgentView').then((m) => ({ default: m.GlobalJobAgentView }))
);
const LegalModal = lazy(() =>
  import('./components/LegalModal').then((m) => ({ default: m.LegalModal }))
);
import {
  getAppCheckHeader,
  subscribeFirebaseAuth,
  syncFirebaseUserAccount,
  testConnection,
} from './lib/firebase';

const CONVERSATIONS_KEY = 'elisa-conversations-v1';
const PROFILE_KEY = 'elisa-profile-v1';
const THEME_KEY = 'elisa-theme';
const WORKSPACE_ID_KEY = 'elisa-workspace-id';
const VISUALS_KEY = 'elisa-visuals-v1';
const SCHEDULED_KEY = 'elisa-scheduled-v1';
const PLUGINS_KEY = 'elisa-plugins-v1';
const SIDEBAR_PREFS_KEY = 'elisa-sidebar-prefs-v1';

const DEFAULT_PLUGINS: PluginSettings = {
  webSearch: true,
  urlContext: true,
  voiceDictation: true,
  speechOutput: true,
};

const DEFAULT_SIDEBAR_PREFS: SidebarPrefs = {
  showImages: true,
  showLibrary: true,
  showPlugins: true,
  showMore: true,
};

const DEFAULT_PROFILE: UserProfile = {
  name: 'Workspace User',
  email: '',
  role: 'Web & Mobile Workspace',
  customInstruction: '',
};

const FALLBACK_PROVIDERS: ProviderOption[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    configured: false,
    models: [
      {
        id: 'gemini-3.5-flash-lite',
        label: 'Gemini 3.5 Flash Lite (Instant)',
        description: 'Fastest zero-think streaming for instant replies',
        available: true,
      },
      {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        description: 'Deep reasoning, multimodal & live web search',
        available: true,
      },
    ],
  },
];

function createId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function getOrCreateWorkspaceId(): string {
  try {
    const existing = localStorage.getItem(WORKSPACE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const generated = `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(WORKSPACE_ID_KEY, generated);
    return generated;
  } catch {
    return `ws_${Date.now().toString(36)}_default`;
  }
}

function deriveTitle(text: string): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return 'New conversation';
  return clean.length > 48 ? `${clean.slice(0, 48)}...` : clean;
}

function loadInitialTheme(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return stored;
    }
  } catch {
    // Ignore storage errors
  }
  return 'system';
}

function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(CONVERSATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function sanitizeUserProfile(profile: UserProfile): UserProfile {
  const cleanName = (profile.name ?? '').trim();
  if (!cleanName || cleanName.toLowerCase() === 'pooja') {
    return { ...profile, name: DEFAULT_PROFILE.name };
  }
  return profile;
}

function loadProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    return sanitizeUserProfile({ ...DEFAULT_PROFILE, ...JSON.parse(raw) });
  } catch {
    return DEFAULT_PROFILE;
  }
}

function loadJsonState<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function WorkspaceApp() {
  const [theme, setTheme] = useState<ThemePreference>(loadInitialTheme);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );

  const [workspaceId] = useState<string>(getOrCreateWorkspaceId);
  const [conversations, setConversations] = useState<Conversation[]>(loadConversations);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<ActiveSection>('chat');
  const [userProfile, setUserProfile] = useState<UserProfile>(loadProfile);
  const [libraryVisuals, setLibraryVisuals] = useState<LibraryVisualAsset[]>(() =>
    loadJsonState<LibraryVisualAsset[]>(VISUALS_KEY, [])
  );
  const [scheduledTasks, setScheduledTasks] = useState<ScheduledTask[]>(() =>
    loadJsonState<ScheduledTask[]>(SCHEDULED_KEY, [])
  );
  const [pluginSettings, setPluginSettings] = useState<PluginSettings>(() => ({
    ...DEFAULT_PLUGINS,
    ...loadJsonState<Partial<PluginSettings>>(PLUGINS_KEY, {}),
  }));
  const [sidebarPrefs, setSidebarPrefs] = useState<SidebarPrefs>(() => ({
    ...DEFAULT_SIDEBAR_PREFS,
    ...loadJsonState<Partial<SidebarPrefs>>(SIDEBAR_PREFS_KEY, {}),
  }));
  const [avatarSettings, setAvatarSettings] = useState<AvatarSettings>(loadAvatarSettings);
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null);
  const [customizeSidebarOpen, setCustomizeSidebarOpen] = useState(false);
  const [webSearchReady, setWebSearchReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const hydratedFromServerRef = useRef(false);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [providers, setProviders] = useState<ProviderOption[]>(FALLBACK_PROVIDERS);
  const [selectedModel, setSelectedModel] = useState('gemini-3.5-flash-lite');

  const [composerValue, setComposerValue] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [songStudioOpen, setSongStudioOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [voiceAvatarOpen, setVoiceAvatarOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalDocTab | null>(null);
  const [workspaceLanguage, setWorkspaceLanguage] = useState<WorkspaceLanguage>(() => {
    try {
      const saved = localStorage.getItem('elisa-language-v1');
      if (saved === 'auto' || saved === 'en' || saved === 'hi' || saved === 'hinglish') {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return 'auto';
  });
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [firebaseUserEmail, setFirebaseUserEmail] = useState<string | null>(null);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<number | null>(null);
  const [customTheme, setCustomTheme] = useState<CustomThemeConfig>(loadCustomTheme);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [wakeStatus, setWakeStatus] = useState<{
    listening: boolean;
    awake: boolean;
    caption: string;
  }>({ listening: false, awake: false, caption: 'Say "ELISA" to activate voice' });

  const [memories, setMemories] = useState<MemoryItem[]>(loadMemories);
  const [memoryEnabled, setMemoryEnabled] = useState<boolean>(() =>
    loadJsonState<boolean>('elisa-memory-enabled-v1', true)
  );
  const [pendingMemory, setPendingMemory] = useState<PendingMemorySuggestion | null>(null);

  const [profileLocked, setProfileLocked] = useState<boolean>(false);
  const [lockPasswordInput, setLockPasswordInput] = useState<string>('');
  const [lockError, setLockError] = useState<string | null>(null);
  const [publicUrl, setPublicUrl] = useState<string>(() => {
    if (typeof window === 'undefined') {
      return 'https://ais-pre-bv6os7lbuby3pfjjbnr5rg-452689178807.asia-northeast1.run.app';
    }
    const { protocol, hostname, origin } = window.location;
    if (hostname.startsWith('ais-dev-')) {
      return `https://${hostname.replace(/^ais-dev-/, 'ais-pre-')}`;
    }
    if (hostname === 'localhost' || hostname === '127.0.0.1' || protocol === 'file:') {
      return 'https://ais-pre-bv6os7lbuby3pfjjbnr5rg-452689178807.asia-northeast1.run.app';
    }
    return origin;
  });
  const [sharedSnapshot, setSharedSnapshot] = useState<{
    id: string;
    title: string;
    model: string;
    createdAt: number;
    messages: ChatMessage[];
  } | null>(null);
  const [sharedLoadError, setSharedLoadError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  const resolvedDark = theme === 'dark' || (theme === 'system' && systemPrefersDark);

  // Register PWA service worker for offline shell & installability
  useEffect(() => {
    try {
      registerSW({ immediate: true });
    } catch {
      // Ignore registration issues in unsupported contexts
    }
  }, []);

  // Sync theme to <html> element and localStorage
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    applyCustomThemeToDom(customTheme, resolvedDark);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors
    }
    saveCustomTheme(customTheme);
  }, [theme, resolvedDark, customTheme]);

  useEffect(() => {
    return () => stopAllSpeech();
  }, []);

  // Persist locally on every change for instant offline access
  useEffect(() => {
    try {
      localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(conversations));
    } catch {
      // Ignore quota exceeded
    }
  }, [conversations]);

  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(userProfile));
    } catch {
      // Ignore storage errors
    }
  }, [userProfile]);

  useEffect(() => {
    try {
      localStorage.setItem(VISUALS_KEY, JSON.stringify(libraryVisuals));
    } catch {
      // Ignore storage errors
    }
  }, [libraryVisuals]);

  useEffect(() => {
    try {
      localStorage.setItem(SCHEDULED_KEY, JSON.stringify(scheduledTasks));
    } catch {
      // Ignore storage errors
    }
  }, [scheduledTasks]);

  useEffect(() => {
    try {
      localStorage.setItem(PLUGINS_KEY, JSON.stringify(pluginSettings));
    } catch {
      // Ignore storage errors
    }
  }, [pluginSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_PREFS_KEY, JSON.stringify(sidebarPrefs));
    } catch {
      // Ignore storage errors
    }
  }, [sidebarPrefs]);

  useEffect(() => {
    saveAvatarSettings(avatarSettings);
  }, [avatarSettings]);

  const handleChangeLanguage = useCallback((nextLang: WorkspaceLanguage) => {
    setWorkspaceLanguage(nextLang);
    try {
      localStorage.setItem('elisa-language-v1', nextLang);
    } catch {
      // Ignore storage errors
    }
    setAvatarSettings((prev) => ({
      ...prev,
      voiceLanguage: nextLang === 'en' ? 'en-US' : nextLang === 'hi' ? 'hi-IN' : 'auto',
    }));
  }, []);

  useEffect(() => {
    saveMemories(memories);
  }, [memories]);

  useEffect(() => {
    try {
      localStorage.setItem('elisa-memory-enabled-v1', JSON.stringify(memoryEnabled));
    } catch {
      // Ignore storage errors
    }
  }, [memoryEnabled]);

  useEffect(() => {
    fetch(apiUrl('/api/profile-lock/status'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { enabled?: boolean } | null) => {
        if (data?.enabled) {
          setProfileLocked(true);
        }
      })
      .catch(() => {});
  }, []);

  // Verify Firestore connection & observe signed-in Firebase Gmail users
  useEffect(() => {
    void testConnection();
    const unsub = subscribeFirebaseAuth((user) => {
      const verified = Boolean(user && user.emailVerified);
      setFirebaseUid(verified && user ? user.uid : null);
      setFirebaseUserEmail(verified && user ? user.email ?? null : null);
      if (
        verified &&
        user?.displayName &&
        user.displayName.trim().toLowerCase() !== 'pooja' &&
        !isPersonalizedUserName(userProfile.name)
      ) {
        setUserProfile((prev) => ({ ...prev, name: user.displayName || prev.name }));
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!firebaseUid) return;
    void syncFirebaseUserAccount({
      displayName: userProfile.name,
    }).catch(() => {
      // Keep local workspace functioning smoothly even if rules/network reject
    });
  }, [firebaseUid, userProfile.name]);

  // Pre-warm TCP/TLS connection on mobile/APK so live Q&A answers stream in milliseconds
  useEffect(() => {
    const pingHealth = () => {
      void fetch(apiUrl('/api/health'), { cache: 'no-store' }).catch(() => {});
    };
    pingHealth();
    const timer = window.setInterval(pingHealth, 45_000);
    return () => window.clearInterval(timer);
  }, []);

  // Load server-saved workspace on mount if local cache is empty
  useEffect(() => {
    fetch(apiUrl(`/api/workspace/${encodeURIComponent(workspaceId)}`))
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            conversations?: Conversation[];
            userProfile?: UserProfile | null;
            libraryVisuals?: LibraryVisualAsset[];
            scheduledTasks?: ScheduledTask[];
            pluginSettings?: PluginSettings | null;
            sidebarPrefs?: SidebarPrefs | null;
          } | null
        ) => {
          hydratedFromServerRef.current = true;
          if (!data) return;
          if (
            Array.isArray(data.conversations) &&
            data.conversations.length > 0 &&
            conversations.length === 0
          ) {
            setConversations(data.conversations);
          }
          if (data.userProfile) {
            setUserProfile((prev) =>
              sanitizeUserProfile({ ...prev, ...data.userProfile })
            );
          }
          if (
            Array.isArray(data.libraryVisuals) &&
            data.libraryVisuals.length > 0 &&
            libraryVisuals.length === 0
          ) {
            setLibraryVisuals(data.libraryVisuals);
          }
          if (
            Array.isArray(data.scheduledTasks) &&
            data.scheduledTasks.length > 0 &&
            scheduledTasks.length === 0
          ) {
            setScheduledTasks(data.scheduledTasks);
          }
          if (data.pluginSettings) {
            setPluginSettings((prev) => ({ ...prev, ...data.pluginSettings }));
          }
          if (data.sidebarPrefs) {
            setSidebarPrefs((prev) => ({ ...prev, ...data.sidebarPrefs }));
          }
        }
      )
      .catch(() => {
        hydratedFromServerRef.current = true;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  const saveWorkspaceToServer = useCallback(
    async (
      convsToSave: Conversation[],
      profileToSave: UserProfile,
      visualsToSave = libraryVisuals,
      tasksToSave = scheduledTasks,
      pluginsToSave = pluginSettings,
      prefsToSave = sidebarPrefs
    ) => {
      setSaveStatus('saving');
      try {
        const res = await fetch(apiUrl(`/api/workspace/${encodeURIComponent(workspaceId)}`), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            conversations: convsToSave,
            userProfile: profileToSave,
            libraryVisuals: visualsToSave,
            scheduledTasks: tasksToSave,
            pluginSettings: pluginsToSave,
            sidebarPrefs: prefsToSave,
          }),
        });
        if (!res.ok) throw new Error('Save failed');
        setSaveStatus('saved');
      } catch {
        setSaveStatus('error');
      }
    },
    [workspaceId, libraryVisuals, scheduledTasks, pluginSettings, sidebarPrefs]
  );

  // Debounced auto-save to server when not streaming
  useEffect(() => {
    if (!hydratedFromServerRef.current || isStreaming) return;
    const timer = setTimeout(() => {
      void saveWorkspaceToServer(
        conversations,
        userProfile,
        libraryVisuals,
        scheduledTasks,
        pluginSettings,
        sidebarPrefs
      );
    }, 1200);
    return () => clearTimeout(timer);
  }, [
    conversations,
    userProfile,
    libraryVisuals,
    scheduledTasks,
    pluginSettings,
    sidebarPrefs,
    isStreaming,
    saveWorkspaceToServer,
  ]);

  const refreshProviders = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/providers'));
      const data = (await res.json()) as { providers?: ProviderOption[] };
      if (Array.isArray(data.providers) && data.providers.length > 0) {
        setProviders(data.providers);
      }
    } catch {
      // Keep current providers list if refresh fails
    }
  }, []);

  // Fetch live server provider availability and public shareable URL
  useEffect(() => {
    void refreshProviders();

    fetch(apiUrl('/api/connectivity'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { publicUrl?: string; webSearchReady?: boolean } | null) => {
        if (data?.publicUrl) {
          setPublicUrl(data.publicUrl);
        }
        if (typeof data?.webSearchReady === 'boolean') {
          setWebSearchReady(data.webSearchReady);
        }
      })
      .catch(() => {
        // Ignore connectivity metadata failure
      });

    const shareId =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('share')
        : null;
    if (shareId) {
      fetch(apiUrl(`/api/shares/${encodeURIComponent(shareId)}`))
        .then(async (res) => {
          const data = (await res.json()) as {
            id?: string;
            title?: string;
            model?: string;
            createdAt?: number;
            messages?: ChatMessage[];
            error?: string;
          };
          if (!res.ok || !Array.isArray(data.messages)) {
            throw new Error(data.error || 'Shared conversation is unavailable.');
          }
          setSharedSnapshot({
            id: data.id || shareId,
            title: data.title || 'Shared ELISA Conversation',
            model: data.model || 'gemini-4-hydrogen',
            createdAt: data.createdAt || Date.now(),
            messages: data.messages,
          });
        })
        .catch((err: unknown) => {
          setSharedLoadError(
            err instanceof Error ? err.message : 'Unable to open shared conversation.'
          );
        });
    }
  }, []);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  const handleUpdateUserName = useCallback((name: string) => {
    const clean = name.trim().slice(0, 48);
    if (!clean) return;
    setUserProfile((prev) => ({
      ...prev,
      name: clean,
    }));
  }, []);

  const handleStop = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
  }, []);

  const handleNewChat = useCallback(() => {
    if (isStreaming) {
      handleStop();
    }
    setActiveConversationId(null);
    setComposerValue('');
    setAttachments([]);
  }, [isStreaming, handleStop]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleNewChat();
      } else if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (legalTab) {
          setLegalTab(null);
        } else if (authOpen) {
          setAuthOpen(false);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else if (roadmapOpen) {
          setRoadmapOpen(false);
        } else if (appsOpen) {
          setAppsOpen(false);
        } else if (shareOpen) {
          setShareOpen(false);
        } else if (isStreaming) {
          handleStop();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewChat, handleStop, isStreaming, legalTab, authOpen, settingsOpen, roadmapOpen, appsOpen, shareOpen]);

  const streamAssistantReply = useCallback(
    async (
      conversationId: string,
      historyForApi: ChatMessage[],
      assistantMessageId: string,
      modelToUse: string
    ) => {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsStreaming(true);

      const startedAt = Date.now();
      let accumulated = '';
      let finalUsage: TokenUsage | undefined;
      let finalSources: WebSource[] | undefined;
      let finalWebSearchUsed = false;

      const updateAssistantMessage = (patch: Partial<ChatMessage>) => {
        setConversations((prev) =>
          prev.map((c) =>
            c.id !== conversationId
              ? c
              : {
                  ...c,
                  updatedAt: Date.now(),
                  messages: c.messages.map((m) =>
                    m.id === assistantMessageId ? { ...m, ...patch } : m
                  ),
                }
          )
        );
      };

      const normalizedModel =
        modelToUse === 'gemini-3.1-flash-lite' ? 'gemini-3.5-flash-lite' : modelToUse;

      try {
        const appCheckHeaders = await getAppCheckHeader();
        const recentHistory = historyForApi
          .filter((m) => !m.error)
          .slice(-10);
        let lastUserIdx = -1;
        for (let i = recentHistory.length - 1; i >= 0; i--) {
          if (recentHistory[i].role === 'user') {
            lastUserIdx = i;
            break;
          }
        }
        const compactedMessages = recentHistory.map((m, idx) => {
          const isLatestUser = idx === lastUserIdx;
          return {
            role: m.role,
            content: typeof m.content === 'string' ? m.content.slice(0, isLatestUser ? 16000 : 4000) : '',
            attachments: m.attachments?.slice(0, isLatestUser ? 6 : 2).map((a) => {
              const content = typeof a.content === 'string' ? a.content : '';
              const isDataUrl = content.startsWith('data:');
              if (isLatestUser) {
                return {
                  name: a.name,
                  mimeType: a.mimeType,
                  content: isDataUrl ? content : content.slice(0, 18000),
                  isImage: a.isImage,
                };
              }
              return {
                name: a.name,
                mimeType: a.mimeType,
                content: isDataUrl
                  ? `[Earlier attached file: ${a.name}]`
                  : content.slice(0, 1500),
                isImage: false,
              };
            }),
          };
        });

        const requestPayload = JSON.stringify({
          model: normalizedModel,
          language: workspaceLanguage,
          webSearch: pluginSettings.webSearch,
          urlContext: pluginSettings.urlContext,
          userName: isPersonalizedUserName(userProfile.name) ? userProfile.name : undefined,
          systemInstruction: userProfile.customInstruction || undefined,
          memories: memoryEnabled
            ? memories
                .filter((m) => m.enabled)
                .slice(0, 12)
                .map((m) => ({ category: m.category, content: m.content.slice(0, 200) }))
            : undefined,
          messages: compactedMessages,
        });

        const primaryUrl = apiUrl('/api/chat');
        const fallbackUrl = `${FALLBACK_PUBLIC_URL}/api/chat`;
        let response: Response;
        let hitStatic404 = false;
        try {
          response = await fetch(primaryUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...appCheckHeaders,
            },
            signal: controller.signal,
            body: requestPayload,
          });
        } catch (primaryErr) {
          if (primaryErr instanceof DOMException && primaryErr.name === 'AbortError') {
            throw primaryErr;
          }
          throw new Error(
            'Unable to reach the ELISA-VOICE server. Please check your internet connection or refresh the app.'
          );
        }

        const primaryContentType = (response.headers.get('content-type') || '').toLowerCase();
        const isNetlifyHost =
          typeof window !== 'undefined' &&
          (window.location.hostname || '').toLowerCase().endsWith('.netlify.app');
        const isStaticHtmlFallback =
          primaryContentType.includes('text/html') ||
          (response.status === 404 && !primaryContentType.includes('application/json'));

        if (isStaticHtmlFallback && isNetlifyHost) {
          throw new Error(
            'Netlify backend function (/api/chat) is not active on this deployment. Redeploy the full repository with netlify.toml & netlify/functions/chat.mjs, add GEMINI_API_KEY in Netlify Site configuration -> Environment variables, and trigger a new deploy.'
          );
        }

        if (
          isStaticHtmlFallback &&
          typeof window !== 'undefined' &&
          window.location.origin !== FALLBACK_PUBLIC_URL &&
          !primaryUrl.startsWith(FALLBACK_PUBLIC_URL)
        ) {
          hitStatic404 = true;
          try {
            response = await fetch(fallbackUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...appCheckHeaders,
              },
              signal: controller.signal,
              body: requestPayload,
            });
          } catch (fbErr) {
            if (fbErr instanceof DOMException && fbErr.name === 'AbortError') {
              throw fbErr;
            }
            throw new Error(
              'Backend server (/api/chat) is not reachable from this domain. Open the live ELISA-VOICE app or run the Windows desktop app.'
            );
          }
        }
        if (hitStatic404 && response.type === 'opaqueredirect') {
          throw new Error(
            'Backend server (/api/chat) is not active on this static host. Set GEMINI_API_KEY in your Netlify Functions environment variables or open the live ELISA-VOICE app.'
          );
        }

        if (!response.ok) {
          let errorText = `Request failed (${response.status})`;
          try {
            const contentType = (response.headers.get('content-type') || '').toLowerCase();
            if (contentType.includes('application/json')) {
              const errJson = (await response.json()) as { error?: string };
              if (errJson.error) errorText = errJson.error;
            } else if (response.status === 413) {
              errorText =
                'Attached file is too large for the hosting request limit (~4 MB on Netlify). Please attach a smaller or compressed file.';
            } else if (response.status === 502 || response.status === 504) {
              errorText =
                'The server function timed out or failed to respond. Check GEMINI_API_KEY and Netlify Function logs, then click Regenerate.';
            } else if (response.status === 404) {
              errorText =
                'Chat server endpoint is temporarily unreachable. Refresh the page and try again.';
            }
          } catch {
            // Use default status message
          }
          updateAssistantMessage({ error: errorText });
          return;
        }

        const finalContentType = (response.headers.get('content-type') || '').toLowerCase();
        if (finalContentType.includes('text/html')) {
          updateAssistantMessage({
            error:
              'This host returned a webpage instead of the /api/chat backend. Deploy with netlify.toml & GEMINI_API_KEY or open the live ELISA-VOICE app.',
          });
          return;
        }

        const reader = response.body?.getReader();
        if (!reader) {
          updateAssistantMessage({ error: 'Streaming response body was unavailable.' });
          return;
        }

        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const jsonStr = trimmed.slice(5).trim();
            if (!jsonStr) continue;

            try {
              const payload = JSON.parse(jsonStr) as {
                text?: string;
                done?: boolean;
                error?: string;
                usage?: TokenUsage;
                webSearchUsed?: boolean;
                sources?: WebSource[];
              };

              if (payload.error) {
                let displayError = payload.error;
                const trimmedErr = displayError.trim();
                if (trimmedErr.startsWith('{')) {
                  try {
                    const parsedErr = JSON.parse(trimmedErr) as { error?: { message?: string; code?: string } };
                    if (parsedErr.error?.code === 'input_tokens_exceeded') {
                      displayError =
                        'Request size or token limit exceeded for your API key account tier. Try starting a New Chat or attaching a smaller file (under 1 MB).';
                    } else if (parsedErr.error?.message) {
                      displayError = parsedErr.error.message;
                    }
                  } catch {
                    // Keep original error string
                  }
                }
                updateAssistantMessage({
                  error: displayError,
                  durationMs: Date.now() - startedAt,
                });
                return;
              }

              if (payload.text) {
                accumulated += payload.text;
                updateAssistantMessage({ content: accumulated });
              }

              if (payload.usage) {
                finalUsage = payload.usage;
              }

              if (typeof payload.webSearchUsed === 'boolean') {
                finalWebSearchUsed = payload.webSearchUsed;
              }

              if (Array.isArray(payload.sources) && payload.sources.length > 0) {
                finalSources = payload.sources;
              }
            } catch {
              // Ignore malformed partial SSE frames
            }
          }
        }

        const lastQuestion =
          [...historyForApi]
            .reverse()
            .find((m) => m.role === 'user')?.content ?? '';
        if (lastQuestion && accumulated.trim().length > 0 && !finalWebSearchUsed) {
          saveCachedQaAnswer(lastQuestion, accumulated);
        }

        const finalText = accumulated || 'No response received. Please click Regenerate.';
        updateAssistantMessage({
          content: finalText,
          usage: finalUsage,
          sources: finalSources,
          webSearchUsed: finalWebSearchUsed,
          durationMs: Date.now() - startedAt,
        });

        // Automatically speak ELISA's generated answer aloud in a natural voice when Voice Response is enabled
        if (pluginSettings.speechOutput && accumulated.trim().length > 0 && !voiceAvatarOpen) {
          speakAnswerAloud(assistantMessageId, accumulated, {
            rate: avatarSettings.speechSpeed,
            preferredVoiceURI: avatarSettings.preferredVoiceURI,
            workspaceLanguage,
            onStart: (id) => setSpeakingMessageId(id),
            onEnd: () => setSpeakingMessageId(null),
            onError: () => setSpeakingMessageId(null),
          });
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          updateAssistantMessage({
            content: accumulated || '_Generation stopped._',
            durationMs: Date.now() - startedAt,
          });
        } else {
          const rawMsg =
            err instanceof Error
              ? err.message
              : 'Network error while communicating with ELISA backend.';
          const friendlyMsg =
            rawMsg.toLowerCase() === 'failed to fetch'
              ? 'Unable to connect to the ELISA-VOICE backend server (/api/chat). Make sure you are using the live server, Windows desktop app, or Netlify with GEMINI_API_KEY configured.'
              : rawMsg;
          updateAssistantMessage({
            error: friendlyMsg,
            durationMs: Date.now() - startedAt,
          });
        }
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
      }
    },
    [
      userProfile.name,
      userProfile.customInstruction,
      pluginSettings.webSearch,
      pluginSettings.urlContext,
      pluginSettings.speechOutput,
      avatarSettings.speechSpeed,
      avatarSettings.preferredVoiceURI,
      voiceAvatarOpen,
      workspaceLanguage,
      memoryEnabled,
      memories,
    ]
  );

  const sendMessage = useCallback(
    async (overridePrompt?: string, includeAttachments = false) => {
      const text = (overridePrompt ?? composerValue).trim();
      const currentAttachments = overridePrompt && !includeAttachments ? [] : attachments;
      if (!text && currentAttachments.length === 0) return;
      if (isStreaming) return;

      const detectedName = detectNameInChatMessage(text);
      if (detectedName) {
        handleUpdateUserName(detectedName);
      }

      if (memoryEnabled && currentAttachments.length === 0) {
        const memSug = detectMemorySuggestion(text, memories);
        if (memSug) {
          setPendingMemory(memSug);
        }
      }

      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const offlineReply = isOffline
        ? getInstantLocalAnswer(text, userProfile.name, currentAttachments.length > 0)
        : null;

      const now = Date.now();
      const userMsg: ChatMessage = {
        id: createId(),
        role: 'user',
        content: text || 'Please analyze the attached file(s).',
        createdAt: now,
        attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
      };
      const assistantMsg: ChatMessage = {
        id: createId(),
        role: 'assistant',
        content: offlineReply ?? '',
        createdAt: now + 1,
        model: selectedModel,
        webSearchUsed: false,
        durationMs: offlineReply ? Math.max(1, Date.now() - now) : undefined,
        feedback: null,
      };

      setActiveSection('chat');
      let targetConversationId = activeConversationId;
      let nextHistory: ChatMessage[] = [];

      if (!targetConversationId) {
        targetConversationId = createId();
        const newConv: Conversation = {
          id: targetConversationId,
          title: deriveTitle(userMsg.content),
          createdAt: now,
          updatedAt: now,
          pinned: false,
          archived: false,
          model: selectedModel,
          messages: [userMsg, assistantMsg],
        };
        nextHistory = [userMsg];
        setConversations((prev) => [newConv, ...prev]);
        setActiveConversationId(targetConversationId);
      } else {
        const existing = conversations.find((c) => c.id === targetConversationId);
        nextHistory = [...(existing?.messages ?? []), userMsg];
        setConversations((prev) =>
          prev.map((c) =>
            c.id !== targetConversationId
              ? c
              : {
                  ...c,
                  updatedAt: now,
                  archived: false,
                  messages: [...c.messages, userMsg, assistantMsg],
                }
          )
        );
      }

      if (!overridePrompt || includeAttachments) {
        setComposerValue('');
        setAttachments([]);
      }

      if (offlineReply) {
        return;
      }

      await streamAssistantReply(
        targetConversationId,
        nextHistory,
        assistantMsg.id,
        selectedModel
      );
    },
    [
      composerValue,
      attachments,
      isStreaming,
      selectedModel,
      activeConversationId,
      conversations,
      userProfile.name,
      streamAssistantReply,
      handleUpdateUserName,
      pluginSettings.webSearch,
    ]
  );

  const runScheduledTask = useCallback(
    async (task: ScheduledTask) => {
      if (isStreaming || runningTaskId) return;
      setRunningTaskId(task.id);

      const now = Date.now();
      const convId = createId();
      const userMsg: ChatMessage = {
        id: createId(),
        role: 'user',
        content: task.prompt,
        createdAt: now,
      };
      const assistantMsg: ChatMessage = {
        id: createId(),
        role: 'assistant',
        content: '',
        createdAt: now + 1,
        model: selectedModel,
        webSearchUsed: pluginSettings.webSearch,
        feedback: null,
      };

      const newConv: Conversation = {
        id: convId,
        title: `[Scheduled] ${task.title}`.slice(0, 56),
        createdAt: now,
        updatedAt: now,
        pinned: false,
        archived: false,
        model: selectedModel,
        messages: [userMsg, assistantMsg],
      };

      setConversations((prev) => [newConv, ...prev]);
      setScheduledTasks((prev) =>
        prev.map((t) =>
          t.id === task.id ? { ...t, lastRunAt: now, lastConversationId: convId } : t
        )
      );

      try {
        await streamAssistantReply(convId, [userMsg], assistantMsg.id, selectedModel);
        setScheduledTasks((prev) =>
          prev.map((t) => (t.id === task.id ? { ...t, lastStatus: 'ok' } : t))
        );
      } catch {
        setScheduledTasks((prev) =>
          prev.map((t) => (t.id === task.id ? { ...t, lastStatus: 'error' } : t))
        );
      } finally {
        setRunningTaskId(null);
      }
    },
    [isStreaming, runningTaskId, selectedModel, pluginSettings.webSearch, streamAssistantReply]
  );

  // Automatic background check every 60s for due hourly/daily scheduled prompts
  useEffect(() => {
    const timer = setInterval(() => {
      if (isStreaming || runningTaskId) return;
      const now = Date.now();
      const due = scheduledTasks.find((t) => {
        if (!t.enabled || t.cadence === 'manual') return false;
        const intervalMs = t.cadence === 'hourly' ? 3_600_000 : 86_400_000;
        return !t.lastRunAt || now - t.lastRunAt >= intervalMs;
      });
      if (due) {
        void runScheduledTask(due);
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [scheduledTasks, isStreaming, runningTaskId, runScheduledTask]);

  const handleRegenerate = useCallback(
    async (assistantMessageId: string) => {
      if (!activeConversation || isStreaming) return;
      const idx = activeConversation.messages.findIndex((m) => m.id === assistantMessageId);
      if (idx <= 0) return;

      const historyBeforeAssistant = activeConversation.messages.slice(0, idx);
      const newAssistantId = createId();
      const replacementMsg: ChatMessage = {
        id: newAssistantId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        model: selectedModel,
        webSearchUsed: true,
        feedback: null,
      };

      setConversations((prev) =>
        prev.map((c) =>
          c.id !== activeConversation.id
            ? c
            : {
                ...c,
                updatedAt: Date.now(),
                messages: [...historyBeforeAssistant, replacementMsg],
              }
        )
      );

      await streamAssistantReply(
        activeConversation.id,
        historyBeforeAssistant,
        newAssistantId,
        selectedModel
      );
    },
    [activeConversation, isStreaming, selectedModel, streamAssistantReply]
  );

  const handleEditPrompt = useCallback(
    async (messageId: string, newContent: string) => {
      if (!activeConversation || isStreaming) return;
      const idx = activeConversation.messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return;

      const original = activeConversation.messages[idx];
      const updatedUserMsg: ChatMessage = {
        ...original,
        content: newContent,
      };
      const newAssistantMsg: ChatMessage = {
        id: createId(),
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        model: selectedModel,
        webSearchUsed: true,
        feedback: null,
      };

      const historyForApi = [...activeConversation.messages.slice(0, idx), updatedUserMsg];

      setConversations((prev) =>
        prev.map((c) =>
          c.id !== activeConversation.id
            ? c
            : {
                ...c,
                updatedAt: Date.now(),
                messages: [...historyForApi, newAssistantMsg],
              }
        )
      );

      await streamAssistantReply(
        activeConversation.id,
        historyForApi,
        newAssistantMsg.id,
        selectedModel
      );
    },
    [activeConversation, isStreaming, selectedModel, streamAssistantReply]
  );

  const handleContinue = useCallback(async () => {
    if (!activeConversation || isStreaming) return;
    await sendMessage('Continue from exactly where you left off without repeating earlier text.');
  }, [activeConversation, isStreaming, sendMessage]);

  const handleFeedback = useCallback(
    (messageId: string, feedback: 'up' | 'down' | null) => {
      if (!activeConversationId) return;
      setConversations((prev) =>
        prev.map((c) =>
          c.id !== activeConversationId
            ? c
            : {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === messageId ? { ...m, feedback } : m
                ),
              }
        )
      );
    },
    [activeConversationId]
  );

  const handleEditAssistantMessage = useCallback(
    (messageId: string, newContent: string) => {
      if (!activeConversationId) return;
      setConversations((prev) =>
        prev.map((c) =>
          c.id !== activeConversationId
            ? c
            : {
                ...c,
                updatedAt: Date.now(),
                messages: c.messages.map((m) =>
                  m.id === messageId ? { ...m, content: newContent } : m
                ),
              }
        )
      );
    },
    [activeConversationId]
  );

  const handleSaveAnswer = useCallback((msg: ChatMessage) => {
    const content = msg.content.trim();
    if (!content) return;
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `elisa-answer-${new Date(msg.createdAt).toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const handleSpeakMessage = useCallback(
    (id: string, text: string) => {
      speakAnswerAloud(id, text, {
        rate: avatarSettings.speechSpeed,
        preferredVoiceURI: avatarSettings.preferredVoiceURI,
        workspaceLanguage,
        onStart: (mid) => setSpeakingMessageId(mid),
        onEnd: () => setSpeakingMessageId(null),
        onError: () => setSpeakingMessageId(null),
      });
    },
    [avatarSettings.speechSpeed, avatarSettings.preferredVoiceURI, workspaceLanguage]
  );

  const handleStopSpeaking = useCallback(() => {
    stopAllSpeech();
    setSpeakingMessageId(null);
  }, []);

  const lastAssistantMessage = useMemo(() => {
    const list = activeConversation?.messages ?? [];
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (list[i].role === 'assistant' && list[i].content && !list[i].error) {
        return list[i];
      }
    }
    return null;
  }, [activeConversation]);

  const handleReplayLastAnswer = useCallback(() => {
    if (!lastAssistantMessage) return;
    handleSpeakMessage(lastAssistantMessage.id, lastAssistantMessage.content);
  }, [lastAssistantMessage, handleSpeakMessage]);

  const handleExportMarkdown = (conv: Conversation) => {
    const lines = [
      `# ${conv.title}`,
      `Exported from ELISA-VOICE · ${new Date().toISOString()}`,
      '',
      ...conv.messages.map(
        (m) => `### ${m.role === 'user' ? 'User' : 'ELISA'}\n\n${m.content}\n`
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${conv.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'elisa-chat'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAll = () => {
    const blob = new Blob([JSON.stringify(conversations, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `elisa-voice-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="flex h-dvh w-full overflow-hidden text-slate-900 dark:text-slate-100 transition-colors"
      style={{
        backgroundColor: 'var(--elisa-canvas-bg)',
        backgroundImage: 'var(--elisa-canvas-gradient)',
      }}
    >
      <Sidebar
        isOpen={sidebarOpen}
        isMobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onToggleCollapse={() => setSidebarOpen(false)}
        activeSection={activeSection}
        onSelectSection={(sec) => setActiveSection(sec)}
        sidebarPrefs={sidebarPrefs}
        onOpenCustomizeSidebar={() => setCustomizeSidebarOpen(true)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(id) => {
          if (isStreaming) handleStop();
          setActiveSection('chat');
          setActiveConversationId(id);
        }}
        onNewChat={() => {
          setActiveSection('chat');
          handleNewChat();
        }}
        onRenameConversation={(id, title) =>
          setConversations((prev) =>
            prev.map((c) => (c.id === id ? { ...c, title, updatedAt: Date.now() } : c))
          )
        }
        onDeleteConversation={(id) => {
          if (activeConversationId === id) {
            if (isStreaming) handleStop();
            setActiveConversationId(null);
          }
          setConversations((prev) => prev.filter((c) => c.id !== id));
        }}
        onTogglePin={(id) =>
          setConversations((prev) =>
            prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c))
          )
        }
        onToggleArchive={(id) => {
          if (activeConversationId === id) {
            setActiveConversationId(null);
          }
          setConversations((prev) =>
            prev.map((c) => (c.id === id ? { ...c, archived: !c.archived } : c))
          );
        }}
        userProfile={userProfile}
        theme={theme}
        resolvedDark={resolvedDark}
        onQuickToggleTheme={() => setTheme(resolvedDark ? 'light' : 'dark')}
        onOpenSettings={() => {
          setSettingsTab('general');
          setSettingsOpen(true);
        }}
        onOpenRoadmap={() => setRoadmapOpen(true)}
        onOpenApps={() => setAppsOpen(true)}
        onOpenSongStudio={() => setSongStudioOpen(true)}
        firebaseLabel={firebaseUserEmail}
        onOpenAuth={() => setAuthOpen(true)}
        voiceAvatarOpen={voiceAvatarOpen}
        onToggleVoiceAvatar={() => setVoiceAvatarOpen((v) => !v)}
        onOpenLegal={(tab) => setLegalTab(tab)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          sidebarOpen={sidebarOpen}
          onOpenSidebar={() => setSidebarOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          providers={providers}
          selectedModel={selectedModel}
          onSelectModel={setSelectedModel}
          activeConversation={activeSection === 'chat' ? activeConversation : null}
          onTogglePin={(id) =>
            setConversations((prev) =>
              prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c))
            )
          }
          onExportMarkdown={handleExportMarkdown}
          onNewChat={() => {
            setActiveSection('chat');
            handleNewChat();
          }}
          themeMode={theme}
          onSetThemeMode={setTheme}
          customTheme={customTheme}
          onUpdateCustomTheme={setCustomTheme}
          resolvedDark={resolvedDark}
          onToggleTheme={() => setTheme(resolvedDark ? 'light' : 'dark')}
          firebaseLabel={firebaseUserEmail}
          onOpenAuth={() => setAuthOpen(true)}
          workspaceLanguage={workspaceLanguage}
          onChangeLanguage={handleChangeLanguage}
        />

        <main className="flex min-h-0 flex-1 flex-col">
          {activeSection === 'images' ? (
            <Suspense fallback={null}>
              <ImagesView
                visuals={libraryVisuals}
                onSaveVisual={(asset) => setLibraryVisuals((prev) => [asset, ...prev])}
                onDeleteVisual={(id) =>
                  setLibraryVisuals((prev) => prev.filter((v) => v.id !== id))
                }
                onStartChatWithPrompt={(prompt) => {
                  setActiveSection('chat');
                  setActiveConversationId(null);
                  void sendMessage(prompt);
                }}
              />
            </Suspense>
          ) : activeSection === 'library' ? (
            <Suspense fallback={null}>
              <LibraryView
                conversations={conversations}
                visuals={libraryVisuals}
                onDeleteVisual={(id) =>
                  setLibraryVisuals((prev) => prev.filter((v) => v.id !== id))
                }
                onOpenConversation={(id) => {
                  setActiveSection('chat');
                  setActiveConversationId(id);
                }}
                onOpenImagesStudio={() => setActiveSection('images')}
              />
            </Suspense>
          ) : activeSection === 'plugins' ? (
            <Suspense fallback={null}>
              <PluginsView
                plugins={pluginSettings}
                onUpdatePlugins={setPluginSettings}
                webSearchReady={webSearchReady}
                onTryPrompt={(prompt) => {
                  setActiveSection('chat');
                  setActiveConversationId(null);
                  void sendMessage(prompt);
                }}
              />
            </Suspense>
          ) : activeSection === 'scheduled' ? (
            <Suspense fallback={null}>
              <ScheduledView
                tasks={scheduledTasks}
                runningTaskId={runningTaskId}
                onAddTask={(task) =>
                  setScheduledTasks((prev) => [
                    {
                      ...task,
                      id: createId(),
                      createdAt: Date.now(),
                    },
                    ...prev,
                  ])
                }
                onToggleTask={(id) =>
                  setScheduledTasks((prev) =>
                    prev.map((t) => (t.id === id ? { ...t, enabled: !t.enabled } : t))
                  )
                }
                onDeleteTask={(id) =>
                  setScheduledTasks((prev) => prev.filter((t) => t.id !== id))
                }
                onRunNow={(task) => void runScheduledTask(task)}
                onOpenConversation={(id) => {
                  setActiveSection('chat');
                  setActiveConversationId(id);
                }}
              />
            </Suspense>
          ) : activeSection === 'maps' ? (
            <Suspense fallback={null}>
              <MapsView
                onSendToChat={(prompt) => {
                  setActiveSection('chat');
                  setActiveConversationId(null);
                  void sendMessage(prompt);
                }}
              />
            </Suspense>
          ) : activeSection === 'jobs' ? (
            <Suspense fallback={null}>
              <GlobalJobAgentView defaultName={userProfile.name} />
            </Suspense>
          ) : (
            <>
              {sharedLoadError && !activeConversation && (
                <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-yellow-500/30 dark:bg-yellow-500/10 dark:text-yellow-200 flex items-center justify-between gap-3">
                  <span>{sharedLoadError}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSharedLoadError(null);
                      window.history.replaceState({}, '', window.location.pathname);
                    }}
                    className="font-semibold underline hover:no-underline"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {sharedSnapshot && !activeConversation ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-200/80 bg-sky-50/80 px-4 py-2.5 text-xs dark:border-sky-500/20 dark:bg-sky-500/10">
                    <div className="min-w-0">
                      <span className="font-semibold text-sky-900 dark:text-sky-200">
                        Public Shared Conversation:
                      </span>{' '}
                      <span className="text-slate-700 dark:text-slate-300">
                        {sharedSnapshot.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const importedId = createId();
                          const now = Date.now();
                          const importedConv: Conversation = {
                            id: importedId,
                            title: sharedSnapshot.title,
                            createdAt: now,
                            updatedAt: now,
                            pinned: false,
                            archived: false,
                            model: sharedSnapshot.model,
                            messages: sharedSnapshot.messages,
                          };
                          setConversations((prev) => [importedConv, ...prev]);
                          setActiveConversationId(importedId);
                          setSharedSnapshot(null);
                          window.history.replaceState({}, '', window.location.pathname);
                        }}
                        className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950"
                      >
                        Continue in My Workspace
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSharedSnapshot(null);
                          window.history.replaceState({}, '', window.location.pathname);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        Start Fresh Chat
                      </button>
                    </div>
                  </div>
                  <ChatMessageList
                    messages={sharedSnapshot.messages}
                    isStreaming={false}
                    onRegenerate={() => {}}
                    onContinue={() => {}}
                    onEditPrompt={() => {}}
                    onSaveAnswer={handleSaveAnswer}
                    onShareAnswer={() => setShareOpen(true)}
                    onFeedback={() => {}}
                    speechOutputEnabled={pluginSettings.speechOutput}
                    speakingMessageId={speakingMessageId}
                    onSpeakMessage={handleSpeakMessage}
                    onStopSpeaking={handleStopSpeaking}
                  />
                </>
              ) : activeConversation && activeConversation.messages.length > 0 ? (
                <ChatMessageList
                  messages={activeConversation.messages}
                  isStreaming={isStreaming}
                  onRegenerate={handleRegenerate}
                  onContinue={handleContinue}
                  onEditPrompt={handleEditPrompt}
                  onEditAssistantMessage={handleEditAssistantMessage}
                  onSaveAnswer={handleSaveAnswer}
                  onShareAnswer={() => setShareOpen(true)}
                  onFeedback={handleFeedback}
                  speechOutputEnabled={pluginSettings.speechOutput}
                  speakingMessageId={speakingMessageId}
                  onSpeakMessage={handleSpeakMessage}
                  onStopSpeaking={handleStopSpeaking}
                />
              ) : (
                <div className="flex flex-1 overflow-y-auto">
                  <WelcomeScreen />
                </div>
              )}

              {pendingMemory && (
                <div className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/90 px-3.5 py-2 text-xs text-slate-800 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-slate-100">
                  <div className="flex min-w-0 items-center gap-2">
                    <Sparkles className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                    <span className="truncate">
                      Save to Memory ({pendingMemory.category}): <strong>{pendingMemory.content}</strong>
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const now = Date.now();
                        const clean = stripSensitiveFromMemory(pendingMemory.content);
                        if (clean) {
                          setMemories((prev) => [
                            {
                              id: `mem-${now}-${Math.random().toString(36).slice(2, 6)}`,
                              category: pendingMemory.category,
                              content: clean,
                              enabled: true,
                              createdAt: now,
                              updatedAt: now,
                            },
                            ...prev,
                          ]);
                        }
                        setPendingMemory(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-700"
                    >
                      <Check className="h-3 w-3" />
                      <span>Remember</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingMemory(null)}
                      aria-label="Dismiss memory suggestion"
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <Composer
                value={composerValue}
                onChange={setComposerValue}
                attachments={attachments}
                onAddAttachments={(files) => setAttachments((prev) => [...prev, ...files])}
                onRemoveAttachment={(id) =>
                  setAttachments((prev) => prev.filter((a) => a.id !== id))
                }
                onSend={() => void sendMessage()}
                onStop={handleStop}
                isStreaming={isStreaming}
                onOpenLegal={(tab) => setLegalTab(tab)}
                wakeStatusCaption={wakeStatus.caption}
                wakeAwake={wakeStatus.awake}
                wakeMicSlot={
                  <ElisaWakeOrb
                    compact
                    workspaceLanguage={workspaceLanguage}
                    paused={isStreaming || voiceAvatarOpen || Boolean(speakingMessageId)}
                    onTranscriptToBox={(spoken) => setComposerValue(spoken)}
                    onSubmitQuestion={(spoken) => void sendMessage(spoken, true)}
                    onStatusChange={setWakeStatus}
                  />
                }
                autoSpeakEnabled={pluginSettings.speechOutput}
                onToggleAutoSpeak={() =>
                  setPluginSettings((prev) => ({
                    ...prev,
                    speechOutput: !prev.speechOutput,
                  }))
                }
                isSpeakingResponse={Boolean(speakingMessageId)}
                hasLastAnswer={Boolean(lastAssistantMessage)}
                onStopSpeaking={handleStopSpeaking}
                onReplayLastAnswer={handleReplayLastAnswer}
              />

              {/* Screenshot 5: Prompt suggestion cards moved directly below the message input box */}
              {!sharedSnapshot && (!activeConversation || activeConversation.messages.length === 0) && (
                <PromptSuggestionsGrid
                  onSelectPrompt={(prompt) => void sendMessage(prompt)}
                />
              )}
            </>
          )}
        </main>
      </div>

      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsModal
            isOpen={settingsOpen}
            initialTab={settingsTab}
            onClose={() => setSettingsOpen(false)}
            theme={theme}
            onSetTheme={setTheme}
            userProfile={userProfile}
            onUpdateProfile={setUserProfile}
            avatarSettings={avatarSettings}
            onUpdateAvatarSettings={setAvatarSettings}
            onExportAll={handleExportAll}
            onClearAll={() => {
              setConversations([]);
              setActiveConversationId(null);
            }}
            conversationCount={conversations.length}
            providers={providers}
            onRefreshProviders={refreshProviders}
            memories={memories}
            memoryEnabled={memoryEnabled}
            onToggleMemoryEnabled={setMemoryEnabled}
            onUpdateMemories={setMemories}
            firebaseUid={firebaseUid}
            firebaseUserEmail={firebaseUserEmail}
            onOpenAuth={() => setAuthOpen(true)}
            lastCloudSyncAt={lastCloudSyncAt}
            workspaceLanguage={workspaceLanguage}
            onChangeLanguage={handleChangeLanguage}
            onSyncNow={async () => {
              try {
                const synced = await pushAndMergeCloudSync({
                  userName: userProfile.name,
                  memories,
                  conversations,
                  theme,
                  selectedModel,
                  avatarSettings,
                  memoryEnabled,
                });
                setMemories(synced.mergedMemories);
                setConversations(synced.mergedConversations);
                if (synced.cloudPrefs) {
                  setTheme(synced.cloudPrefs.theme);
                  setMemoryEnabled(synced.cloudPrefs.memoryEnabled);
                }
                setLastCloudSyncAt(synced.syncedAt);
                return {
                  ok: true,
                  message: `Synced ${synced.mergedConversations.length} chats and ${synced.mergedMemories.length} memories (API keys excluded).`,
                };
              } catch (err: unknown) {
                return {
                  ok: false,
                  message: err instanceof Error ? err.message : 'Cloud sync failed.',
                };
              }
            }}
          />
        )}

        {roadmapOpen && <RoadmapModal isOpen={roadmapOpen} onClose={() => setRoadmapOpen(false)} />}
        {appsOpen && <AppsModal isOpen={appsOpen} onClose={() => setAppsOpen(false)} publicUrl={publicUrl} />}
        {shareOpen && (
          <ShareModal
            isOpen={shareOpen}
            onClose={() => setShareOpen(false)}
            publicUrl={publicUrl}
            activeConversation={activeConversation}
          />
        )}
        {customizeSidebarOpen && (
          <CustomizeSidebarModal
            isOpen={customizeSidebarOpen}
            onClose={() => setCustomizeSidebarOpen(false)}
            prefs={sidebarPrefs}
            onUpdatePrefs={setSidebarPrefs}
          />
        )}
        {songStudioOpen && (
          <SongStudioModal
            isOpen={songStudioOpen}
            userName={userProfile.name}
            onClose={() => setSongStudioOpen(false)}
          />
        )}
        {authOpen && (
          <AuthModal
            isOpen={authOpen}
            onClose={() => setAuthOpen(false)}
            firebaseUid={firebaseUid}
            firebaseUserEmail={firebaseUserEmail}
          />
        )}
        {legalTab && (
          <LegalModal
            isOpen={Boolean(legalTab)}
            initialTab={legalTab}
            onClose={() => setLegalTab(null)}
          />
        )}
        {voiceAvatarOpen && (
          <ElisaVoiceAvatar
            open={voiceAvatarOpen}
            onClose={() => setVoiceAvatarOpen(false)}
            userName={userProfile.name}
            isStreaming={isStreaming}
            speechOutputEnabled={pluginSettings.speechOutput}
            latestAssistantReply={
              activeConversation?.messages
                .slice()
                .reverse()
                .find((m) => m.role === 'assistant' && !m.error)?.content
            }
            workspaceLanguage={workspaceLanguage}
            avatarSettings={avatarSettings}
            onUpdateAvatarSettings={setAvatarSettings}
            onUpdateUserName={handleUpdateUserName}
            onAskVoicePrompt={(prompt) => void sendMessage(prompt)}
            onOpenSongStudio={() => setSongStudioOpen(true)}
            externalSinging={songStudioOpen}
          />
        )}
      </Suspense>
      <OfflineIndicator />

      {profileLocked && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/95 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label="Unlock ELISA-VOICE Workspace"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setLockError(null);
              try {
                const res = await fetch(apiUrl('/api/profile-lock/verify'), {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ password: lockPasswordInput }),
                });
                const data = (await res.json()) as { valid?: boolean; ok?: boolean; error?: string };
                if (res.ok && (data.valid || data.ok)) {
                  setProfileLocked(false);
                  setLockPasswordInput('');
                } else {
                  setLockError(data.error || 'Incorrect password.');
                }
              } catch {
                setLockError('Unable to reach local server for unlock.');
              }
            }}
            className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 text-slate-100 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold">ELISA-VOICE 2.0 Locked</h2>
                <p className="text-xs text-slate-400">Enter your local profile password to continue.</p>
              </div>
            </div>
            <input
              type="password"
              autoFocus
              value={lockPasswordInput}
              onChange={(e) => setLockPasswordInput(e.target.value)}
              placeholder="Profile password"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
            {lockError && <p className="text-xs text-red-400">{lockError}</p>}
            <button
              type="submit"
              disabled={!lockPasswordInput}
              className="w-full rounded-xl bg-sky-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              Unlock Workspace
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
