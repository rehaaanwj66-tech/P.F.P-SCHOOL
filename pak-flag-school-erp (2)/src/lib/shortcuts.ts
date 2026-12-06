import type {NavModuleId} from '../types/erp';

export interface ShortcutDefinition {
  id: string;
  keys: string[];
  altKeys?: string[];
  label: string;
  description: string;
  category: 'Power Actions' | 'Module Navigation' | 'General';
  moduleId?: NavModuleId;
  focusTarget?: string;
}

export const GLOBAL_SHORTCUTS: ShortcutDefinition[] = [
  {
    id: 'command-palette',
    keys: ['Ctrl', 'K'],
    altKeys: ['/'],
    label: 'Quick Command Palette',
    description: 'Search and jump to any module or student record',
    category: 'Power Actions',
  },
  {
    id: 'new-admission',
    keys: ['Ctrl', 'N'],
    altKeys: ['Alt', 'N'],
    label: 'New Admission',
    description: 'Open New Student Admission form and focus Student Name',
    category: 'Power Actions',
    moduleId: 'new-admission',
    focusTarget: 'new-admission-name',
  },
  {
    id: 'fee-search',
    keys: ['Ctrl', 'F'],
    altKeys: ['Alt', 'F'],
    label: 'Fee Search',
    description: 'Open Fee Management and focus Challan / Student search',
    category: 'Power Actions',
    moduleId: 'fee-management',
    focusTarget: 'fee-search',
  },
  {
    id: 'student-search',
    keys: ['Alt', 'S'],
    altKeys: ['Ctrl', 'Shift', 'S'],
    label: 'Student Search',
    description: 'Open Students Database and focus student search bar',
    category: 'Power Actions',
    moduleId: 'students',
    focusTarget: 'student-search',
  },
  {
    id: 'nav-dashboard',
    keys: ['Alt', 'D'],
    label: 'Dashboard',
    description: 'Jump to main school overview dashboard',
    category: 'Module Navigation',
    moduleId: 'dashboard',
  },
  {
    id: 'nav-attendance',
    keys: ['Alt', 'A'],
    label: 'Attendance & QR',
    description: 'Open daily attendance & QR camera scanner',
    category: 'Module Navigation',
    moduleId: 'attendance',
  },
  {
    id: 'nav-challans',
    keys: ['Alt', 'C'],
    label: 'Fee Challans',
    description: 'Open monthly Fee Challans generator',
    category: 'Module Navigation',
    moduleId: 'fee-challans',
    focusTarget: 'fee-search',
  },
  {
    id: 'nav-receipts',
    keys: ['Alt', 'P'],
    label: 'Payment Receipts',
    description: 'View & print official fee payment receipts',
    category: 'Module Navigation',
    moduleId: 'payment-receipts',
    focusTarget: 'fee-search',
  },
  {
    id: 'nav-exams',
    keys: ['Alt', 'E'],
    label: 'Examinations',
    description: 'Open Examinations & Date Sheet management',
    category: 'Module Navigation',
    moduleId: 'examinations',
  },
  {
    id: 'nav-marks',
    keys: ['Alt', 'M'],
    label: 'Marks Entry',
    description: 'Open exam marks entry sheet',
    category: 'Module Navigation',
    moduleId: 'marks-entry',
  },
  {
    id: 'nav-ledger',
    keys: ['Alt', 'L'],
    label: 'Accounts & Ledger',
    description: 'Open school income/expense ledger',
    category: 'Module Navigation',
    moduleId: 'accounts-ledger',
  },
  {
    id: 'nav-reports',
    keys: ['Alt', 'R'],
    label: 'Reports Hub',
    description: 'Open all 12 printable & Excel school reports',
    category: 'Module Navigation',
    moduleId: 'reports-hub',
  },
  {
    id: 'nav-backup',
    keys: ['Alt', 'B'],
    label: 'Backup & Restore',
    description: 'Open database backup & restore center',
    category: 'Module Navigation',
    moduleId: 'backup-restore',
  },
  {
    id: 'toggle-sidebar',
    keys: ['Alt', 'X'],
    label: 'Toggle Sidebar',
    description: 'Collapse or expand desktop navigation sidebar',
    category: 'General',
  },
  {
    id: 'shortcuts-help',
    keys: ['?'],
    label: 'Keyboard Shortcuts Help',
    description: 'Show or hide this keyboard shortcuts reference',
    category: 'General',
  },
];

export function focusShortcutTarget(targetName: string, retries = 6): void {
  const attempt = (remaining: number) => {
    const el = document.querySelector<HTMLElement>(`[data-shortcut-target="${targetName}"]`);
    if (el) {
      el.focus({preventScroll: false});
      if (el instanceof HTMLInputElement && el.type === 'text') {
        el.select();
      }
      return;
    }
    if (remaining > 0) {
      window.setTimeout(() => attempt(remaining - 1), 45);
    }
  };
  window.requestAnimationFrame(() => attempt(retries));
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}
