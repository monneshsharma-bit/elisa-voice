/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  Attachment,
  ChatMessage,
  Conversation,
  ProviderOption,
  ThemePreference,
  TokenUsage,
  UserProfile,
  WebSource,
} from './types/chat';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { WelcomeScreen } from './components/WelcomeScreen';
import { ChatMessageList } from './components/ChatMessageList';
import { Composer } from './components/Composer';
import { AppsModal, RoadmapModal, SettingsModal } from './components/Modals';
import { ShareModal } from './components/ShareModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/PWAInstallButton';

const CONVERSATIONS_KEY = 'elisa-conversations-v1';
const PROFILE_KEY = 'elisa-profile-v1';
const THEME_KEY = 'elisa-theme';
const WORKSPACE_ID_KEY = 'elisa-workspace-id';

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
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        description: 'Balanced reasoning, fast streaming, multimodal & live web search',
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

function loadProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    return { ...DEFAULT_PROFILE, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PROFILE;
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
  const [userProfile, setUserProfile] = useState<UserProfile>(loadProfile);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const hydratedFromServerRef = useRef(false);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [providers, setProviders] = useState<ProviderOption[]>(FALLBACK_PROVIDERS);
  const [selectedModel, setSelectedModel] = useState('gemini-4-hydrogen');

  const [composerValue, setComposerValue] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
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
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme, resolvedDark]);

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

  // Load server-saved workspace on mount if local cache is empty
  useEffect(() => {
    fetch(`/api/workspace/${encodeURIComponent(workspaceId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            conversations?: Conversation[];
            userProfile?: UserProfile | null;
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
            setUserProfile((prev) => ({ ...prev, ...data.userProfile }));
          }
        }
      )
      .catch(() => {
        hydratedFromServerRef.current = true;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  const saveWorkspaceToServer = useCallback(
    async (convsToSave: Conversation[], profileToSave: UserProfile) => {
      setSaveStatus('saving');
      try {
        const res = await fetch(`/api/workspace/${encodeURIComponent(workspaceId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            conversations: convsToSave,
            userProfile: profileToSave,
          }),
        });
        if (!res.ok) throw new Error('Save failed');
        setSaveStatus('saved');
      } catch {
        setSaveStatus('error');
      }
    },
    [workspaceId]
  );

  // Debounced auto-save to server when not streaming
  useEffect(() => {
    if (!hydratedFromServerRef.current || isStreaming) return;
    const timer = setTimeout(() => {
      void saveWorkspaceToServer(conversations, userProfile);
    }, 1200);
    return () => clearTimeout(timer);
  }, [conversations, userProfile, isStreaming, saveWorkspaceToServer]);

  // Fetch live server provider availability and public shareable URL
  useEffect(() => {
    fetch('/api/providers')
      .then((res) => res.json())
      .then((data: { providers?: ProviderOption[] }) => {
        if (Array.isArray(data.providers) && data.providers.length > 0) {
          setProviders(data.providers);
        }
      })
      .catch(() => {
        // Keep fallback state if server check fails
      });

    fetch('/api/connectivity')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { publicUrl?: string } | null) => {
        if (data?.publicUrl) {
          setPublicUrl(data.publicUrl);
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
      fetch(`/api/shares/${encodeURIComponent(shareId)}`)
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
        if (settingsOpen) {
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
  }, [handleNewChat, handleStop, isStreaming, settingsOpen, roadmapOpen, appsOpen, shareOpen]);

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

      try {
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: modelToUse,
            systemInstruction: userProfile.customInstruction || undefined,
            messages: historyForApi.map((m) => ({
              role: m.role,
              content: m.content,
              attachments: m.attachments?.map((a) => ({
                name: a.name,
                mimeType: a.mimeType,
                content: a.content,
                isImage: a.isImage,
              })),
            })),
          }),
        });

        if (!response.ok) {
          let errorText = `Request failed (${response.status})`;
          try {
            const errJson = (await response.json()) as { error?: string };
            if (errJson.error) errorText = errJson.error;
          } catch {
            // Use default status message
          }
          updateAssistantMessage({ error: errorText });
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
                sources?: WebSource[];
              };

              if (payload.error) {
                updateAssistantMessage({
                  error: payload.error,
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

              if (Array.isArray(payload.sources) && payload.sources.length > 0) {
                finalSources = payload.sources;
              }
            } catch {
              // Ignore malformed partial SSE frames
            }
          }
        }

        updateAssistantMessage({
          content: accumulated,
          usage: finalUsage,
          sources: finalSources,
          durationMs: Date.now() - startedAt,
        });
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          updateAssistantMessage({
            content: accumulated || '_Generation stopped._',
            durationMs: Date.now() - startedAt,
          });
        } else {
          updateAssistantMessage({
            error:
              err instanceof Error
                ? err.message
                : 'Network error while communicating with ELISA backend.',
            durationMs: Date.now() - startedAt,
          });
        }
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
      }
    },
    [userProfile.customInstruction]
  );

  const sendMessage = useCallback(
    async (overridePrompt?: string) => {
      const text = (overridePrompt ?? composerValue).trim();
      const currentAttachments = overridePrompt ? [] : attachments;
      if (!text && currentAttachments.length === 0) return;
      if (isStreaming) return;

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
        content: '',
        createdAt: now + 1,
        model: selectedModel,
        webSearchUsed: true,
        feedback: null,
      };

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

      if (!overridePrompt) {
        setComposerValue('');
        setAttachments([]);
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
      streamAssistantReply,
    ]
  );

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
    <div className="flex h-dvh w-full overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      <Sidebar
        isOpen={sidebarOpen}
        isMobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onToggleCollapse={() => setSidebarOpen(false)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(id) => {
          if (isStreaming) handleStop();
          setActiveConversationId(id);
        }}
        onNewChat={handleNewChat}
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
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenRoadmap={() => setRoadmapOpen(true)}
        onOpenApps={() => setAppsOpen(true)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          sidebarOpen={sidebarOpen}
          onOpenSidebar={() => setSidebarOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          providers={providers}
          selectedModel={selectedModel}
          onSelectModel={setSelectedModel}
          activeConversation={activeConversation}
          onTogglePin={(id) =>
            setConversations((prev) =>
              prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c))
            )
          }
          onExportMarkdown={handleExportMarkdown}
          onSaveWorkspace={() => void saveWorkspaceToServer(conversations, userProfile)}
          saveStatus={saveStatus}
          onOpenShare={() => setShareOpen(true)}
          onNewChat={handleNewChat}
          resolvedDark={resolvedDark}
          onToggleTheme={() => setTheme(resolvedDark ? 'light' : 'dark')}
        />

        <main className="flex min-h-0 flex-1 flex-col">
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
                onFeedback={() => {}}
              />
            </>
          ) : activeConversation && activeConversation.messages.length > 0 ? (
            <ChatMessageList
              messages={activeConversation.messages}
              isStreaming={isStreaming}
              onRegenerate={handleRegenerate}
              onContinue={handleContinue}
              onEditPrompt={handleEditPrompt}
              onFeedback={handleFeedback}
            />
          ) : (
            <div className="flex flex-1 overflow-y-auto">
              <WelcomeScreen onSelectPrompt={(prompt) => void sendMessage(prompt)} />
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
          />
        </main>
      </div>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onSetTheme={setTheme}
        userProfile={userProfile}
        onUpdateProfile={setUserProfile}
        onExportAll={handleExportAll}
        onClearAll={() => {
          setConversations([]);
          setActiveConversationId(null);
        }}
        conversationCount={conversations.length}
      />

      <RoadmapModal isOpen={roadmapOpen} onClose={() => setRoadmapOpen(false)} />
      <AppsModal isOpen={appsOpen} onClose={() => setAppsOpen(false)} publicUrl={publicUrl} />
      <ShareModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        publicUrl={publicUrl}
        activeConversation={activeConversation}
      />
      <OfflineIndicator />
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
