import {getCachedAppIconUrl} from './dynamicAppIcon';

const SOUND_PREF_KEY = 'pakflag_notif_sound_enabled_v1';
const SEEN_NOTICES_KEY = 'pakflag_seen_notice_ids_v1';

interface SeenScopeState {
  initialized: boolean;
  ids: string[];
  updatedAt: string;
}

type SoundPrefListener = (enabled: boolean) => void;
const prefListeners = new Set<SoundPrefListener>();

let sharedAudioCtx: AudioContext | null = null;
let gestureUnlockerAttached = false;

function getAudioContextClass(): (typeof AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

function ensureAudioContext(): AudioContext | null {
  const Ctx = getAudioContextClass();
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function installNotificationAudioUnlocker(): void {
  if (typeof window === 'undefined' || gestureUnlockerAttached) return;
  gestureUnlockerAttached = true;

  const unlock = () => {
    const ctx = ensureAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };

  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}

installNotificationAudioUnlocker();

export function getNotificationSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_PREF_KEY);
    if (raw === null) return true;
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }
  for (const listener of prefListeners) {
    try {
      listener(enabled);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeNotificationSoundPreference(listener: SoundPrefListener): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'sine',
): void {
  const startAt = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(peakGain, startAt + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + durationSec + 0.03);
}

async function triggerNativeOrBrowserNotification(title?: string, body?: string): Promise<void> {
  if (typeof window === 'undefined' || !title) return;

  // 1. Android APK Capacitor LocalNotifications bridge (dynamic, optional plugin)
  try {
    const cap = (window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        Plugins?: {
          LocalNotifications?: {
            checkPermissions?: () => Promise<{display?: string}>;
            requestPermissions?: () => Promise<{display?: string}>;
            schedule?: (opts: {
              notifications: Array<{
                id: number;
                title: string;
                body: string;
                schedule?: {at: Date};
              }>;
            }) => Promise<unknown>;
          };
        };
      };
    }).Capacitor;

    const localNotifs = cap?.Plugins?.LocalNotifications;
    if (localNotifs?.schedule) {
      let granted = true;
      if (localNotifs.checkPermissions) {
        const status = await localNotifs.checkPermissions();
        if (status?.display !== 'granted' && localNotifs.requestPermissions) {
          const req = await localNotifs.requestPermissions();
          granted = req?.display === 'granted';
        }
      }
      if (granted) {
        await localNotifs.schedule({
          notifications: [
            {
              id: Math.floor((Date.now() % 2000000000) + 1),
              title,
              body: body || 'New notice published by Pak Flag Public School.',
              schedule: {at: new Date(Date.now() + 250)},
            },
          ],
        });
      }
    }
  } catch {
    // Native plugin optional — silently fall through
  }

  // 2. Web Notification fallback when already permitted
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(title, {
        body: body || 'Pak Flag Public School Notice',
        icon: getCachedAppIconUrl(),
      });
    }
  } catch {
    // ignore browser notification restrictions
  }
}

export interface PlayNotificationRingOptions {
  title?: string;
  body?: string;
  forceTest?: boolean;
  triggerDeviceNotification?: boolean;
}

/**
 * Plays a pleasant multi-note school bell/notification chime using Web Audio API,
 * plus optional Android Capacitor LocalNotification & gentle vibration.
 * Never throws on browser autoplay blocks or missing audio hardware.
 */
export async function playNotificationRing(
  options: PlayNotificationRingOptions = {},
): Promise<boolean> {
  const {title, body, forceTest = false, triggerDeviceNotification = false} = options;
  if (!forceTest && !getNotificationSoundEnabled()) {
    return false;
  }

  if (triggerDeviceNotification && title) {
    void triggerNativeOrBrowserNotification(title, body);
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([120, 60, 140]);
    }
  } catch {
    // ignore vibration unsupported errors
  }

  try {
    const ctx = ensureAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') {
      return false;
    }

    // Pleasant ascending school chime (D5 -> F#5 -> A5 -> D6 with soft harmonic tail)
    scheduleTone(ctx, 587.33, 0.0, 0.24, 0.16, 'triangle');
    scheduleTone(ctx, 739.99, 0.14, 0.26, 0.18, 'triangle');
    scheduleTone(ctx, 880.0, 0.28, 0.34, 0.18, 'sine');
    scheduleTone(ctx, 1174.66, 0.44, 0.55, 0.14, 'sine');
    return true;
  } catch {
    return false;
  }
}

function readSeenStore(): Record<string, SeenScopeState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SEEN_NOTICES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SeenScopeState>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSeenStore(store: Record<string, SeenScopeState>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEEN_NOTICES_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota failures
  }
}

/**
 * Tracks seen notice/notification IDs per scope in localStorage so normal re-renders never spam rings.
 * Only rings when genuinely new IDs appear after baseline initialization.
 */
export async function detectAndRingNewNotices(
  scopeKey: string,
  noticeIds: Array<string | number>,
  latestNotice?: {title?: string; body?: string},
): Promise<{newCount: number; ringed: boolean}> {
  const normalizedIds = Array.from(
    new Set(noticeIds.map((id) => String(id).trim()).filter(Boolean)),
  ).slice(0, 200);

  const store = readSeenStore();
  const prev = store[scopeKey];

  if (!prev || !prev.initialized) {
    store[scopeKey] = {
      initialized: true,
      ids: normalizedIds,
      updatedAt: new Date().toISOString(),
    };
    writeSeenStore(store);
    return {newCount: 0, ringed: false};
  }

  const prevSet = new Set(prev.ids);
  const newIds = normalizedIds.filter((id) => !prevSet.has(id));

  if (newIds.length === 0) {
    return {newCount: 0, ringed: false};
  }

  const mergedIds = Array.from(new Set([...newIds, ...prev.ids])).slice(0, 200);
  store[scopeKey] = {
    initialized: true,
    ids: mergedIds,
    updatedAt: new Date().toISOString(),
  };
  writeSeenStore(store);

  const ringed = await playNotificationRing({
    title: latestNotice?.title || 'New School Notice — Pak Flag Public School',
    body: latestNotice?.body || `${newIds.length} new notice(s) posted.`,
    triggerDeviceNotification: true,
  });

  return {newCount: newIds.length, ringed};
}
