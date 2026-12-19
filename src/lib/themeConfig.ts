export type ThemeMode = 'light' | 'dark' | 'system';

export type HueFamily =
  | 'All'
  | 'Red'
  | 'Orange'
  | 'Amber'
  | 'Green'
  | 'Teal'
  | 'Blue'
  | 'Indigo'
  | 'Purple'
  | 'Pink'
  | 'Neutral';

export interface CustomThemeConfig {
  presetId: string;
  name: string;
  primary: string;
  accent: string;
  canvasTintLight: string;
  canvasTintDark: string;
  sidebarTintLight: string;
  sidebarTintDark: string;
  surfaceTintLight: string;
  surfaceTintDark: string;
}

export interface StandardColourTheme {
  id: string;
  name: string;
  family: Exclude<HueFamily, 'All'>;
  tone: string;
  primary: string;
  accent: string;
  canvasTintLight: string;
  canvasTintDark: string;
  sidebarTintLight: string;
  sidebarTintDark: string;
  surfaceTintLight: string;
  surfaceTintDark: string;
}

export const HUE_FAMILIES: HueFamily[] = [
  'All',
  'Blue',
  'Indigo',
  'Purple',
  'Pink',
  'Red',
  'Orange',
  'Amber',
  'Green',
  'Teal',
  'Neutral',
];

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const lig = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// 36 distinct standard colour bases × 30 tone/style variations = EXACTLY 1,080 standard colour themes
const BASE_HUES: Array<{
  name: string;
  hue: number;
  satBoost: number;
  family: Exclude<HueFamily, 'All'>;
}> = [
  { name: 'Crimson', hue: 350, satBoost: 4, family: 'Red' },
  { name: 'Ruby', hue: 356, satBoost: 6, family: 'Red' },
  { name: 'Scarlet', hue: 4, satBoost: 8, family: 'Red' },
  { name: 'Vermilion', hue: 12, satBoost: 6, family: 'Red' },
  { name: 'Tangerine', hue: 20, satBoost: 8, family: 'Orange' },
  { name: 'Coral', hue: 26, satBoost: 4, family: 'Orange' },
  { name: 'Apricot', hue: 32, satBoost: 2, family: 'Orange' },
  { name: 'Marigold', hue: 38, satBoost: 6, family: 'Amber' },
  { name: 'Amber', hue: 44, satBoost: 8, family: 'Amber' },
  { name: 'Honey', hue: 48, satBoost: 4, family: 'Amber' },
  { name: 'Saffron', hue: 54, satBoost: 2, family: 'Amber' },
  { name: 'Citrine', hue: 66, satBoost: -6, family: 'Green' },
  { name: 'Lime', hue: 86, satBoost: -2, family: 'Green' },
  { name: 'Meadow', hue: 112, satBoost: -6, family: 'Green' },
  { name: 'Forest', hue: 132, satBoost: -8, family: 'Green' },
  { name: 'Emerald', hue: 150, satBoost: 0, family: 'Green' },
  { name: 'Mint', hue: 162, satBoost: -2, family: 'Teal' },
  { name: 'Jade', hue: 170, satBoost: 0, family: 'Teal' },
  { name: 'Teal', hue: 180, satBoost: 2, family: 'Teal' },
  { name: 'Lagoon', hue: 190, satBoost: 4, family: 'Teal' },
  { name: 'Cerulean', hue: 200, satBoost: 6, family: 'Blue' },
  { name: 'Sky', hue: 208, satBoost: 8, family: 'Blue' },
  { name: 'Azure', hue: 215, satBoost: 8, family: 'Blue' },
  { name: 'Cobalt', hue: 222, satBoost: 6, family: 'Blue' },
  { name: 'Sapphire', hue: 230, satBoost: 4, family: 'Indigo' },
  { name: 'Indigo', hue: 242, satBoost: 4, family: 'Indigo' },
  { name: 'Iris', hue: 254, satBoost: 2, family: 'Indigo' },
  { name: 'Violet', hue: 266, satBoost: 4, family: 'Purple' },
  { name: 'Amethyst', hue: 278, satBoost: 2, family: 'Purple' },
  { name: 'Orchid', hue: 292, satBoost: 0, family: 'Purple' },
  { name: 'Magenta', hue: 308, satBoost: 4, family: 'Pink' },
  { name: 'Fuchsia', hue: 322, satBoost: 6, family: 'Pink' },
  { name: 'Rose', hue: 334, satBoost: 4, family: 'Pink' },
  { name: 'Blush', hue: 342, satBoost: 0, family: 'Pink' },
  { name: 'Slate', hue: 218, satBoost: -58, family: 'Neutral' },
  { name: 'Stone', hue: 36, satBoost: -62, family: 'Neutral' },
];

const TONE_VARIATIONS: Array<{
  tone: string;
  sat: number;
  lig: number;
  accentShift: number;
  bgSatLight: number;
  bgLigLight: number;
  sideSatLight: number;
  sideLigLight: number;
  bgLigDark: number;
  sideLigDark: number;
}> = [
  { tone: 'Classic', sat: 78, lig: 44, accentShift: 22, bgSatLight: 58, bgLigLight: 95, sideSatLight: 62, sideLigLight: 90, bgLigDark: 9, sideLigDark: 13 },
  { tone: 'Bright', sat: 86, lig: 48, accentShift: 18, bgSatLight: 68, bgLigLight: 95, sideSatLight: 72, sideLigLight: 90, bgLigDark: 10, sideLigDark: 14 },
  { tone: 'Vivid', sat: 92, lig: 45, accentShift: 28, bgSatLight: 74, bgLigLight: 94, sideSatLight: 78, sideLigLight: 89, bgLigDark: 9, sideLigDark: 13 },
  { tone: 'Electric', sat: 96, lig: 46, accentShift: 36, bgSatLight: 78, bgLigLight: 94, sideSatLight: 80, sideLigLight: 88, bgLigDark: 10, sideLigDark: 14 },
  { tone: 'Oceanic', sat: 74, lig: 42, accentShift: -18, bgSatLight: 55, bgLigLight: 94, sideSatLight: 60, sideLigLight: 89, bgLigDark: 8, sideLigDark: 12 },
  { tone: 'Royal', sat: 76, lig: 38, accentShift: 26, bgSatLight: 52, bgLigLight: 93, sideSatLight: 58, sideLigLight: 88, bgLigDark: 8, sideLigDark: 12 },
  { tone: 'Deep', sat: 72, lig: 34, accentShift: 16, bgSatLight: 48, bgLigLight: 92, sideSatLight: 54, sideLigLight: 87, bgLigDark: 7, sideLigDark: 11 },
  { tone: 'Midnight', sat: 64, lig: 28, accentShift: 24, bgSatLight: 42, bgLigLight: 92, sideSatLight: 46, sideLigLight: 86, bgLigDark: 6, sideLigDark: 10 },
  { tone: 'Soft', sat: 58, lig: 52, accentShift: 16, bgSatLight: 52, bgLigLight: 96, sideSatLight: 55, sideLigLight: 91, bgLigDark: 10, sideLigDark: 14 },
  { tone: 'Pastel', sat: 64, lig: 58, accentShift: 20, bgSatLight: 62, bgLigLight: 96, sideSatLight: 64, sideLigLight: 92, bgLigDark: 11, sideLigDark: 15 },
  { tone: 'Breeze', sat: 54, lig: 48, accentShift: -14, bgSatLight: 48, bgLigLight: 95, sideSatLight: 52, sideLigLight: 90, bgLigDark: 9, sideLigDark: 13 },
  { tone: 'Silk', sat: 48, lig: 46, accentShift: 14, bgSatLight: 40, bgLigLight: 95, sideSatLight: 44, sideLigLight: 90, bgLigDark: 9, sideLigDark: 13 },
  { tone: 'Muted', sat: 38, lig: 42, accentShift: 18, bgSatLight: 28, bgLigLight: 94, sideSatLight: 32, sideLigLight: 89, bgLigDark: 8, sideLigDark: 12 },
  { tone: 'Mist', sat: 44, lig: 50, accentShift: -20, bgSatLight: 36, bgLigLight: 96, sideSatLight: 40, sideLigLight: 91, bgLigDark: 10, sideLigDark: 14 },
  { tone: 'Frost', sat: 50, lig: 54, accentShift: 24, bgSatLight: 46, bgLigLight: 96, sideSatLight: 50, sideLigLight: 92, bgLigDark: 10, sideLigDark: 14 },
  { tone: 'Velvet', sat: 66, lig: 36, accentShift: -22, bgSatLight: 48, bgLigLight: 93, sideSatLight: 52, sideLigLight: 88, bgLigDark: 7, sideLigDark: 11 },
  { tone: 'Neon', sat: 94, lig: 50, accentShift: 44, bgSatLight: 72, bgLigLight: 95, sideSatLight: 76, sideLigLight: 89, bgLigDark: 10, sideLigDark: 14 },
  { tone: 'Pop', sat: 88, lig: 46, accentShift: -32, bgSatLight: 66, bgLigLight: 94, sideSatLight: 70, sideLigLight: 89, bgLigDark: 9, sideLigDark: 13 },
  { tone: 'Glow', sat: 84, lig: 52, accentShift: 30, bgSatLight: 64, bgLigLight: 95, sideSatLight: 68, sideLigLight: 90, bgLigDark: 10, sideLigDark: 14 },
  { tone: 'Radiant', sat: 90, lig: 44, accentShift: 34, bgSatLight: 70, bgLigLight: 94, sideSatLight: 72, sideLigLight: 89, bgLigDark: 9, sideLigDark: 13 },
  { tone: 'Dusk', sat: 56, lig: 38, accentShift: 38, bgSatLight: 42, bgLigLight: 93, sideSatLight: 48, sideLigLight: 88, bgLigDark: 8, sideLigDark: 12 },
  { tone: 'Dawn', sat: 70, lig: 50, accentShift: -26, bgSatLight: 58, bgLigLight: 95, sideSatLight: 60, sideLigLight: 90, bgLigDark: 10, sideLigDark: 14 },
  { tone: 'Aura', sat: 68, lig: 46, accentShift: 40, bgSatLight: 54, bgLigLight: 95, sideSatLight: 58, sideLigLight: 90, bgLigDark: 9, sideLigDark: 13 },
  { tone: 'Studio', sat: 62, lig: 40, accentShift: 12, bgSatLight: 46, bgLigLight: 94, sideSatLight: 50, sideLigLight: 89, bgLigDark: 8, sideLigDark: 12 },
  { tone: 'Prism', sat: 82, lig: 45, accentShift: 52, bgSatLight: 62, bgLigLight: 94, sideSatLight: 66, sideLigLight: 89, bgLigDark: 9, sideLigDark: 13 },
  { tone: 'Zen', sat: 42, lig: 44, accentShift: -12, bgSatLight: 32, bgLigLight: 95, sideSatLight: 36, sideLigLight: 90, bgLigDark: 9, sideLigDark: 13 },
  { tone: 'Heritage', sat: 52, lig: 36, accentShift: 20, bgSatLight: 38, bgLigLight: 93, sideSatLight: 42, sideLigLight: 88, bgLigDark: 7, sideLigDark: 11 },
  { tone: 'Crystal', sat: 76, lig: 51, accentShift: -16, bgSatLight: 60, bgLigLight: 95, sideSatLight: 62, sideLigLight: 91, bgLigDark: 10, sideLigDark: 14 },
  { tone: 'Nordic', sat: 46, lig: 40, accentShift: 16, bgSatLight: 34, bgLigLight: 94, sideSatLight: 38, sideLigLight: 89, bgLigDark: 8, sideLigDark: 12 },
  { tone: 'Signature', sat: 80, lig: 42, accentShift: 25, bgSatLight: 56, bgLigLight: 94, sideSatLight: 62, sideLigLight: 88, bgLigDark: 8, sideLigDark: 12 },
];

function generate1080StandardThemes(): StandardColourTheme[] {
  const list: StandardColourTheme[] = [];
  for (const base of BASE_HUES) {
    for (const v of TONE_VARIATIONS) {
      const s = Math.max(10, Math.min(98, v.sat + base.satBoost));
      const bgSL = base.family === 'Neutral' ? Math.max(6, Math.round(v.bgSatLight * 0.22)) : v.bgSatLight;
      const sideSL = base.family === 'Neutral' ? Math.max(8, Math.round(v.sideSatLight * 0.25)) : v.sideSatLight;
      const darkS = base.family === 'Neutral' ? 14 : Math.max(24, Math.min(54, Math.round(s * 0.5)));

      const id = `${base.name.toLowerCase()}-${v.tone.toLowerCase()}`;
      list.push({
        id,
        name: `${base.name} ${v.tone}`,
        family: base.family,
        tone: v.tone,
        primary: hslToHex(base.hue, s, v.lig),
        accent: hslToHex(base.hue + v.accentShift, Math.min(96, s + 4), Math.min(56, v.lig + 4)),
        canvasTintLight: hslToHex(base.hue, bgSL, v.bgLigLight),
        canvasTintDark: hslToHex(base.hue, darkS, v.bgLigDark),
        sidebarTintLight: hslToHex(base.hue, sideSL, v.sideLigLight),
        sidebarTintDark: hslToHex(base.hue, darkS, v.sideLigDark),
        surfaceTintLight: hslToHex(base.hue, Math.min(50, bgSL), 99),
        surfaceTintDark: hslToHex(base.hue, Math.max(16, darkS - 4), v.sideLigDark + 2),
      });
    }
  }
  return list;
}

// Exactly 1,080 standard colour themes (36 hue families × 30 tone styles)
export const STANDARD_COLOUR_THEMES: StandardColourTheme[] = generate1080StandardThemes();

export const CUSTOM_THEME_STORAGE_KEY = 'elisa-theme-custom-v2';

const DEFAULT_BASE =
  STANDARD_COLOUR_THEMES.find((t) => t.id === 'sky-classic') || STANDARD_COLOUR_THEMES[0];

export const DEFAULT_CUSTOM_THEME: CustomThemeConfig = {
  presetId: DEFAULT_BASE.id,
  name: DEFAULT_BASE.name,
  primary: DEFAULT_BASE.primary,
  accent: DEFAULT_BASE.accent,
  canvasTintLight: DEFAULT_BASE.canvasTintLight,
  canvasTintDark: DEFAULT_BASE.canvasTintDark,
  sidebarTintLight: DEFAULT_BASE.sidebarTintLight,
  sidebarTintDark: DEFAULT_BASE.sidebarTintDark,
  surfaceTintLight: DEFAULT_BASE.surfaceTintLight,
  surfaceTintDark: DEFAULT_BASE.surfaceTintDark,
};

function isValidHex(color: unknown): color is string {
  return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const r = Math.round(r1 * (1 - ratioB) + r2 * ratioB);
  const g = Math.round(g1 * (1 - ratioB) + g2 * ratioB);
  const b = Math.round(b1 * (1 - ratioB) + b2 * ratioB);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function buildCustomThemeFromHex(
  current: CustomThemeConfig,
  patch: { primary?: string; accent?: string }
): CustomThemeConfig {
  const primary = isValidHex(patch.primary) ? patch.primary : current.primary;
  const accent = isValidHex(patch.accent) ? patch.accent : current.accent;
  return {
    presetId: 'custom',
    name: 'Custom Colour',
    primary,
    accent,
    canvasTintLight: mixHex('#ffffff', primary, 0.085),
    canvasTintDark: mixHex('#080d18', primary, 0.16),
    sidebarTintLight: mixHex('#ffffff', primary, 0.15),
    sidebarTintDark: mixHex('#0c1220', primary, 0.22),
    surfaceTintLight: mixHex('#ffffff', primary, 0.025),
    surfaceTintDark: mixHex('#101828', primary, 0.2),
  };
}

export function configFromStandardTheme(t: StandardColourTheme): CustomThemeConfig {
  return {
    presetId: t.id,
    name: t.name,
    primary: t.primary,
    accent: t.accent,
    canvasTintLight: t.canvasTintLight,
    canvasTintDark: t.canvasTintDark,
    sidebarTintLight: t.sidebarTintLight,
    sidebarTintDark: t.sidebarTintDark,
    surfaceTintLight: t.surfaceTintLight,
    surfaceTintDark: t.surfaceTintDark,
  };
}

export function loadCustomTheme(): CustomThemeConfig {
  try {
    const raw = localStorage.getItem(CUSTOM_THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOM_THEME;
    const parsed = JSON.parse(raw) as Partial<CustomThemeConfig>;
    return {
      presetId: typeof parsed.presetId === 'string' ? parsed.presetId : 'custom',
      name: typeof parsed.name === 'string' ? parsed.name : DEFAULT_CUSTOM_THEME.name,
      primary: isValidHex(parsed.primary) ? parsed.primary : DEFAULT_CUSTOM_THEME.primary,
      accent: isValidHex(parsed.accent) ? parsed.accent : DEFAULT_CUSTOM_THEME.accent,
      canvasTintLight: isValidHex(parsed.canvasTintLight)
        ? parsed.canvasTintLight
        : DEFAULT_CUSTOM_THEME.canvasTintLight,
      canvasTintDark: isValidHex(parsed.canvasTintDark)
        ? parsed.canvasTintDark
        : DEFAULT_CUSTOM_THEME.canvasTintDark,
      sidebarTintLight: isValidHex(parsed.sidebarTintLight)
        ? parsed.sidebarTintLight
        : DEFAULT_CUSTOM_THEME.sidebarTintLight,
      sidebarTintDark: isValidHex(parsed.sidebarTintDark)
        ? parsed.sidebarTintDark
        : DEFAULT_CUSTOM_THEME.sidebarTintDark,
      surfaceTintLight: isValidHex(parsed.surfaceTintLight)
        ? parsed.surfaceTintLight
        : DEFAULT_CUSTOM_THEME.surfaceTintLight,
      surfaceTintDark: isValidHex(parsed.surfaceTintDark)
        ? parsed.surfaceTintDark
        : DEFAULT_CUSTOM_THEME.surfaceTintDark,
    };
  } catch {
    return DEFAULT_CUSTOM_THEME;
  }
}

export function saveCustomTheme(config: CustomThemeConfig): void {
  try {
    localStorage.setItem(CUSTOM_THEME_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

export function applyCustomThemeToDom(config: CustomThemeConfig, isDark: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--elisa-primary', config.primary);
  root.style.setProperty('--elisa-accent', config.accent);
  root.style.setProperty('--elisa-primary-soft', hexToRgba(config.primary, isDark ? 0.28 : 0.14));
  root.style.setProperty('--elisa-accent-soft', hexToRgba(config.accent, isDark ? 0.24 : 0.12));
  root.style.setProperty('--elisa-primary-ring', hexToRgba(config.primary, 0.38));
  root.style.setProperty(
    '--elisa-border-tint',
    hexToRgba(config.primary, isDark ? 0.38 : 0.26)
  );
  root.style.setProperty(
    '--elisa-canvas-bg',
    isDark ? config.canvasTintDark : config.canvasTintLight
  );
  root.style.setProperty(
    '--elisa-sidebar-bg',
    isDark ? config.sidebarTintDark : config.sidebarTintLight
  );
  root.style.setProperty(
    '--elisa-surface-bg',
    isDark ? config.surfaceTintDark : config.surfaceTintLight
  );
  root.style.setProperty(
    '--elisa-header-bg',
    isDark
      ? hexToRgba(config.sidebarTintDark, 0.94)
      : hexToRgba(mixHex('#ffffff', config.primary, 0.1), 0.94)
  );
  root.style.setProperty(
    '--elisa-canvas-gradient',
    isDark
      ? `radial-gradient(ellipse 90% 55% at 50% 0%, ${hexToRgba(config.primary, 0.22)}, transparent 70%), radial-gradient(ellipse 70% 45% at 95% 100%, ${hexToRgba(config.accent, 0.18)}, transparent 70%), ${config.canvasTintDark}`
      : `radial-gradient(ellipse 90% 55% at 50% 0%, ${hexToRgba(config.primary, 0.16)}, transparent 70%), radial-gradient(ellipse 70% 45% at 95% 100%, ${hexToRgba(config.accent, 0.13)}, transparent 70%), ${config.canvasTintLight}`
  );
}
