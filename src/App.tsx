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
  GeneratedMediaItem,
  GeneratedProjectFile,
  LibraryVisualAsset,
  MemoryItem,
  PendingMemorySuggestion,
  PluginSettings,
  ProviderOption,
  ScheduledTask,
  SidebarPrefs,
  ThemePreference,
  TokenUsage,
  ToolActionId,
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
import { WelcomeGateModal } from './components/WelcomeGateModal';
import { LoginRequiredModal } from './components/LoginRequiredModal';
import { GuestReminderBanner } from './components/GuestReminderBanner';
import { ToolsMenu, TOOL_MENU_OPTIONS } from './components/ToolsMenu';
import { DocumentCreatorModal } from './components/DocumentCreatorModal';
import { ArtifactPreviewModal } from './components/ArtifactPreviewModal';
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
  isInvalidUserName,
  isPersonalizedUserName,
} from './lib/nameExtractor';
import {
  ActiveImageRef,
  classifyChatIntent,
  findLatestActiveImage,
  findOriginalUploadedImage,
  resolveImageUrlToDataUrl,
} from './lib/imageIntent';
import {
  finalizeAndValidateEditedImage,
  prepareLocalizedEditMask,
  runFreeClientImageEngine,
} from './lib/freeImageEngine';
import { executeSmartFreeEdit } from './lib/executeSmartFreeEdit';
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
  getAuthHeaders,
  subscribeFirebaseAuth,
  syncFirebaseUserAccount,
  testConnection,
} from './lib/firebase';
import { extractCodeProjectFiles } from './lib/documentGenerator';

const CONVERSATIONS_KEY = 'elisa-conversations-v1';
const PROFILE_KEY = 'elisa-profile-v1';
const THEME_KEY = 'elisa-theme';
const WORKSPACE_ID_KEY = 'elisa-workspace-id';
const VISUALS_KEY = 'elisa-visuals-v1';
const SCHEDULED_KEY = 'elisa-scheduled-v1';
const PLUGINS_KEY = 'elisa-plugins-v1';
const SIDEBAR_PREFS_KEY = 'elisa-sidebar-prefs-v1';
const GUEST_ACCEPTED_KEY = 'elisa-guest-accepted-v1';
const PROTECTED_SECTIONS = new Set<ActiveSection>(['images', 'maps', 'jobs']);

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
  if (!cleanName || isInvalidUserName(cleanName)) {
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
  const [firebaseUserName, setFirebaseUserName] = useState<string | null>(null);
  const [firebaseUserPhoto, setFirebaseUserPhoto] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [guestModeAccepted, setGuestModeAccepted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(GUEST_ACCEPTED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [loginPrompt, setLoginPrompt] = useState<{ open: boolean; featureLabel?: string }>({
    open: false,
  });
  const [inlineBannerDismissed, setInlineBannerDismissed] = useState(false);
  const [guestToastOpen, setGuestToastOpen] = useState(false);
  const [guestTextCount, setGuestTextCount] = useState(0);
  const [activeTool, setActiveTool] = useState<ToolActionId | null>(null);
  const [activeEditImage, setActiveEditImage] = useState<ActiveImageRef | null>(null);
  const [studioHandoff, setStudioHandoff] = useState<{ dataUrl: string; prompt?: string; nonce: number } | null>(null);
  const editSessionByConvRef = useRef<Record<string, string>>({});

  useEffect(() => {
    setActiveEditImage(null);
  }, [activeConversationId]);
  const [docCreatorState, setDocCreatorState] = useState<{
    open: boolean;
    title: string;
    content: string;
  }>({ open: false, title: 'ELISA-VOICE Document', content: '' });
  const [previewProjectState, setPreviewProjectState] = useState<{
    open: boolean;
    title: string;
    files: GeneratedProjectFile[];
  }>({ open: false, title: 'Generated Project', files: [] });
  const pendingActionRef = useRef<(() => void) | null>(null);
  const composerFileInputRef = useRef<HTMLInputElement | null>(null);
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
      setFirebaseUserName(verified && user ? user.displayName ?? null : null);
      setFirebaseUserPhoto(verified && user ? user.photoURL ?? null : null);
      setAuthReady(true);
      if (verified && user) {
        setLoginPrompt({ open: false });
        setGuestToastOpen(false);
        if (pendingActionRef.current) {
          const fn = pendingActionRef.current;
          pendingActionRef.current = null;
          window.setTimeout(() => fn(), 120);
        }
        if (
          user.displayName &&
          user.displayName.trim().toLowerCase() !== 'pooja' &&
          !isPersonalizedUserName(userProfile.name)
        ) {
          setUserProfile((prev) => ({ ...prev, name: user.displayName || prev.name }));
        }
      }
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Periodic gentle reminder toast for extended Guest Mode sessions (every 8 minutes)
  useEffect(() => {
    if (firebaseUid || !guestModeAccepted) return;
    const timer = window.setInterval(() => {
      setGuestToastOpen(true);
    }, 8 * 60_000);
    return () => window.clearInterval(timer);
  }, [firebaseUid, guestModeAccepted]);

  const isAuthenticated = Boolean(firebaseUid);

  const requireAuth = useCallback(
    (featureLabel: string, resumeAction?: () => void): boolean => {
      if (firebaseUid) return true;
      pendingActionRef.current = resumeAction ?? null;
      setLoginPrompt({ open: true, featureLabel });
      return false;
    },
    [firebaseUid]
  );

  const handleContinueAsGuest = useCallback(() => {
    setGuestModeAccepted(true);
    try {
      localStorage.setItem(GUEST_ACCEPTED_KEY, '1');
    } catch {
      // Ignore storage failure
    }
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
        const [appCheckHeaders, authHeaders] = await Promise.all([
          getAppCheckHeader(),
          getAuthHeaders(),
        ]);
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
              ...authHeaders,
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
                ...authHeaders,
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
          let errorCode = '';
          try {
            const contentType = (response.headers.get('content-type') || '').toLowerCase();
            if (contentType.includes('application/json')) {
              const errJson = (await response.json()) as { error?: string; code?: string };
              if (errJson.error) errorText = errJson.error;
              if (errJson.code) errorCode = errJson.code;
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
          if (response.status === 401 && errorCode === 'AUTH_REQUIRED') {
            setLoginPrompt({ open: true, featureLabel: 'Uploads & Advanced AI Tools' });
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

      // Enforce guest text-only restriction client-side (also enforced server-side)
      if (currentAttachments.length > 0 && !isAuthenticated) {
        requireAuth('File & Image Uploads');
        return;
      }

      // Gentle reminder toast every 4 guest text messages
      if (!isAuthenticated) {
        setGuestTextCount((prev) => {
          const next = prev + 1;
          if (next % 4 === 0) {
            setGuestToastOpen(true);
          }
          return next;
        });
      }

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

      // AI-Powered 7-way Multimodal Intent Routing (directly inside normal ELISA Chat — no separate Studio needed!)
      const toolForSend = overridePrompt ? null : activeTool;
      const historyWithoutCurrent = nextHistory.slice(0, -1);
      const latestActiveRef = activeEditImage || findLatestActiveImage(historyWithoutCurrent);

      const classified = !toolForSend
        ? await classifyChatIntent({
            text,
            currentAttachments,
            historyWithoutCurrent,
            activeImage: latestActiveRef,
          })
        : null;

      const isImageIntent =
        classified &&
        (classified.intent === 'image_generate' ||
          classified.intent === 'image_edit' ||
          classified.intent === 'image_explain_and_edit' ||
          classified.intent === 'image_followup_edit');

      if (isImageIntent && !isAuthenticated) {
        requireAuth(
          classified.intent === 'image_generate' ? 'Create Image' : 'Edit Image'
        );
        return;
      }

      const resolvedTool: ToolActionId | null =
        toolForSend ||
        (classified
          ? classified.intent === 'image_generate'
            ? 'create-image'
            : classified.intent === 'image_edit' ||
                classified.intent === 'image_explain_and_edit' ||
                classified.intent === 'image_followup_edit'
              ? 'edit-image'
              : null
          : null);

      if (
        resolvedTool &&
        isAuthenticated &&
        (resolvedTool === 'create-image' ||
          resolvedTool === 'edit-image' ||
          resolvedTool === 'create-video' ||
          resolvedTool === 'generate-audio' ||
          resolvedTool === 'deep-research')
      ) {
        const updateMsg = (patch: Partial<ChatMessage>) => {
          setConversations((prev) =>
            prev.map((c) =>
              c.id !== targetConversationId
                ? c
                : {
                    ...c,
                    updatedAt: Date.now(),
                    messages: c.messages.map((m) =>
                      m.id === assistantMsg.id ? { ...m, ...patch } : m
                    ),
                  }
            )
          );
        };
        setIsStreaming(true);
        setActiveTool(null);
        const startedAt = Date.now();
        try {
          const authHeaders = await getAuthHeaders();
          if (resolvedTool === 'create-image' || resolvedTool === 'edit-image') {
            const attachedImgs = currentAttachments.filter((a) => a.isImage);
            const isEdit = resolvedTool === 'edit-image';
            const explainAndEdit = classified?.intent === 'image_explain_and_edit';

            let primaryImageDataUrl: string | undefined;
            let primaryMimeType: string | undefined;
            let referenceImages: Array<{ dataUrl: string; mimeType?: string }> = [];

            if (isEdit) {
              if (attachedImgs.length > 0) {
                primaryImageDataUrl = attachedImgs[0].content;
                primaryMimeType = attachedImgs[0].mimeType;
                referenceImages = attachedImgs.slice(1, 4).map((a) => ({
                  dataUrl: a.content,
                  mimeType: a.mimeType,
                }));
              } else if (classified?.preferOriginalUpload) {
                const origRef = findOriginalUploadedImage(historyWithoutCurrent) || latestActiveRef;
                if (origRef) {
                  primaryImageDataUrl = origRef.dataUrl;
                  primaryMimeType = origRef.mimeType;
                }
              } else if (latestActiveRef) {
                primaryImageDataUrl = latestActiveRef.dataUrl;
                primaryMimeType = latestActiveRef.mimeType;
              }
            }

            if (isEdit && !primaryImageDataUrl) {
              throw new Error(
                'Please upload an image to edit or click "Continue Editing" on an image in this chat.'
              );
            }

            const imgPrompt = classified?.prompt || text;
            const targetAspect = classified?.aspectRatio || '1:1';
            const targetStyle = classified?.style || 'Photorealistic';

            // Step 0 (Edit Mode): Try Smart Direct Free Edit right inside Chat (₹0 cost, 100% identity safe)!
            let maskPlan: Awaited<ReturnType<typeof prepareLocalizedEditMask>> | null = null;
            if (isEdit && primaryImageDataUrl) {
              const smartRes = await executeSmartFreeEdit({
                instruction: imgPrompt,
                sourceDataUrl: primaryImageDataUrl,
                originalDataUrl: primaryImageDataUrl,
                mimeType: primaryMimeType,
                secondaryImageDataUrl: referenceImages[0]?.dataUrl,
                authHeaders,
                onStatus: (status) => updateMsg({ content: status }),
              });

              if (smartRes.status === 'edited') {
                const mediaItem: GeneratedMediaItem = {
                  id: createId(),
                  kind: 'image',
                  title: smartRes.label,
                  mimeType: smartRes.mimeType,
                  dataUrl: smartRes.dataUrl,
                  model: smartRes.engineUsed,
                };
                setActiveEditImage({
                  dataUrl: mediaItem.dataUrl,
                  mimeType: mediaItem.mimeType,
                  title: mediaItem.title,
                });
                setLibraryVisuals((prev) => [
                  {
                    id: `vis-${mediaItem.id}`,
                    title: mediaItem.title,
                    prompt: imgPrompt,
                    style: targetStyle,
                    aspectRatio: targetAspect,
                    imageDataUrl: mediaItem.dataUrl,
                    engineUsed: mediaItem.model,
                    createdAt: Date.now(),
                  },
                  ...prev,
                ]);
                updateMsg({
                  model: smartRes.engineUsed,
                  content: `Edited image for: **${text}**\n\n_${smartRes.message}_`,
                  media: [mediaItem],
                  toolUsed: 'edit-image',
                  durationMs: Date.now() - startedAt,
                });
                return;
              }

              if (smartRes.status === 'needs-composite-photo') {
                updateMsg({
                  model: 'free-vision-composite',
                  content: `${smartRes.reason}\n\n**Do free tarike (₹0 cost, bina kisi error ke):**\n1. Isi chat mein **room photo + kisi person ki photo dono saath attach** karke dubara bhejein — ELISA automatically chair par place kar degi.\n2. Ya niche **Open in Local Free Editor (₹0)** button dabayein — chair already detected hai, bas person ki photo select karke position/size set karein.`,
                  toolUsed: 'edit-image',
                  durationMs: Date.now() - startedAt,
                });
                return;
              }

              if (smartRes.status === 'needs-mask') {
                updateMsg({
                  model: 'local-free-editor',
                  content: `${smartRes.message}\n\nClick **Open in Local Free Editor (₹0)** below to paint the exact region with the Mask Brush.`,
                  toolUsed: 'edit-image',
                  durationMs: Date.now() - startedAt,
                });
                return;
              }

              // Only generative-only requests proceed to Gemini Image API check
              updateMsg({
                content: 'Source Image Lock: locating exact target region and generating preservation mask...',
              });
              maskPlan = await prepareLocalizedEditMask({
                sourceImageDataUrl: primaryImageDataUrl,
                mimeType: primaryMimeType,
                instruction: imgPrompt,
                authHeaders,
              });
            } else {
              updateMsg({
                content: 'Preparing high-quality free image generation...',
              });
            }

            const existingEditSessionId = editSessionByConvRef.current[targetConversationId];

            const res = await fetch(apiUrl('/api/images/studio'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...authHeaders },
              body: JSON.stringify({
                mode: isEdit ? 'edit' : 'generate',
                engine: 'auto',
                prompt: imgPrompt,
                imageDataUrl: primaryImageDataUrl,
                mimeType: primaryMimeType,
                maskDataUrl: maskPlan?.maskDataUrl,
                editScope: maskPlan?.editScope,
                hasHuman: maskPlan?.hasHuman,
                targetObject: maskPlan?.targetObject,
                editPrompt: maskPlan?.editPrompt,
                editSessionId: isEdit ? existingEditSessionId : undefined,
                referenceImages: referenceImages.length > 0 ? referenceImages : undefined,
                style: targetStyle,
                aspectRatio: targetAspect,
                explainAndEdit,
                explanationQuery: classified?.explanationQuery,
              }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              title?: string;
              imageDataUrl?: string;
              usedHardMask?: boolean;
              editSessionId?: string;
              needsClientHfRender?: boolean;
              sourceImageLock?: boolean;
              allowTextToImageFallback?: boolean;
              enhancedPrompt?: string;
              editInstruction?: string;
              retryPrompt?: string;
              verifyRequirement?: string;
              hfWidth?: number;
              hfHeight?: number;
              clientFallbackUrl?: string;
              mimeType?: string;
              engineUsed?: string;
              explanation?: string;
              notice?: string;
              localToolHint?: string;
              error?: string;
            };
            let resolvedDataUrl = data.imageDataUrl;
            let resolvedMimeType = data.mimeType || 'image/png';
            let usedEngine = data.engineUsed || (isEdit ? 'gemini-nano-banana-3' : 'free-ai-flux');
            let resolvedNotice = data.notice;

            if (isEdit && data.editSessionId) {
              editSessionByConvRef.current[targetConversationId] = data.editSessionId;
            }

            if (resolvedDataUrl && isEdit && primaryImageDataUrl) {
              // Step 2 (Server Gemini Edit): Composite onto original pixels outside mask + verify side-by-side identity!
              updateMsg({
                content: 'Blending edited region onto original pixels and verifying identity...',
              });
              const validation = await finalizeAndValidateEditedImage({
                sourceImageDataUrl: primaryImageDataUrl,
                editedImageDataUrl: resolvedDataUrl,
                maskDataUrl: maskPlan?.maskDataUrl,
                editScope: maskPlan?.editScope || 'localized',
                hasHuman: maskPlan?.hasHuman ?? true,
                requirement: maskPlan?.verificationChecklist || imgPrompt,
                authHeaders,
                skipMaskComposite: Boolean(data.usedHardMask) && maskPlan?.editScope === 'global',
              });
              if (!validation.accepted) {
                throw new Error(
                  `Source Image Lock rejected the edited output to protect your original photo. ${
                    !validation.samePersonIdentity
                      ? 'The result altered or replaced the original person.'
                      : validation.reason || 'Validation failed.'
                  }`
                );
              }
              resolvedDataUrl = validation.finalDataUrl;
              resolvedMimeType = 'image/png';
              const pct = validation.pixelMetrics?.protectedPreservedPct;
              resolvedNotice =
                maskPlan?.maskDataUrl && pct !== undefined
                  ? `Source Image Locked (${pct}% protected pixels preserved · identity verified).`
                  : 'Source Image Locked (identity verified against original photo).';
            } else if (!resolvedDataUrl && !isEdit && data.needsClientHfRender && data.enhancedPrompt) {
              const clientRes = await runFreeClientImageEngine({
                isEdit: false,
                allowTextToImageFallback: data.allowTextToImageFallback !== false,
                enhancedPrompt: data.enhancedPrompt,
                retryPrompt: data.retryPrompt,
                verifyRequirement: data.verifyRequirement,
                clientFallbackUrl: data.clientFallbackUrl,
                width: data.hfWidth || 768,
                height: data.hfHeight || 768,
                authHeaders,
                onStatus: (status) => updateMsg({ content: status }),
              });
              resolvedDataUrl = clientRes.imageDataUrl;
              resolvedMimeType = clientRes.mimeType;
              usedEngine = clientRes.engineUsed;
              resolvedNotice = clientRes.notice;
            } else if (!resolvedDataUrl && !isEdit && data.clientFallbackUrl) {
              resolvedDataUrl = await resolveImageUrlToDataUrl(data.clientFallbackUrl);
            }
            if (!res.ok || !resolvedDataUrl) {
              if (isEdit && (res.status === 429 || res.status === 503)) {
                updateMsg({
                  model: 'local-free-editor',
                  content: `Yeh generative AI edit (jaise sunglasses hatana ya naya face synthesize karna) Free Tier Gemini image quota **limit: 0** ki wajah se cloud par available nahi hai — aapki original photo bilkul safe hai.\n\n**Abhi ₹0 mein directly kya kar sakte hain:**\n- Photo attach karke likhein: **"change shirt color to blue"**, **"remove text at top"**, **"blur background"**, **"brighter"**, **"remove background"**, **"upscale 2x"**, **"crop 1:1"**, ya **"add text \\"Monesh\\""**\n- Ya niche **Open in Local Free Editor (₹0)** button dabayein (Mask Brush, Heal, Photo Layer Composite, BG Cutout, Crop & Upscale sab free hai).`,
                  toolUsed: 'edit-image',
                  durationMs: Date.now() - startedAt,
                });
                return;
              }
              const hint = data.localToolHint ? `\n\n${data.localToolHint}` : '';
              throw new Error(
                (data.error ||
                  (isEdit
                    ? 'Source Image Lock: No compatible Gemini editing model is available on this account tier. Your original photograph is preserved untouched.'
                    : `Image generation failed (${res.status}).`)) + hint
              );
            }
            const mediaItem: GeneratedMediaItem = {
              id: createId(),
              kind: 'image',
              title: data.title || imgPrompt.slice(0, 60),
              mimeType: resolvedMimeType,
              dataUrl: resolvedDataUrl,
              model: usedEngine,
            };
            // Save validated edited image as active source for consecutive multi-turn edits!
            setActiveEditImage({
              dataUrl: mediaItem.dataUrl,
              mimeType: mediaItem.mimeType,
              title: mediaItem.title,
            });
            setLibraryVisuals((prev) => [
              {
                id: `vis-${mediaItem.id}`,
                title: mediaItem.title,
                prompt: imgPrompt,
                style: targetStyle,
                aspectRatio: targetAspect,
                imageDataUrl: mediaItem.dataUrl,
                engineUsed: mediaItem.model,
                createdAt: Date.now(),
              },
              ...prev,
            ]);
            const headingLine = isEdit
              ? `Edited image for: **${text}**`
              : `Generated image for: **${text}**`;
            const bodyText = data.explanation
              ? `${data.explanation}\n\n${headingLine}`
              : headingLine;
            updateMsg({
              model: usedEngine,
              content: bodyText + (resolvedNotice ? `\n\n_${resolvedNotice}_` : ''),
              media: [mediaItem],
              toolUsed: resolvedTool,
              durationMs: Date.now() - startedAt,
            });
          } else if (resolvedTool === 'create-video') {
            const res = await fetch(apiUrl('/api/video/generate'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...authHeaders },
              body: JSON.stringify({ prompt: text, aspectRatio: '16:9', durationSec: 5 }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              videoDataUrl?: string;
              mimeType?: string;
              model?: string;
              error?: string;
            };
            if (!res.ok || !data.videoDataUrl) {
              throw new Error(data.error || `Video generation failed (${res.status}).`);
            }
            updateMsg({
              content: `Generated video for: **${text}**`,
              media: [
                {
                  id: createId(),
                  kind: 'video',
                  title: text.slice(0, 60),
                  mimeType: data.mimeType || 'video/mp4',
                  dataUrl: data.videoDataUrl,
                  model: data.model || 'gemini-omni-1.2-flash',
                },
              ],
              toolUsed: 'create-video',
              durationMs: Date.now() - startedAt,
            });
          } else if (resolvedTool === 'generate-audio') {
            const res = await fetch(apiUrl('/api/audio/tts'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...authHeaders },
              body: JSON.stringify({ text, voiceName: 'kore' }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              audioDataUrl?: string;
              mimeType?: string;
              model?: string;
              error?: string;
            };
            if (!res.ok || !data.audioDataUrl) {
              throw new Error(data.error || `Audio generation failed (${res.status}).`);
            }
            updateMsg({
              content: `Synthesized spoken audio narration for:\n\n> ${text}`,
              media: [
                {
                  id: createId(),
                  kind: 'audio',
                  title: text.slice(0, 48),
                  mimeType: data.mimeType || 'audio/wav',
                  dataUrl: data.audioDataUrl,
                  model: data.model || 'gemini-3.8-flash-lite-tts',
                },
              ],
              toolUsed: 'generate-audio',
              durationMs: Date.now() - startedAt,
            });
          } else if (resolvedTool === 'deep-research') {
            updateMsg({ webSearchUsed: true, toolUsed: 'deep-research' });
            const res = await fetch(apiUrl('/api/deep-research'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...authHeaders },
              body: JSON.stringify({ query: text, language: workspaceLanguage }),
            });
            if (!res.ok) {
              const errData = (await res.json().catch(() => ({}))) as { error?: string };
              throw new Error(errData.error || `Deep Research failed (${res.status}).`);
            }
            const reader = res.body?.getReader();
            if (!reader) throw new Error('Deep Research stream unavailable.');
            const dec = new TextDecoder();
            let buf = '';
            let acc = '';
            let sources: WebSource[] | undefined;
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buf += dec.decode(value, { stream: true });
              const lines = buf.split('\n');
              buf = lines.pop() ?? '';
              for (const ln of lines) {
                const t = ln.trim();
                if (!t.startsWith('data:')) continue;
                try {
                  const frame = JSON.parse(t.slice(5).trim()) as {
                    text?: string;
                    sources?: WebSource[];
                    error?: string;
                  };
                  if (frame.error) throw new Error(frame.error);
                  if (frame.text) {
                    acc += frame.text;
                    updateMsg({ content: acc, webSearchUsed: true });
                  }
                  if (Array.isArray(frame.sources) && frame.sources.length > 0) {
                    sources = frame.sources;
                  }
                } catch {
                  // Ignore partial SSE chunk
                }
              }
            }
            updateMsg({
              content: acc || 'Deep Research returned an empty report.',
              sources,
              webSearchUsed: true,
              toolUsed: 'deep-research',
              durationMs: Date.now() - startedAt,
            });
          }
        } catch (err) {
          updateMsg({
            error: err instanceof Error ? err.message : 'Tool request failed.',
            durationMs: Date.now() - startedAt,
          });
        } finally {
          setIsStreaming(false);
        }
        return;
      }

      if (toolForSend === 'generate-code') {
        setActiveTool(null);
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
      isAuthenticated,
      requireAuth,
      activeTool,
      activeEditImage,
      selectedModel,
      activeConversationId,
      conversations,
      userProfile.name,
      workspaceLanguage,
      streamAssistantReply,
      handleUpdateUserName,
      memoryEnabled,
      memories,
    ]
  );

  const handleSelectTool = useCallback(
    (tool: ToolActionId) => {
      const option = TOOL_MENU_OPTIONS.find((o) => o.id === tool);
      const label = option?.label || tool;
      if (
        !requireAuth(label, () => {
          handleSelectTool(tool);
        })
      ) {
        return;
      }
      if (tool === 'upload-files' || tool === 'analyze-image' || tool === 'data-analysis') {
        if (tool === 'analyze-image' && !composerValue.trim()) {
          setComposerValue('Analyze this image in detail: ');
        } else if (tool === 'data-analysis' && !composerValue.trim()) {
          setComposerValue('Analyze this spreadsheet/data and summarize key insights: ');
        }
        composerFileInputRef.current?.click();
        return;
      }
      if (tool === 'create-documents') {
        const latestMsg = [...(activeConversation?.messages ?? [])]
          .reverse()
          .find((m) => m.role === 'assistant' && m.content && !m.error);
        setDocCreatorState({
          open: true,
          title: 'ELISA-VOICE Document',
          content: latestMsg?.content || '',
        });
        return;
      }
      if (tool === 'edit-image') {
        setActiveTool('edit-image');
        if (!attachments.some((a) => a.isImage)) {
          composerFileInputRef.current?.click();
        }
        return;
      }
      if (tool === 'generate-code') {
        setActiveTool('generate-code');
        if (!composerValue.trim()) {
          setComposerValue(
            'Build a clean responsive HTML/CSS/JS web app in labeled code blocks (```html index.html): '
          );
        }
        return;
      }
      setActiveTool(tool);
    },
    [requireAuth, composerValue, activeConversation, attachments]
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

      const prevAssistant = activeConversation.messages[idx];
      const historyBeforeAssistant = activeConversation.messages.slice(0, idx);
      const prevUserMsg = [...historyBeforeAssistant].reverse().find((m) => m.role === 'user');
      const newAssistantId = createId();
      const replacementMsg: ChatMessage = {
        id: newAssistantId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        model: prevAssistant?.model || selectedModel,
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

      // Re-run real image generation / editing directly when regenerating an image message!
      if (
        prevUserMsg &&
        (prevAssistant?.toolUsed === 'create-image' || prevAssistant?.toolUsed === 'edit-image')
      ) {
        const isEdit = prevAssistant.toolUsed === 'edit-image';
        const attachedImgs = prevUserMsg.attachments?.filter((a) => a.isImage) ?? [];
        const fallbackRef = isEdit
          ? findLatestActiveImage(historyBeforeAssistant.slice(0, -1))
          : null;
        const primaryDataUrl = attachedImgs[0]?.content || fallbackRef?.dataUrl;
        const primaryMime = attachedImgs[0]?.mimeType || fallbackRef?.mimeType;
        const updateMsg = (patch: Partial<ChatMessage>) => {
          setConversations((prev) =>
            prev.map((c) =>
              c.id !== activeConversation.id
                ? c
                : {
                    ...c,
                    updatedAt: Date.now(),
                    messages: c.messages.map((m) =>
                      m.id === newAssistantId ? { ...m, ...patch } : m
                    ),
                  }
            )
          );
        };
        setIsStreaming(true);
        const startedAt = Date.now();
        try {
          const authHeaders = await getAuthHeaders();
          let maskPlan: Awaited<ReturnType<typeof prepareLocalizedEditMask>> | null = null;
          if (isEdit && primaryDataUrl) {
            const smartRes = await executeSmartFreeEdit({
              instruction: prevUserMsg.content,
              sourceDataUrl: primaryDataUrl,
              originalDataUrl: primaryDataUrl,
              mimeType: primaryMime,
              secondaryImageDataUrl: attachedImgs.length > 1 ? attachedImgs[1].content : undefined,
              authHeaders,
              onStatus: (status) => updateMsg({ content: status }),
            });
            if (smartRes.status === 'edited') {
              const mediaItem: GeneratedMediaItem = {
                id: createId(),
                kind: 'image',
                title: smartRes.label,
                mimeType: smartRes.mimeType,
                dataUrl: smartRes.dataUrl,
                model: smartRes.engineUsed,
              };
              setActiveEditImage({
                dataUrl: mediaItem.dataUrl,
                mimeType: mediaItem.mimeType,
                title: mediaItem.title,
              });
              updateMsg({
                model: smartRes.engineUsed,
                content: `Regenerated edited image for: **${prevUserMsg.content}**\n\n_${smartRes.message}_`,
                media: [mediaItem],
                toolUsed: 'edit-image',
                durationMs: Date.now() - startedAt,
              });
              return;
            }
            if (smartRes.status === 'needs-composite-photo') {
              updateMsg({
                model: 'free-vision-composite',
                content: `${smartRes.reason}\n\nAttach **both** the room photo and a person photo together in Chat for instant ₹0 auto-placement, or click **Open in Local Free Editor (₹0)** below.`,
                toolUsed: 'edit-image',
                durationMs: Date.now() - startedAt,
              });
              return;
            }
            if (smartRes.status === 'needs-mask') {
              updateMsg({
                model: 'local-free-editor',
                content: `${smartRes.message}\n\nClick **Open in Local Free Editor (₹0)** below to brush the exact region.`,
                toolUsed: 'edit-image',
                durationMs: Date.now() - startedAt,
              });
              return;
            }
            updateMsg({
              content: 'Source Image Lock: regenerating localized preservation mask...',
            });
            maskPlan = await prepareLocalizedEditMask({
              sourceImageDataUrl: primaryDataUrl,
              mimeType: primaryMime,
              instruction: prevUserMsg.content,
              authHeaders,
            });
          }

          const res = await fetch(apiUrl('/api/images/studio'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({
              mode: isEdit ? 'edit' : 'generate',
              engine: 'auto',
              prompt: prevUserMsg.content,
              imageDataUrl: primaryDataUrl,
              mimeType: primaryMime,
              maskDataUrl: maskPlan?.maskDataUrl,
              editScope: maskPlan?.editScope,
              hasHuman: maskPlan?.hasHuman,
              targetObject: maskPlan?.targetObject,
              editPrompt: maskPlan?.editPrompt,
              editSessionId: isEdit ? editSessionByConvRef.current[activeConversation.id] : undefined,
              referenceImages:
                attachedImgs.length > 1
                  ? attachedImgs.slice(1, 4).map((a) => ({ dataUrl: a.content, mimeType: a.mimeType }))
                  : undefined,
              style: 'Photorealistic',
              aspectRatio: '1:1',
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            title?: string;
            imageDataUrl?: string;
            usedHardMask?: boolean;
            editSessionId?: string;
            needsClientHfRender?: boolean;
            allowTextToImageFallback?: boolean;
            enhancedPrompt?: string;
            editInstruction?: string;
            retryPrompt?: string;
            verifyRequirement?: string;
            hfWidth?: number;
            hfHeight?: number;
            clientFallbackUrl?: string;
            mimeType?: string;
            engineUsed?: string;
            notice?: string;
            localToolHint?: string;
            error?: string;
          };
          let resolvedDataUrl = data.imageDataUrl;
          let resolvedMimeType = data.mimeType || 'image/png';
          let usedEngine = data.engineUsed || (isEdit ? 'gemini-nano-banana-3' : 'free-ai-flux');
          let resolvedNotice = data.notice;

          if (isEdit && data.editSessionId) {
            editSessionByConvRef.current[activeConversation.id] = data.editSessionId;
          }

          if (resolvedDataUrl && isEdit && primaryDataUrl) {
            const validation = await finalizeAndValidateEditedImage({
              sourceImageDataUrl: primaryDataUrl,
              editedImageDataUrl: resolvedDataUrl,
              maskDataUrl: maskPlan?.maskDataUrl,
              editScope: maskPlan?.editScope || 'localized',
              hasHuman: maskPlan?.hasHuman ?? true,
              requirement: maskPlan?.verificationChecklist || prevUserMsg.content,
              authHeaders,
              skipMaskComposite: Boolean(data.usedHardMask) && maskPlan?.editScope === 'global',
            });
            if (!validation.accepted) {
              throw new Error(
                `Source Image Lock rejected the regenerated image. ${
                  !validation.samePersonIdentity
                    ? 'The output altered or replaced the original person.'
                    : validation.reason || 'Validation failed.'
                }`
              );
            }
            resolvedDataUrl = validation.finalDataUrl;
            resolvedMimeType = 'image/png';
            const pct = validation.pixelMetrics?.protectedPreservedPct;
            resolvedNotice =
              maskPlan?.maskDataUrl && pct !== undefined
                ? `Source Image Locked (${pct}% protected pixels preserved · identity verified).`
                : 'Source Image Locked (identity verified against original photo).';
          } else if (!resolvedDataUrl && !isEdit && data.needsClientHfRender && data.enhancedPrompt) {
            const clientRes = await runFreeClientImageEngine({
              isEdit: false,
              allowTextToImageFallback: data.allowTextToImageFallback !== false,
              enhancedPrompt: data.enhancedPrompt,
              retryPrompt: data.retryPrompt,
              verifyRequirement: data.verifyRequirement,
              clientFallbackUrl: data.clientFallbackUrl,
              width: data.hfWidth || 768,
              height: data.hfHeight || 768,
              authHeaders,
              onStatus: (status) => updateMsg({ content: status }),
            });
            resolvedDataUrl = clientRes.imageDataUrl;
            resolvedMimeType = clientRes.mimeType;
            usedEngine = clientRes.engineUsed;
            resolvedNotice = clientRes.notice;
          } else if (!resolvedDataUrl && !isEdit && data.clientFallbackUrl) {
            resolvedDataUrl = await resolveImageUrlToDataUrl(data.clientFallbackUrl);
          }
          if (!res.ok || !resolvedDataUrl) {
            if (isEdit && (res.status === 429 || res.status === 503)) {
              updateMsg({
                model: 'local-free-editor',
                content: `Yeh generative AI edit Free Tier Gemini image quota **limit: 0** ki wajah se available nahi hai — aapki original photo safe hai. Direct free edits (recolor, text remove heal, blur, brighten, remove BG, upscale 2x, crop, text overlay) turant chalte hain, ya **Open in Local Free Editor (₹0)** button dabayein.`,
                toolUsed: 'edit-image',
                durationMs: Date.now() - startedAt,
              });
              return;
            }
            const hint = data.localToolHint ? `\n\n${data.localToolHint}` : '';
            throw new Error(
              (data.error ||
                (isEdit
                  ? 'Source Image Lock: No compatible Gemini editing model is available on this account tier. Your original photograph is preserved untouched.'
                  : 'Image regeneration failed.')) + hint
            );
          }
          const mediaItem: GeneratedMediaItem = {
            id: createId(),
            kind: 'image',
            title: data.title || prevUserMsg.content.slice(0, 60),
            mimeType: resolvedMimeType,
            dataUrl: resolvedDataUrl,
            model: usedEngine,
          };
          setActiveEditImage({
            dataUrl: mediaItem.dataUrl,
            mimeType: mediaItem.mimeType,
            title: mediaItem.title,
          });
          updateMsg({
            model: usedEngine,
            content:
              (isEdit
                ? `Regenerated edited image for: **${prevUserMsg.content}**`
                : `Regenerated image for: **${prevUserMsg.content}**`) +
              (resolvedNotice ? `\n\n_${resolvedNotice}_` : ''),
            media: [mediaItem],
            toolUsed: prevAssistant.toolUsed,
            durationMs: Date.now() - startedAt,
          });
        } catch (err) {
          updateMsg({
            error: err instanceof Error ? err.message : 'Image regeneration failed.',
            durationMs: Date.now() - startedAt,
          });
        } finally {
          setIsStreaming(false);
        }
        return;
      }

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
        onSelectSection={(sec) => {
          if (PROTECTED_SECTIONS.has(sec) && !requireAuth(sec === 'images' ? 'Images & Video Studio' : sec === 'maps' ? 'Maps & Places' : 'Global Job Agent', () => setActiveSection(sec))) {
            return;
          }
          setActiveSection(sec);
        }}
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
        onOpenSongStudio={() => {
          if (!requireAuth('AI Song Studio', () => setSongStudioOpen(true))) return;
          setSongStudioOpen(true);
        }}
        firebaseLabel={firebaseUserEmail}
        onOpenAuth={() => setAuthOpen(true)}
        voiceAvatarOpen={voiceAvatarOpen}
        onToggleVoiceAvatar={() => {
          if (!voiceAvatarOpen && !requireAuth('Advanced 3D Live Voice', () => setVoiceAvatarOpen(true))) return;
          setVoiceAvatarOpen((v) => !v);
        }}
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

        <GuestReminderBanner
          visible={!isAuthenticated && guestModeAccepted && !inlineBannerDismissed}
          messageCount={guestTextCount}
          variant="inline"
          onSignIn={() => setAuthOpen(true)}
          onDismiss={() => setInlineBannerDismissed(true)}
        />

        <main className="flex min-h-0 flex-1 flex-col">
          {activeSection === 'images' ? (
            <Suspense fallback={null}>
              <ImagesView
                visuals={libraryVisuals}
                initialMode={studioHandoff ? 'edit' : 'generate'}
                initialSourceImage={studioHandoff}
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
                  isAuthenticated={isAuthenticated}
                  onOpenDocCreator={(title, content) => {
                    if (!requireAuth('Downloadable Document Creator', () => setDocCreatorState({ open: true, title, content }))) return;
                    setDocCreatorState({ open: true, title, content });
                  }}
                  onPreviewProject={(title, files) => {
                    const normalized = files.length > 0 ? files : extractCodeProjectFiles('');
                    setPreviewProjectState({ open: true, title, files: normalized });
                  }}
                  onSaveMediaImage={(item) => {
                    setLibraryVisuals((prev) => {
                      const already = prev.some((v) => v.imageDataUrl === item.dataUrl);
                      if (already) return prev;
                      return [
                        {
                          id: `vis-${item.id}`,
                          title: item.title,
                          prompt: item.title,
                          style: 'Photorealistic',
                          aspectRatio: '1:1',
                          imageDataUrl: item.dataUrl,
                          engineUsed: item.model,
                          createdAt: Date.now(),
                        },
                        ...prev,
                      ];
                    });
                  }}
                  onOpenInImageStudio={(dataUrl, promptText) => {
                    setStudioHandoff({ dataUrl, prompt: promptText, nonce: Date.now() });
                    setActiveSection('images');
                  }}
                  onContinueEditingImage={(item) => {
                    setActiveEditImage({
                      dataUrl: item.dataUrl,
                      mimeType: item.mimeType || 'image/jpeg',
                      title: item.title || 'Active image',
                    });
                  }}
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
                isAuthenticated={isAuthenticated}
                onRequireLogin={requireAuth}
                externalFileInputRef={composerFileInputRef}
                activeToolLabel={
                  activeTool ? TOOL_MENU_OPTIONS.find((o) => o.id === activeTool)?.label || activeTool : null
                }
                onClearActiveTool={() => setActiveTool(null)}
                activeEditImage={activeEditImage}
                onClearActiveEditImage={() => setActiveEditImage(null)}
                toolsMenuSlot={
                  <ToolsMenu
                    isAuthenticated={isAuthenticated}
                    activeTool={activeTool}
                    onSelectTool={handleSelectTool}
                    disabled={isStreaming}
                  />
                }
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
            firebaseUserName={firebaseUserName}
            firebaseUserPhoto={firebaseUserPhoto}
            onAccountDeleted={() => {
              setFirebaseUid(null);
              setFirebaseUserEmail(null);
              setFirebaseUserName(null);
              setFirebaseUserPhoto(null);
              setLastCloudSyncAt(null);
              setActiveTool(null);
            }}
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
      <WelcomeGateModal
        isOpen={authReady && !isAuthenticated && !guestModeAccepted && !legalTab}
        onContinueAsGuest={handleContinueAsGuest}
        onAuthSuccess={handleContinueAsGuest}
        onOpenLegal={(tab) => setLegalTab(tab)}
      />
      <LoginRequiredModal
        isOpen={loginPrompt.open}
        featureLabel={loginPrompt.featureLabel}
        onCancel={() => {
          pendingActionRef.current = null;
          setLoginPrompt({ open: false });
        }}
        onSuccess={() => {
          setLoginPrompt({ open: false });
          if (pendingActionRef.current) {
            const fn = pendingActionRef.current;
            pendingActionRef.current = null;
            window.setTimeout(() => fn(), 120);
          }
        }}
      />
      <GuestReminderBanner
        visible={!isAuthenticated && guestModeAccepted && guestToastOpen}
        variant="toast"
        onSignIn={() => {
          setGuestToastOpen(false);
          setAuthOpen(true);
        }}
        onDismiss={() => setGuestToastOpen(false)}
      />
      <DocumentCreatorModal
        isOpen={docCreatorState.open}
        initialTitle={docCreatorState.title}
        initialContent={docCreatorState.content}
        onClose={() => setDocCreatorState((prev) => ({ ...prev, open: false }))}
      />
      <ArtifactPreviewModal
        isOpen={previewProjectState.open}
        title={previewProjectState.title}
        files={previewProjectState.files}
        onClose={() => setPreviewProjectState((prev) => ({ ...prev, open: false }))}
      />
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
