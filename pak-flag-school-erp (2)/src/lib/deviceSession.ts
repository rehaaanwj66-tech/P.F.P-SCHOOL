import type {UserRole} from '../types/erp';

export interface RememberedAccount {
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  lastSignedInAt: string;
}

const ACCOUNTS_KEY = 'pakflag_remembered_accounts_v1';
const LAST_EMAIL_KEY = 'pakflag_last_signin_email_v1';
const REMEMBER_PREF_KEY = 'pakflag_remember_device_v1';

export function getRememberOnDeviceEnabled(): boolean {
  try {
    const val = localStorage.getItem(REMEMBER_PREF_KEY);
    return val !== '0';
  } catch {
    return true;
  }
}

export function setRememberOnDeviceEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(REMEMBER_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function getLastRememberedEmail(): string {
  try {
    return localStorage.getItem(LAST_EMAIL_KEY) || '';
  } catch {
    return '';
  }
}

export function getRememberedAccounts(): RememberedAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RememberedAccount =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as RememberedAccount).email === 'string' &&
        typeof (item as RememberedAccount).fullName === 'string',
    );
  } catch {
    return [];
  }
}

/**
 * Stores ONLY non-sensitive display metadata (email, name, role, timestamp) on device.
 * Never persists passwords or auth tokens; Firebase Auth indexedDB/localStorage persistence
 * automatically keeps the active session signed in across restarts.
 */
export function rememberDeviceAccount(account: Omit<RememberedAccount, 'lastSignedInAt'>): void {
  if (!getRememberOnDeviceEnabled() || !account.email) return;
  try {
    localStorage.setItem(LAST_EMAIL_KEY, account.email);
    const existing = getRememberedAccounts().filter(
      (a) => a.email.toLowerCase() !== account.email.toLowerCase(),
    );
    const next: RememberedAccount[] = [
      {
        uid: account.uid,
        email: account.email,
        fullName: account.fullName,
        role: account.role,
        lastSignedInAt: new Date().toISOString(),
      },
      ...existing,
    ].slice(0, 5);
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function forgetRememberedAccount(email: string): void {
  try {
    const next = getRememberedAccounts().filter(
      (a) => a.email.toLowerCase() !== email.toLowerCase(),
    );
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
    if (getLastRememberedEmail().toLowerCase() === email.toLowerCase()) {
      localStorage.setItem(LAST_EMAIL_KEY, next[0]?.email || '');
    }
  } catch {
    // ignore
  }
}
