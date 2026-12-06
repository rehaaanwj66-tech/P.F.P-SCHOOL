export type SurfaceThemeMode = 'auto' | 'light' | 'dark';

export type PalettePresetId =
  | 'auto-dynamic'
  | 'navy-gold'
  | 'emerald-crescent'
  | 'royal-indigo'
  | 'deep-sapphire'
  | 'crimson-scholar';

export interface ErpThemePreferences {
  surfaceMode: SurfaceThemeMode;
  paletteId: PalettePresetId;
}

export interface ThemePalette {
  id: Exclude<PalettePresetId, 'auto-dynamic'>;
  name: string;
  subtitle: string;
  primary: string;
  primaryHover: string;
  primaryDeep: string;
  primaryBorder: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentTextOnDark: string;
  badgeSwatch: [string, string];
}

export const THEME_PALETTES: ThemePalette[] = [
  {
    id: 'navy-gold',
    name: 'Official Navy & Gold',
    subtitle: 'Pak Flag Crest Classic',
    primary: '#0B1F3A',
    primaryHover: '#13315C',
    primaryDeep: '#071529',
    primaryBorder: '#1E3A5F',
    accent: '#D97706',
    accentHover: '#B45309',
    accentSoft: 'rgba(217, 119, 6, 0.14)',
    accentTextOnDark: '#FCD34D',
    badgeSwatch: ['#0B1F3A', '#D97706'],
  },
  {
    id: 'emerald-crescent',
    name: 'Emerald Crescent',
    subtitle: 'Pakistan Heritage Green',
    primary: '#064E3B',
    primaryHover: '#047857',
    primaryDeep: '#022C22',
    primaryBorder: '#065F46',
    accent: '#D97706',
    accentHover: '#B45309',
    accentSoft: 'rgba(217, 119, 6, 0.15)',
    accentTextOnDark: '#FDE68A',
    badgeSwatch: ['#064E3B', '#D97706'],
  },
  {
    id: 'deep-sapphire',
    name: 'Deep Sapphire',
    subtitle: 'Academic Cobalt & Amber',
    primary: '#0F294A',
    primaryHover: '#1D4ED8',
    primaryDeep: '#091A32',
    primaryBorder: '#1E40AF',
    accent: '#EA580C',
    accentHover: '#C2410C',
    accentSoft: 'rgba(234, 88, 12, 0.14)',
    accentTextOnDark: '#FDBA74',
    badgeSwatch: ['#0F294A', '#EA580C'],
  },
  {
    id: 'royal-indigo',
    name: 'Royal Indigo',
    subtitle: 'Executive Chancellor',
    primary: '#1E1B4B',
    primaryHover: '#312E81',
    primaryDeep: '#110F33',
    primaryBorder: '#3730A3',
    accent: '#0D9488',
    accentHover: '#0F766E',
    accentSoft: 'rgba(13, 148, 136, 0.16)',
    accentTextOnDark: '#5EEAD4',
    badgeSwatch: ['#1E1B4B', '#0D9488'],
  },
  {
    id: 'crimson-scholar',
    name: 'Crimson Scholar',
    subtitle: 'Merit Maroon & Gold',
    primary: '#4C0519',
    primaryHover: '#881337',
    primaryDeep: '#2D030F',
    primaryBorder: '#9F1239',
    accent: '#D97706',
    accentHover: '#B45309',
    accentSoft: 'rgba(217, 119, 6, 0.16)',
    accentTextOnDark: '#FCD34D',
    badgeSwatch: ['#4C0519', '#D97706'],
  },
];

const STORAGE_KEY = 'pakflag_theme_prefs_v1';
const themeListeners = new Set<(prefs: ErpThemePreferences) => void>();

export function getSavedThemePreferences(): ErpThemePreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {surfaceMode: 'auto', paletteId: 'auto-dynamic'};
    const parsed = JSON.parse(raw) as Partial<ErpThemePreferences>;
    const validSurface: SurfaceThemeMode =
      parsed.surfaceMode === 'light' || parsed.surfaceMode === 'dark' || parsed.surfaceMode === 'auto'
        ? parsed.surfaceMode
        : 'auto';
    const validPalette: PalettePresetId =
      parsed.paletteId === 'auto-dynamic' ||
      THEME_PALETTES.some((p) => p.id === parsed.paletteId)
        ? (parsed.paletteId as PalettePresetId)
        : 'auto-dynamic';
    return {surfaceMode: validSurface, paletteId: validPalette};
  } catch {
    return {surfaceMode: 'auto', paletteId: 'auto-dynamic'};
  }
}

export function resolveDynamicPalette(paletteId: PalettePresetId, date = new Date()): ThemePalette {
  if (paletteId !== 'auto-dynamic') {
    return THEME_PALETTES.find((p) => p.id === paletteId) || THEME_PALETTES[0];
  }
  const hour = date.getHours();
  if (hour >= 6 && hour < 11) {
    // Morning assembly & attendance: Pak Green & Gold
    return THEME_PALETTES[1];
  }
  if (hour >= 11 && hour < 16) {
    // School day operations: Official Navy & Gold
    return THEME_PALETTES[0];
  }
  if (hour >= 16 && hour < 20) {
    // Evening accounts & parent review: Deep Sapphire
    return THEME_PALETTES[2];
  }
  // Night study / admin prep: Royal Indigo
  return THEME_PALETTES[3];
}

export function resolveIsDarkSurface(surfaceMode: SurfaceThemeMode): boolean {
  if (surfaceMode === 'dark') return true;
  if (surfaceMode === 'light') return false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  const hour = new Date().getHours();
  return hour >= 19 || hour < 6;
}

export function applyThemePreferences(prefs: ErpThemePreferences): ThemePalette {
  const root = document.documentElement;
  const palette = resolveDynamicPalette(prefs.paletteId);
  const isDark = resolveIsDarkSurface(prefs.surfaceMode);

  root.classList.toggle('dark', isDark);
  root.style.setProperty('--erp-primary', palette.primary);
  root.style.setProperty('--erp-primary-hover', palette.primaryHover);
  root.style.setProperty('--erp-primary-deep', palette.primaryDeep);
  root.style.setProperty('--erp-primary-border', palette.primaryBorder);
  root.style.setProperty('--erp-accent', palette.accent);
  root.style.setProperty('--erp-accent-hover', palette.accentHover);
  root.style.setProperty('--erp-accent-soft', palette.accentSoft);
  root.style.setProperty('--erp-accent-text', palette.accentTextOnDark);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', palette.primary);
  }

  return palette;
}

export function saveAndApplyThemePreferences(prefs: ErpThemePreferences): ThemePalette {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota
  }
  const palette = applyThemePreferences(prefs);
  for (const listener of themeListeners) {
    listener(prefs);
  }
  return palette;
}

export function subscribeThemePreferences(
  listener: (prefs: ErpThemePreferences) => void,
): () => void {
  themeListeners.add(listener);
  return () => themeListeners.delete(listener);
}
