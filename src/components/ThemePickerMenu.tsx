import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Monitor, Moon, Palette, RotateCcw, Search, Sun } from 'lucide-react';
import {
  CustomThemeConfig,
  DEFAULT_CUSTOM_THEME,
  HUE_FAMILIES,
  HueFamily,
  STANDARD_COLOUR_THEMES,
  ThemeMode,
  buildCustomThemeFromHex,
  configFromStandardTheme,
} from '../lib/themeConfig';

interface ThemePickerMenuProps {
  themeMode: ThemeMode;
  onSetThemeMode: (mode: ThemeMode) => void;
  customTheme: CustomThemeConfig;
  onUpdateCustomTheme: (config: CustomThemeConfig) => void;
}

const PAGE_SIZE = 72;

export const ThemePickerMenu: React.FC<ThemePickerMenuProps> = ({
  themeMode,
  onSetThemeMode,
  customTheme,
  onUpdateCustomTheme,
}) => {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFamily, setActiveFamily] = useState<HueFamily>('All');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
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

  const filteredThemes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return STANDARD_COLOUR_THEMES.filter((t) => {
      if (activeFamily !== 'All' && t.family !== activeFamily) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.family.toLowerCase().includes(q) ||
        t.tone.toLowerCase().includes(q) ||
        t.primary.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, activeFamily]);

  const shownThemes = filteredThemes.slice(0, visibleCount);
  const hasMore = visibleCount < filteredThemes.length;

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={`Colour Themes (${STANDARD_COLOUR_THEMES.length})`}
        aria-label="Colour Themes"
        aria-expanded={open}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
          open
            ? 'bg-white shadow-xs dark:bg-slate-800'
            : 'border-transparent hover:bg-black/5 dark:hover:bg-white/10'
        }`}
        style={open ? { borderColor: customTheme.primary } : undefined}
      >
        <Palette className="h-4.5 w-4.5" style={{ color: customTheme.primary }} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Colour Themes"
          className="absolute right-0 top-full z-50 mt-2 w-[360px] max-w-[calc(100vw-20px)] rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          {/* Header */}
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 shrink-0" style={{ color: customTheme.primary }} />
                <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Colour Themes
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                {STANDARD_COLOUR_THEMES.length.toLocaleString()} standard colours · Active:{' '}
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {customTheme.name}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onUpdateCustomTheme(DEFAULT_CUSTOM_THEME);
                onSetThemeMode('system');
              }}
              title="Reset to default theme"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>

          {/* Mode Selector (Light / Dark / Auto) */}
          <div className="mb-2.5 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'dark', label: 'Dark', icon: Moon },
                { id: 'system', label: 'Auto', icon: Monitor },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = themeMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSetThemeMode(id)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-all ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Search 1,080 Colour Themes */}
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search 1,080 colours (e.g. Emerald, Royal, Sky)..."
              aria-label="Search colour themes"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {/* Hue Family Filter Chips */}
          <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-1">
            {HUE_FAMILIES.map((family) => {
              const active = activeFamily === family;
              return (
                <button
                  key={family}
                  type="button"
                  onClick={() => {
                    setActiveFamily(family);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                  style={active ? { backgroundColor: customTheme.primary } : undefined}
                >
                  {family}
                </button>
              );
            })}
          </div>

          {/* Scrollable 1,080 Standard Colour Swatches Grid */}
          <div className="max-h-[235px] overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
            {shownThemes.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No matching colour theme found.
              </p>
            ) : (
              <div className="grid grid-cols-6 gap-1.5">
                {shownThemes.map((t) => {
                  const isSelected = customTheme.presetId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onUpdateCustomTheme(configFromStandardTheme(t))}
                      title={`${t.name} (${t.primary})`}
                      aria-label={`Apply theme ${t.name}`}
                      className={`group relative flex h-10 w-full flex-col overflow-hidden rounded-lg transition-transform hover:scale-105 ${
                        isSelected
                          ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-white dark:ring-offset-slate-950 scale-105'
                          : 'ring-1 ring-black/15 hover:ring-black/35 dark:ring-white/15'
                      }`}
                    >
                      <span
                        className="flex flex-1 w-full items-center justify-center"
                        style={{
                          background: `linear-gradient(135deg, ${t.primary} 0%, ${t.accent} 100%)`,
                        }}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5 text-white drop-shadow" />}
                      </span>
                      <span
                        className="h-2.5 w-full border-t border-black/10"
                        style={{ backgroundColor: t.canvasTintLight }}
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {hasMore && (
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                className="mt-2.5 w-full rounded-lg border border-slate-300 bg-white py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Load more colours ({shownThemes.length} / {filteredThemes.length})
              </button>
            )}
          </div>

          {/* Fine-tune Primary & Accent Pickers */}
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                Primary
              </span>
              <input
                type="color"
                value={customTheme.primary}
                onChange={(e) =>
                  onUpdateCustomTheme(buildCustomThemeFromHex(customTheme, { primary: e.target.value }))
                }
                className="h-5 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                Accent
              </span>
              <input
                type="color"
                value={customTheme.accent}
                onChange={(e) =>
                  onUpdateCustomTheme(buildCustomThemeFromHex(customTheme, { accent: e.target.value }))
                }
                className="h-5 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
