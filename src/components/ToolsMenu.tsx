import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Code2,
  FilePlus2,
  FileUp,
  Image as ImageIcon,
  Lock,
  Plus,
  ScanSearch,
  Sparkles,
  Telescope,
  Video,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type { ToolActionId } from '../types/chat';

export interface ToolMenuOption {
  id: ToolActionId;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  paidNote?: string;
}

export const TOOL_MENU_OPTIONS: ToolMenuOption[] = [
  {
    id: 'create-image',
    label: 'Create Image',
    description: 'Generate new PNG / JPG photos free from a prompt',
    icon: ImageIcon,
    accentClass: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300',
    paidNote: 'Free AI',
  },
  {
    id: 'edit-image',
    label: 'Edit Image',
    description: 'Upload a photo and edit it free with AI',
    icon: Wand2,
    accentClass: 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300',
    paidNote: 'Free AI',
  },
  {
    id: 'create-video',
    label: 'Create Video',
    description: 'Generate short AI videos from prompts',
    icon: Video,
    accentClass: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
    paidNote: 'Paid API',
  },
  {
    id: 'deep-research',
    label: 'Deep Research',
    description: 'Multi-source web research with citations',
    icon: Telescope,
    accentClass: 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300',
  },
  {
    id: 'upload-files',
    label: 'Upload Files',
    description: 'Attach PDF, DOCX, XLSX, PPTX, MP3, MP4',
    icon: FileUp,
    accentClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
  },
  {
    id: 'analyze-image',
    label: 'Analyze Image',
    description: 'Extract text, inspect diagrams & photos',
    icon: ScanSearch,
    accentClass: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300',
  },
  {
    id: 'generate-code',
    label: 'Generate Code',
    description: 'Build apps & websites with live preview + ZIP',
    icon: Code2,
    accentClass: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300',
  },
  {
    id: 'create-documents',
    label: 'Create Documents',
    description: 'Export PDF, DOCX, XLSX, PPTX, CSV, HTML',
    icon: FilePlus2,
    accentClass: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
  },
  {
    id: 'generate-audio',
    label: 'Generate Audio',
    description: 'Synthesize natural spoken narration (WAV)',
    icon: Volume2,
    accentClass: 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-500/20 dark:text-fuchsia-300',
  },
  {
    id: 'data-analysis',
    label: 'Data Analysis',
    description: 'Analyze spreadsheets, KPIs & structured data',
    icon: BarChart3,
    accentClass: 'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300',
  },
];

interface ToolsMenuProps {
  isAuthenticated: boolean;
  activeTool: ToolActionId | null;
  onSelectTool: (tool: ToolActionId) => void;
  disabled?: boolean;
}

export const ToolsMenu: React.FC<ToolsMenuProps> = ({
  isAuthenticated,
  activeTool,
  onSelectTool,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Open ELISA tools menu"
        title="Tools: Image, Video, Deep Research, Docs, Code & Audio"
        className={`flex h-9 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-all hover:scale-105 active:scale-95 disabled:opacity-50 ${
          open || activeTool
            ? 'bg-sky-600 text-white shadow-md ring-2 ring-sky-300/70 dark:bg-sky-500 dark:text-slate-950'
            : 'border border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
        }`}
      >
        <Plus className={`h-4 w-4 transition-transform ${open ? 'rotate-45' : ''}`} />
        <span className="hidden sm:inline">Tools</span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute bottom-12 left-0 z-50 w-[290px] sm:w-[340px] max-h-[70vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white/98 p-2 text-slate-900 shadow-2xl backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/98 dark:text-slate-100"
        >
          <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-slate-100 dark:border-slate-800 mb-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <Sparkles className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>ELISA Tools</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close tools menu"
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {!isAuthenticated && (
            <div className="mx-1 mb-1.5 flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              <Lock className="h-3 w-3 shrink-0" />
              <span>Sign in with Google to unlock these tools.</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-0.5">
            {TOOL_MENU_OPTIONS.map((item) => {
              const Icon = item.icon;
              const isSelected = activeTool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onSelectTool(item.id);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                    isSelected
                      ? 'bg-sky-50 text-sky-900 dark:bg-sky-950/50 dark:text-sky-100'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.accentClass}`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold truncate">{item.label}</span>
                      {item.paidNote && (
                        <span className="shrink-0 rounded bg-slate-200/80 px-1 py-0.5 text-[9px] font-bold uppercase text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                          {item.paidNote}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {item.description}
                    </p>
                  </div>
                  {!isAuthenticated && (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
