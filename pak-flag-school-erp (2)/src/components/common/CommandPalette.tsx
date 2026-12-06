import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowRight, Command, GraduationCap, Keyboard, Search, X} from 'lucide-react';
import {t} from '../../lib/i18n';
import {GLOBAL_SHORTCUTS, type ShortcutDefinition} from '../../lib/shortcuts';
import type {LanguageMode, NavModuleId, Student} from '../../types/erp';

interface NavOption {
  id: NavModuleId;
  labelEn: string;
  labelUr: string;
  group: string;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: NavOption[];
  students: Student[];
  lang: LanguageMode;
  onSelectModule: (moduleId: NavModuleId, focusTarget?: string) => void;
  onSelectStudent: (student: Student, target: 'students' | 'fee-management') => void;
}

type PaletteEntry =
  | {
      kind: 'module';
      key: string;
      moduleId: NavModuleId;
      title: string;
      subtitle: string;
      shortcutKeys?: string[];
      focusTarget?: string;
    }
  | {
      kind: 'student';
      key: string;
      student: Student;
      title: string;
      subtitle: string;
    };

export const CommandPaletteModal: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  navItems,
  students,
  lang,
  onSelectModule,
  onSelectStudent,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const shortcutByModule = useMemo(() => {
    const map = new Map<NavModuleId, ShortcutDefinition>();
    for (const s of GLOBAL_SHORTCUTS) {
      if (s.moduleId && !map.has(s.moduleId)) {
        map.set(s.moduleId, s);
      }
    }
    return map;
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const matchedModules: PaletteEntry[] = navItems
      .filter((item) => {
        if (!q) return true;
        return (
          item.labelEn.toLowerCase().includes(q) ||
          item.labelUr.toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q)
        );
      })
      .slice(0, q ? 12 : 8)
      .map((item) => {
        const sc = shortcutByModule.get(item.id);
        return {
          kind: 'module',
          key: `mod-${item.id}`,
          moduleId: item.id,
          title: t(lang, item.labelEn, item.labelUr),
          subtitle: `${item.group} Module`,
          shortcutKeys: sc?.keys,
          focusTarget: sc?.focusTarget,
        };
      });

    const canViewFees = navItems.some((n) => n.id === 'fee-management');
    const canViewStudents = navItems.some((n) => n.id === 'students');

    const matchedStudents: PaletteEntry[] =
      q && (canViewStudents || canViewFees)
        ? students
            .filter(
              (s) =>
                s.name.toLowerCase().includes(q) ||
                s.fatherName.toLowerCase().includes(q) ||
                s.rollNumber.toLowerCase().includes(q) ||
                s.admissionNo.toLowerCase().includes(q) ||
                s.studentUid.toLowerCase().includes(q),
            )
            .slice(0, 6)
            .map((s) => ({
              kind: 'student',
              key: `stu-${s.id}`,
              student: s,
              title: s.name,
              subtitle: `${s.className} (${s.section}) · Roll #${s.rollNumber} · ${s.studentUid}`,
            }))
        : [];

    return [...matchedModules, ...matchedStudents];
  }, [query, navItems, students, lang, shortcutByModule]);

  useEffect(() => {
    setActiveIndex(0);
  }, [entries.length, query]);

  if (!open) return null;

  const canViewFees = navItems.some((n) => n.id === 'fee-management');
  const canViewStudents = navItems.some((n) => n.id === 'students');

  const executeEntry = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    if (entry.kind === 'module') {
      onSelectModule(entry.moduleId, entry.focusTarget);
    } else {
      onSelectStudent(entry.student, canViewStudents ? 'students' : 'fee-management');
    }
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (entries.length === 0 ? 0 : (prev + 1) % entries.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (entries.length === 0 ? 0 : (prev - 1 + entries.length) % entries.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeEntry(entries[activeIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 backdrop-blur-xs pt-14 sm:pt-20 px-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <Search className="w-4 h-4 text-amber-600 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module or search student by name, roll no, ID..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
          />
          <kbd className="hidden sm:inline-flex items-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-500">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Command Palette"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {entries.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No matching modules or student records found for "{query}".
            </div>
          ) : (
            entries.map((entry, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <div
                  key={entry.key}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeEntry(entry)}
                  className={`flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-amber-50 dark:bg-amber-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        entry.kind === 'student'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : 'bg-[#0B1F3A] text-amber-300'
                      }`}
                    >
                      {entry.kind === 'student' ? (
                        <GraduationCap className="w-4 h-4" />
                      ) : (
                        <Command className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {entry.title}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{entry.subtitle}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {entry.kind === 'module' && entry.shortcutKeys && (
                      <div className="hidden sm:flex items-center gap-1">
                        {entry.shortcutKeys.map((k) => (
                          <kbd
                            key={k}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-700 dark:text-slate-200"
                          >
                            {k}
                          </kbd>
                        ))}
                      </div>
                    )}
                    {entry.kind === 'student' && canViewFees && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectStudent(entry.student, 'fee-management');
                          onClose();
                        }}
                        className="rounded-md bg-amber-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-amber-700 cursor-pointer"
                      >
                        Fee Search
                      </button>
                    )}
                    <ArrowRight
                      className={`w-3.5 h-3.5 ${isSelected ? 'text-amber-600' : 'text-slate-300'}`}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
          <span>Use ↑ ↓ arrows and Enter to jump</span>
          <span>
            <kbd className="font-mono font-semibold">Ctrl+N</kbd> Admission ·{' '}
            <kbd className="font-mono font-semibold">Ctrl+F</kbd> Fee Search
          </span>
        </div>
      </div>
    </div>
  );
};

interface ShortcutsHelpModalProps {
  open: boolean;
  onClose: () => void;
  allowedModules: Set<NavModuleId>;
  onTriggerShortcut: (shortcut: ShortcutDefinition) => void;
}

export const KeyboardShortcutsModal: React.FC<ShortcutsHelpModalProps> = ({
  open,
  onClose,
  allowedModules,
  onTriggerShortcut,
}) => {
  if (!open) return null;

  const categories: Array<ShortcutDefinition['category']> = [
    'Power Actions',
    'Module Navigation',
    'General',
  ];

  const availableShortcuts = GLOBAL_SHORTCUTS.filter(
    (s) => !s.moduleId || allowedModules.has(s.moduleId),
  );

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        <div className="flex items-center justify-between px-5 py-4 bg-[#0B1F3A] text-white">
          <div className="flex items-center gap-2.5">
            <Keyboard className="w-5 h-5 text-amber-400" />
            <div>
              <h3 className="text-sm font-bold">Global Keyboard Shortcuts</h3>
              <p className="text-[11px] text-slate-300">
                Instant power-user navigation across PAK FLAG SCHOOL ERP
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Keyboard Shortcuts"
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {categories.map((cat) => {
            const list = availableShortcuts.filter((s) => s.category === cat);
            if (list.length === 0) return null;
            return (
              <div key={cat} className="space-y-2.5">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {cat}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {list.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => {
                        onClose();
                        onTriggerShortcut(sc);
                      }}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-3.5 py-2.5 text-left hover:border-amber-500 hover:bg-amber-50/40 dark:hover:bg-amber-950/20 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          {sc.label}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{sc.description}</div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <div className="flex items-center gap-1">
                          {sc.keys.map((k) => (
                            <kbd
                              key={k}
                              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono font-bold text-[#0B1F3A] dark:text-amber-300 shadow-2xs"
                            >
                              {k}
                            </kbd>
                          ))}
                        </div>
                        {sc.altKeys && (
                          <span className="text-[9px] font-mono text-slate-400">
                            or {sc.altKeys.join('+')}
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>Tip: On macOS use ⌘ instead of Ctrl. Alt+N / Alt+F also work inside any browser tab.</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
          >
            Done (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
