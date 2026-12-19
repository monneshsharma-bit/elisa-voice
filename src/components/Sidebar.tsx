import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Briefcase,
  CalendarCheck,
  Check,
  Compass,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Library,
  LogIn,
  MapPin,
  Moon,
  Music,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plug,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  ActiveSection,
  Conversation,
  SidebarPrefs,
  ThemePreference,
  UserProfile,
} from '../types/chat';
import type { LegalDocTab } from './LegalModal';
import { ElisaLogo } from './ElisaLogo';

interface SidebarProps {
  isOpen: boolean;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
  activeSection: ActiveSection;
  onSelectSection: (section: ActiveSection) => void;
  sidebarPrefs: SidebarPrefs;
  onOpenCustomizeSidebar: () => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onRenameConversation: (id: string, title: string) => void;
  onDeleteConversation: (id: string) => void;
  onTogglePin: (id: string) => void;
  onToggleArchive: (id: string) => void;
  userProfile: UserProfile;
  theme: ThemePreference;
  resolvedDark: boolean;
  onQuickToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenRoadmap: () => void;
  onOpenApps: () => void;
  onOpenSongStudio: () => void;
  firebaseLabel?: string | null;
  onOpenAuth?: () => void;
  voiceAvatarOpen: boolean;
  onToggleVoiceAvatar: () => void;
  onOpenLegal: (tab: LegalDocTab) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  isMobileOpen,
  onCloseMobile,
  onToggleCollapse,
  activeSection,
  onSelectSection,
  sidebarPrefs,
  onOpenCustomizeSidebar,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onRenameConversation,
  onDeleteConversation,
  onTogglePin,
  onToggleArchive,
  userProfile,
  resolvedDark,
  onQuickToggleTheme,
  onOpenSettings,
  onOpenRoadmap,
  onOpenApps,
  onOpenSongStudio,
  firebaseLabel,
  onOpenAuth,
  voiceAvatarOpen,
  onToggleVoiceAvatar,
  onOpenLegal,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'active' | 'archived'>('active');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations
      .filter((c) => (viewMode === 'archived' ? c.archived : !c.archived))
      .filter((c) => {
        if (!q) return true;
        if (c.title.toLowerCase().includes(q)) return true;
        return c.messages.some((m) => m.content.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
  }, [conversations, viewMode, searchQuery]);

  const archivedCount = useMemo(
    () => conversations.filter((c) => c.archived).length,
    [conversations]
  );

  const startRename = (conv: Conversation, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(conv.id);
    setEditTitle(conv.title);
  };

  const commitRename = (id: string) => {
    const trimmed = editTitle.trim();
    if (trimmed) {
      onRenameConversation(id, trimmed);
    }
    setEditingId(null);
  };

  const navigateSection = (section: ActiveSection) => {
    onSelectSection(section);
    setMoreMenuOpen(false);
    onCloseMobile();
  };

  const navItemClass = (isActive: boolean) =>
    `flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
      isActive
        ? 'bg-sky-500/12 text-sky-900 dark:bg-sky-400/15 dark:text-sky-100'
        : 'text-slate-800 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800/80'
    }`;

  const sidebarContent = (
    <div
      className="relative flex h-full w-[272px] flex-col text-slate-900 border-r dark:text-slate-100 transition-colors"
      style={{
        backgroundColor: 'var(--elisa-sidebar-bg)',
        borderColor: 'var(--elisa-border-tint)',
      }}
    >
      {/* Header matching clean layout: Brand + Search toggle + Collapse */}
      <div className="flex items-center justify-between gap-2 px-3.5 pt-3.5 pb-2.5">
        <button
          type="button"
          onClick={() => {
            onSelectSection('chat');
            onNewChat();
            onCloseMobile();
          }}
          className="flex items-center gap-2 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 min-w-0"
        >
          <ElisaLogo size={26} />
          <span className="font-display text-[15px] font-bold tracking-tight text-slate-900 dark:text-slate-50 truncate">
            ELISA-VOICE
          </span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Search conversations"
            title="Search conversations"
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
              searchOpen || searchQuery
                ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
                : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            }`}
          >
            <Search className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={isMobileOpen ? onCloseMobile : onToggleCollapse}
            aria-label="Collapse sidebar"
            title="Collapse sidebar (Ctrl+B)"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            {isMobileOpen ? <X className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Expandable Search Input */}
      {(searchOpen || searchQuery.length > 0) && (
        <div className="px-3 pb-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats..."
              autoFocus
              aria-label="Search conversations"
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Primary Sidebar Navigation Items (New chat, Images, Library, Plugins, More) */}
      <nav className="px-2.5 pb-2 space-y-0.5" aria-label="Primary workspace navigation">
        <button
          type="button"
          onClick={() => {
            onSelectSection('chat');
            onNewChat();
            onCloseMobile();
          }}
          className={navItemClass(activeSection === 'chat' && !activeConversationId)}
        >
          <SquarePen className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" />
          <span className="flex-1 truncate">New chat</span>
          <kbd className="hidden sm:inline-block text-[10px] font-mono text-slate-400 dark:text-slate-500">
            ⌘K
          </kbd>
        </button>

        {sidebarPrefs.showImages && (
          <button
            type="button"
            onClick={() => navigateSection('images')}
            className={navItemClass(activeSection === 'images')}
          >
            <ImageIcon className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" />
            <span className="truncate">Images & Video</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onOpenSongStudio();
            onCloseMobile();
          }}
          className={navItemClass(false)}
        >
          <Music className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
          <span className="truncate">AI Song Studio</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onToggleVoiceAvatar();
            onCloseMobile();
          }}
          className={navItemClass(voiceAvatarOpen)}
        >
          <Sparkles className="h-4 w-4 shrink-0 text-amber-500 dark:text-yellow-400" />
          <span className="truncate">3D Live Voice</span>
        </button>

        <button
          type="button"
          onClick={() => navigateSection('jobs')}
          className={navItemClass(activeSection === 'jobs')}
        >
          <Briefcase className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="truncate">Global Job Agent</span>
        </button>

        {sidebarPrefs.showLibrary && (
          <button
            type="button"
            onClick={() => navigateSection('library')}
            className={navItemClass(activeSection === 'library')}
          >
            <Library className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" />
            <span className="truncate">Library</span>
          </button>
        )}

        {sidebarPrefs.showPlugins && (
          <button
            type="button"
            onClick={() => navigateSection('plugins')}
            className={navItemClass(activeSection === 'plugins')}
          >
            <Plug className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" />
            <span className="truncate">Plugins</span>
          </button>
        )}

        {sidebarPrefs.showMore && (
          <div className="relative" ref={moreRef}>
            <button
              type="button"
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              aria-expanded={moreMenuOpen}
              className={navItemClass(
                moreMenuOpen || activeSection === 'scheduled' || activeSection === 'maps'
              )}
            >
              <LayoutGrid className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" />
              <span className="truncate">More</span>
            </button>

            {moreMenuOpen && (
              <div
                className="absolute left-full top-0 z-50 ml-2 w-56 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900 max-md:left-2 max-md:top-full max-md:ml-0 max-md:mt-1"
                role="menu"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => navigateSection('scheduled')}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <CalendarCheck className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                  <span>Scheduled</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => navigateSection('maps')}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <MapPin className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                  <span>Maps</span>
                </button>

                <div className="my-1.5 border-t border-slate-200/80 dark:border-slate-800" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onOpenCustomizeSidebar();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <SlidersHorizontal className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                  <span>Customize sidebar</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onOpenApps();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Compass className="h-4 w-4 text-amber-500 dark:text-yellow-400" />
                  <span>Apps & Installers</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onOpenRoadmap();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Layers className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <span>Platform Architecture</span>
                </button>
              </div>
            )}
          </div>
        )}
      </nav>

      {/* Recents Header + Archived Toggle */}
      <div className="flex items-center justify-between px-4 pt-2 pb-1.5">
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          {viewMode === 'archived' ? 'Archived' : 'Recents'}
        </span>
        {archivedCount > 0 && (
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'active' ? 'archived' : 'active'))}
            className="text-[11px] font-medium text-sky-600 hover:underline dark:text-sky-400 tabular-nums"
          >
            {viewMode === 'archived' ? 'Show Recents' : `Archived (${archivedCount})`}
          </button>
        )}
      </div>

      {/* Scrollable Recents Conversation List */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-3">
        {filteredConversations.length === 0 ? (
          <div className="px-3 py-6 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {searchQuery
                ? 'No matching chats.'
                : viewMode === 'archived'
                  ? 'No archived chats.'
                  : 'Your recent conversations appear here.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-0.5">
            {filteredConversations.map((conv) => {
              const isActive = activeSection === 'chat' && conv.id === activeConversationId;
              const isEditing = editingId === conv.id;

              return (
                <li key={conv.id}>
                  <div
                    onClick={() => {
                      if (!isEditing) {
                        onSelectSection('chat');
                        onSelectConversation(conv.id);
                        onCloseMobile();
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !isEditing) {
                        e.preventDefault();
                        onSelectSection('chat');
                        onSelectConversation(conv.id);
                        onCloseMobile();
                      }
                    }}
                    className={`group relative flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                      isActive
                        ? 'bg-sky-500/12 text-sky-900 font-medium dark:bg-sky-400/15 dark:text-sky-200'
                        : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    {isEditing ? (
                      <div
                        className="flex flex-1 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(conv.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          autoFocus
                          className="w-full rounded border border-sky-500 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none dark:bg-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(conv.id)}
                          aria-label="Save title"
                          className="rounded p-1 text-sky-600 hover:bg-sky-100 dark:text-sky-400 dark:hover:bg-slate-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          {conv.pinned && (
                            <Pin className="h-3 w-3 shrink-0 text-amber-500 dark:text-yellow-400" />
                          )}
                          <span className="truncate">{conv.title}</span>
                        </div>

                        <div
                          className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                            isActive
                              ? 'opacity-100'
                              : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                          }`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onTogglePin(conv.id)}
                            title={conv.pinned ? 'Unpin chat' : 'Pin chat'}
                            aria-label={conv.pinned ? 'Unpin chat' : 'Pin chat'}
                            className="rounded p-1 text-slate-500 hover:bg-slate-300/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                          >
                            {conv.pinned ? (
                              <PinOff className="h-3 w-3" />
                            ) : (
                              <Pin className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => startRename(conv, e)}
                            title="Rename chat"
                            aria-label="Rename chat"
                            className="rounded p-1 text-slate-500 hover:bg-slate-300/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleArchive(conv.id)}
                            title={conv.archived ? 'Unarchive chat' : 'Archive chat'}
                            aria-label={conv.archived ? 'Unarchive chat' : 'Archive chat'}
                            className="rounded p-1 text-slate-500 hover:bg-slate-300/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                          >
                            {conv.archived ? (
                              <ArchiveRestore className="h-3 w-3" />
                            ) : (
                              <Archive className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteConversation(conv.id)}
                            title="Delete chat"
                            aria-label="Delete chat"
                            className="rounded p-1 text-slate-500 hover:bg-red-100 hover:text-red-700 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Bottom Profile, Login & Settings Bar */}
      <div className="border-t border-slate-200/90 p-2.5 space-y-2 dark:border-slate-800/90">
        {onOpenAuth && (
          <button
            type="button"
            onClick={() => {
              onOpenAuth();
              onCloseMobile();
            }}
            className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
              firebaseLabel
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/80 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-sky-200 bg-sky-50/70 text-sky-800 hover:bg-sky-100/80 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-300'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <LogIn className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {firebaseLabel ? firebaseLabel : 'Gmail Login'}
              </span>
            </span>
            <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide opacity-80">
              {firebaseLabel ? 'Account' : 'Sign In'}
            </span>
          </button>
        )}

        <div className="flex items-center justify-between gap-2 rounded-xl bg-white/80 px-2.5 py-2 border border-slate-200/80 dark:bg-slate-900/80 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              onCloseMobile();
            }}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-100 font-display text-xs font-bold text-sky-800 dark:bg-sky-500/20 dark:text-sky-300">
              {userProfile.name
                .split(' ')
                .map((n) => n[0])
                .join('')
                .slice(0, 2)
                .toUpperCase() || 'EL'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                {userProfile.name}
              </div>
              <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {firebaseLabel || userProfile.role}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onQuickToggleTheme}
              title={resolvedDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label={resolvedDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-yellow-300 transition-colors"
            >
              {resolvedDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenSettings();
                onCloseMobile();
              }}
              title="Settings & Shortcuts"
              aria-label="Settings & Shortcuts"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-center gap-2 pt-0.5 text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={() => {
              onOpenLegal('privacy');
              onCloseMobile();
            }}
            className="hover:text-sky-600 hover:underline dark:hover:text-sky-300"
          >
            Privacy
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => {
              onOpenLegal('terms');
              onCloseMobile();
            }}
            className="hover:text-sky-600 hover:underline dark:hover:text-sky-300"
          >
            Terms
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => {
              onOpenLegal('disclaimer');
              onCloseMobile();
            }}
            className="hover:text-sky-600 hover:underline dark:hover:text-sky-300"
          >
            AI Disclaimer
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden md:block shrink-0 transition-[width,opacity] duration-200 ease-out ${
          isOpen
            ? 'w-[272px] opacity-100 overflow-visible z-30'
            : 'w-0 opacity-0 overflow-hidden pointer-events-none'
        }`}
        aria-hidden={!isOpen}
      >
        {sidebarContent}
      </aside>

      {isMobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs transition-opacity"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
