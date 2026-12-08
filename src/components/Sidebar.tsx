import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Check,
  Compass,
  Moon,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { Conversation, ThemePreference, UserProfile } from '../types/chat';
import { ElisaLogo } from './ElisaLogo';

interface SidebarProps {
  isOpen: boolean;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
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
}

type DateGroup = 'Pinned' | 'Today' | 'Yesterday' | 'Previous 7 Days' | 'Older';

function getDateGroup(conv: Conversation): DateGroup {
  if (conv.pinned) return 'Pinned';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const sevenDaysAgo = startOfToday - 7 * 86_400_000;

  if (conv.updatedAt >= startOfToday) return 'Today';
  if (conv.updatedAt >= startOfYesterday) return 'Yesterday';
  if (conv.updatedAt >= sevenDaysAgo) return 'Previous 7 Days';
  return 'Older';
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  isMobileOpen,
  onCloseMobile,
  onToggleCollapse,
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
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'active' | 'archived'>('active');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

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

  const grouped = useMemo(() => {
    const order: DateGroup[] = ['Pinned', 'Today', 'Yesterday', 'Previous 7 Days', 'Older'];
    const map = new Map<DateGroup, Conversation[]>();
    for (const g of order) map.set(g, []);
    for (const conv of filteredConversations) {
      const grp = viewMode === 'archived' ? 'Older' : getDateGroup(conv);
      map.get(grp)?.push(conv);
    }
    return order
      .map((label) => ({
        label: viewMode === 'archived' ? 'Archived' : label,
        items: map.get(label) ?? [],
      }))
      .filter((section) => section.items.length > 0);
  }, [filteredConversations, viewMode]);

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

  const sidebarContent = (
    <div className="flex h-full w-[280px] flex-col bg-slate-100/95 text-slate-900 border-r border-slate-200/90 dark:bg-[#0F172A] dark:text-slate-100 dark:border-slate-800/90">
      {/* Brand Header */}
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 min-w-0"
        >
          <ElisaLogo size={30} />
          <span className="font-display text-[15px] font-bold tracking-tight text-slate-900 dark:text-slate-50 truncate">
            ELISA-VOICE
          </span>
        </button>

        <button
          type="button"
          onClick={isMobileOpen ? onCloseMobile : onToggleCollapse}
          aria-label="Collapse sidebar"
          title="Collapse sidebar (Ctrl+B)"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          {isMobileOpen ? <X className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      {/* Primary New Chat Action */}
      <div className="px-3 pb-3 space-y-2.5">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between rounded-xl bg-sky-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-sky-700 active:scale-[0.99] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 dark:focus-visible:ring-offset-slate-900"
        >
          <span className="flex items-center gap-2">
            <Plus className="h-4 w-4 stroke-[2.2]" />
            <span>New chat</span>
          </span>
          <kbd className="hidden sm:inline-block text-[11px] font-mono font-medium opacity-80">
            ⌘K
          </kbd>
        </button>

        {/* Search Conversations */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversations..."
            aria-label="Search conversations"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Active / Archived Filter Tabs */}
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setViewMode('active')}
            className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              viewMode === 'active'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Chats
          </button>
          <button
            type="button"
            onClick={() => setViewMode('archived')}
            className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              viewMode === 'archived'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Archived ({archivedCount})
          </button>
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-1">
        {grouped.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
              {searchQuery
                ? 'No conversations match your search.'
                : viewMode === 'archived'
                  ? 'No archived conversations.'
                  : 'No conversations yet.'}
            </p>
            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
              {searchQuery
                ? 'Try a different keyword.'
                : 'Start a new chat to begin a session.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4 pb-4">
            {grouped.map((group) => (
              <div key={group.label}>
                <div className="px-2.5 pb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {group.label}
                </div>
                <ul className="space-y-0.5">
                  {group.items.map((conv) => {
                    const isActive = conv.id === activeConversationId;
                    const isEditing = editingId === conv.id;

                    return (
                      <li key={conv.id}>
                        <div
                          onClick={() => {
                            if (!isEditing) {
                              onSelectConversation(conv.id);
                              onCloseMobile();
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && !isEditing) {
                              e.preventDefault();
                              onSelectConversation(conv.id);
                              onCloseMobile();
                            }
                          }}
                          className={`group relative flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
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
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Workspace Controls & User Profile */}
      <div className="border-t border-slate-200/90 p-3 space-y-1.5 dark:border-slate-800/90">
        <button
          type="button"
          onClick={() => {
            onOpenApps();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100 transition-colors"
        >
          <span className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-amber-500 dark:text-yellow-400" />
            <span>Website, Android & Windows Apps</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenRoadmap();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100 transition-colors"
        >
          <span className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <span>Platform Architecture & Phases</span>
          </span>
        </button>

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
                {userProfile.role}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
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
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:block shrink-0 overflow-hidden transition-[width,opacity] duration-200 ease-out ${
          isOpen ? 'w-[280px] opacity-100' : 'w-0 opacity-0 pointer-events-none'
        }`}
        aria-hidden={!isOpen}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Drawer */}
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
