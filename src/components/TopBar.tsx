import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Languages,
  LogIn,
  Menu,
  Mic,
  Moon,
  PanelLeftOpen,
  Pin,
  PinOff,
  Sun,
  User,
} from 'lucide-react';
import { Conversation, ProviderOption, WorkspaceLanguage } from '../types/chat';
import { ElisaLogo } from './ElisaLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
  onOpenMobileMenu: () => void;
  providers: ProviderOption[];
  selectedModel: string;
  onSelectModel: (modelId: string) => void;
  activeConversation: Conversation | null;
  onTogglePin: (id: string) => void;
  onExportMarkdown: (conv: Conversation) => void;
  onNewChat: () => void;
  resolvedDark: boolean;
  onToggleTheme: () => void;
  firebaseLabel?: string | null;
  onOpenAuth?: () => void;
  workspaceLanguage: WorkspaceLanguage;
  onChangeLanguage: (lang: WorkspaceLanguage) => void;
  voiceAvatarOpen: boolean;
  onToggleVoiceAvatar: () => void;
}

const LANGUAGE_OPTIONS: Array<{ id: WorkspaceLanguage; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिंदी' },
  { id: 'hinglish', label: 'Hinglish' },
];

export const TopBar: React.FC<TopBarProps> = ({
  sidebarOpen,
  onOpenSidebar,
  onOpenMobileMenu,
  providers,
  selectedModel,
  onSelectModel,
  activeConversation,
  onTogglePin,
  onExportMarkdown,
  onNewChat,
  resolvedDark,
  onToggleTheme,
  firebaseLabel,
  onOpenAuth,
  workspaceLanguage,
  onChangeLanguage,
  voiceAvatarOpen,
  onToggleVoiceAvatar,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const langMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const currentModelInfo = providers
    .flatMap((p) => p.models.map((m) => ({ ...m, providerName: p.name })))
    .find((m) => m.id === selectedModel);

  return (
    <header className="relative z-30 flex h-14 w-full shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-2.5 sm:px-4 backdrop-blur-xs dark:border-slate-800/80 dark:bg-[#0B1120]/95">
      {/* Left: Sidebar Toggle + Brand + Model Selector */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open menu"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 md:hidden dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <Menu className="h-5 w-5" />
        </button>

        {!sidebarOpen && (
          <button
            type="button"
            onClick={onOpenSidebar}
            aria-label="Expand sidebar"
            title="Expand sidebar (Ctrl+B)"
            className="hidden md:flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <PanelLeftOpen className="h-4.5 w-4.5" />
          </button>
        )}

        <button
          type="button"
          onClick={onNewChat}
          className={`flex shrink-0 items-center gap-1.5 rounded-lg px-1 py-1 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors ${
            sidebarOpen ? 'md:hidden' : ''
          }`}
          title="ELISA-VOICE — New chat"
        >
          <ElisaLogo size={24} />
          <span className="hidden lg:inline font-display text-sm font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap">
            ELISA-VOICE
          </span>
        </button>

        <div className="relative min-w-0 max-w-[140px] sm:max-w-[205px]" ref={menuRef}>
          <button
            type="button"
            onClick={() => setDropdownOpen((o) => !o)}
            className="flex w-full min-w-0 items-center justify-between gap-1 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-900 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <span className="font-display font-semibold truncate">
              {currentModelInfo?.label ?? 'Gemini 3.5 Flash Lite'}
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          </button>

          {dropdownOpen && (
            <div className="absolute left-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-24px)] rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-800 dark:bg-slate-900">
              {providers.map((provider) => (
                <div key={provider.id} className="mb-2 last:mb-0">
                  <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span>{provider.name}</span>
                    <span>{provider.configured ? 'Connected' : 'Not configured'}</span>
                  </div>
                  <div className="space-y-0.5">
                    {provider.models.map((model) => {
                      const isSelected = model.id === selectedModel;
                      return (
                        <button
                          key={model.id}
                          type="button"
                          disabled={!model.available}
                          onClick={() => {
                            if (model.available) {
                              onSelectModel(model.id);
                              setDropdownOpen(false);
                            }
                          }}
                          className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                            model.available
                              ? isSelected
                                ? 'bg-sky-50 text-sky-900 dark:bg-sky-500/15 dark:text-sky-200'
                                : 'hover:bg-slate-100 text-slate-800 dark:hover:bg-slate-800 dark:text-slate-200'
                              : 'opacity-50 cursor-not-allowed text-slate-500 dark:text-slate-500'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">{model.label}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {model.description}
                            </div>
                          </div>
                          {isSelected && model.available && (
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Single-line Language Icon, 3D Voice, Install App, Actions, Account Email & Theme */}
      <div className="flex shrink-0 flex-nowrap items-center gap-1 sm:gap-1.5">
        <div className="relative" ref={langMenuRef}>
          <button
            type="button"
            onClick={() => setLangOpen((o) => !o)}
            aria-label="Select conversation language"
            title={`Language: ${LANGUAGE_OPTIONS.find((l) => l.id === workspaceLanguage)?.label ?? 'Auto'}`}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50/90 text-slate-700 hover:bg-slate-100 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors"
          >
            <Languages className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          </button>

          {langOpen && (
            <div className="absolute right-0 top-full z-40 mt-2 w-36 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-800 dark:bg-slate-900">
              {LANGUAGE_OPTIONS.map((opt) => {
                const active = opt.id === workspaceLanguage;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onChangeLanguage(opt.id);
                      setLangOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {active && <Check className="h-3.5 w-3.5" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleVoiceAvatar}
          aria-pressed={voiceAvatarOpen}
          title="Open ELISA 3D Live Voice & Song Companion"
          className={`flex h-9 items-center gap-1.5 rounded-lg border px-2 sm:px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            voiceAvatarOpen
              ? 'border-sky-500 bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          <Mic className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden xl:inline">3D Voice</span>
        </button>

        <PWAInstallButton />

        {activeConversation && (
          <>
            <button
              type="button"
              onClick={() => onTogglePin(activeConversation.id)}
              title={activeConversation.pinned ? 'Unpin conversation' : 'Pin conversation'}
              aria-label={activeConversation.pinned ? 'Unpin conversation' : 'Pin conversation'}
              className="hidden sm:flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
            >
              {activeConversation.pinned ? (
                <PinOff className="h-4 w-4 text-amber-500 dark:text-yellow-400" />
              ) : (
                <Pin className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onExportMarkdown(activeConversation)}
              title="Export conversation as Markdown"
              aria-label="Export conversation"
              className="hidden lg:flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
            </button>
          </>
        )}

        {onOpenAuth && (
          <button
            type="button"
            onClick={onOpenAuth}
            title={firebaseLabel ? `Signed in: ${firebaseLabel}` : 'Login with Gmail'}
            aria-label={firebaseLabel ? `Account: ${firebaseLabel}` : 'User Login'}
            className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              firebaseLabel
                ? 'border border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            {firebaseLabel ? (
              <>
                <User className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-[110px] sm:max-w-[165px] truncate">{firebaseLabel}</span>
              </>
            ) : (
              <>
                <LogIn className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Login</span>
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          title={resolvedDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={resolvedDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-yellow-300 transition-colors"
        >
          {resolvedDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>
    </header>
  );
};
