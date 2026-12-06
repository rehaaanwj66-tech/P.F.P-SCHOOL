import React, {useEffect, useRef, useState} from 'react';
import {Check, Monitor, Moon, Palette, Sparkles, Sun} from 'lucide-react';
import {
  getSavedThemePreferences,
  resolveDynamicPalette,
  saveAndApplyThemePreferences,
  subscribeThemePreferences,
  THEME_PALETTES,
  type ErpThemePreferences,
  type PalettePresetId,
  type SurfaceThemeMode,
} from '../../lib/themeEngine';

export const ThemePopoverButton: React.FC<{
  onSurfaceChange?: (surface: SurfaceThemeMode) => void;
}> = ({onSurfaceChange}) => {
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<ErpThemePreferences>(() => getSavedThemePreferences());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return subscribeThemePreferences(setPrefs);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const activePalette = resolveDynamicPalette(prefs.paletteId);

  const updateSurface = (surfaceMode: SurfaceThemeMode) => {
    const next = {...prefs, surfaceMode};
    saveAndApplyThemePreferences(next);
    onSurfaceChange?.(surfaceMode);
  };

  const updatePalette = (paletteId: PalettePresetId) => {
    saveAndApplyThemePreferences({...prefs, paletteId});
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Color Theme & Auto Adapt"
        aria-label="Color Theme & Auto Adapt"
        className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer min-h-[36px]"
      >
        <Palette className="w-3.5 h-3.5 erp-accent-fg" />
        <span className="hidden xl:inline">Theme</span>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-4 text-slate-900 dark:text-slate-100 z-50 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
            <div>
              <div className="text-xs font-bold">ERP Color Theme</div>
              <div className="text-[11px] text-slate-500">
                Active: {prefs.paletteId === 'auto-dynamic' ? `Auto (${activePalette.name})` : activePalette.name}
              </div>
            </div>
            <Sparkles className="w-4 h-4 text-amber-500" />
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Brightness Mode
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  {id: 'auto', label: 'Auto', icon: Monitor},
                  {id: 'light', label: 'Light', icon: Sun},
                  {id: 'dark', label: 'Dark', icon: Moon},
                ] as const
              ).map(({id, label, icon: Icon}) => {
                const active = prefs.surfaceMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateSurface(id)}
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'erp-chrome-bg text-white'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Dynamic Color Palette
            </div>
            <button
              type="button"
              onClick={() => updatePalette('auto-dynamic')}
              className={`w-full flex items-center justify-between rounded-lg border px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                prefs.paletteId === 'auto-dynamic'
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                <span>Auto Dynamic Adapt</span>
              </span>
              {prefs.paletteId === 'auto-dynamic' && <Check className="w-3.5 h-3.5 text-amber-600" />}
            </button>

            <div className="space-y-1">
              {THEME_PALETTES.map((pal) => {
                const active = prefs.paletteId === pal.id;
                return (
                  <button
                    key={pal.id}
                    type="button"
                    onClick={() => updatePalette(pal.id)}
                    className={`w-full flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                      active
                        ? 'border-slate-900 dark:border-amber-400 bg-slate-50 dark:bg-slate-800 font-semibold'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="inline-flex items-center">
                        <span
                          className="w-3.5 h-3.5 rounded-l border border-white/40"
                          style={{backgroundColor: pal.badgeSwatch[0]}}
                        />
                        <span
                          className="w-2.5 h-3.5 rounded-r border border-white/40"
                          style={{backgroundColor: pal.badgeSwatch[1]}}
                        />
                      </span>
                      <span>{pal.name}</span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
