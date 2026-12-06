import {getAuthToken} from './api';
import {auth} from './firebase';

const CACHE_KEY = 'pakflag_custom_app_icon_v1';

interface CachedAppIconBundle {
  signature: string;
  versionHash?: string;
  schoolName: string;
  icon64: string;
  icon180: string;
  icon192: string;
  icon512: string;
  iconMaskable512: string;
}

let lastAppliedSignature = '';
let inflightServerSync: Promise<string | null> | null = null;
let serverVerifiedSignatureThisSession = '';

function computeLogoSignature(logoUrl: string, schoolName: string): string {
  const cleanLogo = logoUrl.trim();
  const cleanName = schoolName.trim();
  const head = cleanLogo.slice(0, 48);
  const tail = cleanLogo.slice(-32);
  return `${cleanName}|${cleanLogo.length}|${head}|${tail}`;
}

function readCachedBundle(): CachedAppIconBundle | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAppIconBundle>;
    if (!parsed.icon192 || !parsed.icon512 || !parsed.icon180 || !parsed.icon64) return null;
    return parsed as CachedAppIconBundle;
  } catch {
    return null;
  }
}

function writeCachedBundle(bundle: CachedAppIconBundle): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(bundle));
  } catch {
    // Quota exceeded or private browsing — still works in memory for this session
  }
}

async function resolveAuthBearerToken(): Promise<string | null> {
  try {
    if (auth.currentUser) {
      const fbToken = await auth.currentUser.getIdToken();
      if (fbToken) return fbToken;
    }
  } catch {
    // fallback to local token
  }
  return getAuthToken();
}

function updateLinkTags(bundle: CachedAppIconBundle, versionHash?: string): void {
  if (typeof document === 'undefined') return;
  const head = document.head;
  if (!head) return;

  const vSuffix = versionHash ? `?v=${encodeURIComponent(versionHash)}` : '';

  // 1. Update browser tab favicon links immediately using crisp PNG data URLs
  const iconLinks = Array.from(
    head.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]'),
  );
  if (iconLinks.length === 0) {
    const link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/png';
    link.sizes = '192x192';
    link.href = bundle.icon192;
    head.appendChild(link);
  } else {
    iconLinks.forEach((lnk, idx) => {
      lnk.type = 'image/png';
      lnk.href = idx === 0 ? bundle.icon192 : bundle.icon64;
    });
  }

  // 2. Update iOS Safari Home Screen icon (HTTP URL when synced on server, data URL fallback)
  let appleLink = head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (!appleLink) {
    appleLink = document.createElement('link');
    appleLink.rel = 'apple-touch-icon';
    head.appendChild(appleLink);
  }
  appleLink.sizes = '180x180';
  appleLink.href = versionHash ? `/api/app-icon/180.png${vSuffix}` : bundle.icon180;

  // 3. Point <link rel="manifest"> to a REAL same-origin HTTPS endpoint (Android WebAPK ignores blob: URLs)
  if (versionHash) {
    let manifestLink = head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!manifestLink) {
      manifestLink = document.createElement('link');
      manifestLink.rel = 'manifest';
      head.appendChild(manifestLink);
    }
    manifestLink.crossOrigin = 'use-credentials';
    manifestLink.href = `/api/app-icon/manifest.webmanifest${vSuffix}`;
  }
}

async function syncBundleToServer(
  bundle: CachedAppIconBundle,
  forceSync = false,
): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  const runSync = async (): Promise<string | null> => {
    try {
      // Check current server icon status first so we avoid redundant uploads
      if (!forceSync) {
        const statusResp = await fetch('/api/app-icon/status', {
          credentials: 'include',
          cache: 'no-store',
        });
        if (statusResp.ok) {
          const status = (await statusResp.json()) as {
            hasCustomIcon?: boolean;
            signature?: string;
            versionHash?: string;
          };
          if (status.hasCustomIcon && status.signature === bundle.signature && status.versionHash) {
            serverVerifiedSignatureThisSession = bundle.signature;
            return status.versionHash;
          }
        }
      }

      const bearer = await resolveAuthBearerToken();
      if (!bearer) return bundle.versionHash || null;

      const syncResp = await fetch('/api/app-icon/sync', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearer}`,
        },
        body: JSON.stringify({
          signature: bundle.signature,
          schoolName: bundle.schoolName,
          icon64: bundle.icon64,
          icon180: bundle.icon180,
          icon192: bundle.icon192,
          icon512: bundle.icon512,
          iconMaskable512: bundle.iconMaskable512,
        }),
      });
      if (!syncResp.ok) {
        return bundle.versionHash || null;
      }
      const resData = (await syncResp.json()) as {ok?: boolean; versionHash?: string};
      if (resData.versionHash) {
        serverVerifiedSignatureThisSession = bundle.signature;
      }
      return resData.versionHash || null;
    } catch {
      return bundle.versionHash || null;
    }
  };

  if (inflightServerSync) {
    await inflightServerSync;
  }
  inflightServerSync = runSync();
  try {
    return await inflightServerSync;
  } finally {
    inflightServerSync = null;
  }
}

export function clearCachedDynamicAppIcon(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(CACHE_KEY);
    } catch {
      // ignore
    }
  }
  lastAppliedSignature = '';
  serverVerifiedSignatureThisSession = '';
  if (typeof document !== 'undefined' && document.head) {
    const head = document.head;
    head
      .querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]')
      .forEach((lnk) => {
        lnk.type = 'image/png';
        lnk.href = '/pwa-192x192.png';
      });
    const appleLink = head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleLink) appleLink.href = '/apple-touch-icon.png';
    const manifestLink = head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.crossOrigin = 'use-credentials';
      manifestLink.href = '/manifest.webmanifest';
    }
  }
  void resolveAuthBearerToken().then((bearer) => {
    if (!bearer) return;
    void fetch('/api/app-icon/reset', {
      method: 'POST',
      credentials: 'include',
      headers: {Authorization: `Bearer ${bearer}`},
    }).catch(() => {});
  });
}

export function getCachedAppIconUrl(): string {
  const cached = readCachedBundle();
  return cached?.icon192 || '/school-logo.png';
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load logo image'));
    img.src = src;
  });
}

function renderSquareLogoPng(
  img: HTMLImageElement,
  size: number,
  paddingFraction: number,
  bgHex = '#FFFFFF',
): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, size, size);

  const pad = Math.round(size * paddingFraction);
  const avail = size - pad * 2;
  const srcW = img.naturalWidth || img.width || avail;
  const srcH = img.naturalHeight || img.height || avail;
  const scale = Math.min(avail / srcW, avail / srcH);
  const drawW = Math.max(1, Math.round(srcW * scale));
  const drawH = Math.max(1, Math.round(srcH * scale));
  const dx = Math.round((size - drawW) / 2);
  const dy = Math.round((size - drawH) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, dx, dy, drawW, drawH);

  return canvas.toDataURL('image/png');
}

/**
 * Synchronously restores any previously generated custom logo app icon on startup
 * before React renders, so browser tabs & manifest links never flash the generic icon.
 */
export function restoreCachedDynamicAppIcon(): void {
  const cached = readCachedBundle();
  if (!cached) return;
  lastAppliedSignature = cached.signature;
  updateLinkTags(cached, cached.versionHash);
}

/**
 * Converts the school's uploaded custom logo (settings.logoDataUrl) into crisp
 * 64px/180px/192px/512px PNG icons, syncs them to the server's HTTPS manifest
 * (required for Android Chrome PWA / WebAPK install icons), and updates <head>.
 */
export async function applyDynamicAppIcon(
  logoDataUrl: string | undefined,
  schoolName = 'PAK FLAG SCHOOL ERP',
  options?: {forceSync?: boolean},
): Promise<string | null> {
  const cleanLogo = (logoDataUrl || '').trim();
  const isCustomLogo = cleanLogo.startsWith('data:image/');

  if (!isCustomLogo) {
    return null;
  }

  const signature = computeLogoSignature(cleanLogo, schoolName);
  const cached = readCachedBundle();

  if (
    !options?.forceSync &&
    signature === lastAppliedSignature &&
    cached?.versionHash &&
    serverVerifiedSignatureThisSession === signature
  ) {
    return cached.icon192;
  }

  let bundle: CachedAppIconBundle | null =
    cached && cached.signature === signature ? cached : null;

  if (!bundle) {
    try {
      const img = await loadImg(cleanLogo);
      const icon64 = renderSquareLogoPng(img, 64, 0.06, '#FFFFFF');
      const icon180 = renderSquareLogoPng(img, 180, 0.08, '#FFFFFF');
      const icon192 = renderSquareLogoPng(img, 192, 0.08, '#FFFFFF');
      const icon512 = renderSquareLogoPng(img, 512, 0.08, '#FFFFFF');
      const iconMaskable512 = renderSquareLogoPng(img, 512, 0.16, '#FFFFFF');

      if (!icon192 || !icon512) return null;

      bundle = {
        signature,
        schoolName: schoolName.trim() || 'PAK FLAG SCHOOL ERP',
        icon64,
        icon180,
        icon192,
        icon512,
        iconMaskable512,
      };
    } catch {
      return null;
    }
  }

  writeCachedBundle(bundle);
  lastAppliedSignature = signature;
  updateLinkTags(bundle, bundle.versionHash);

  const serverVersionHash = await syncBundleToServer(bundle, Boolean(options?.forceSync));
  if (serverVersionHash) {
    bundle.versionHash = serverVersionHash;
    writeCachedBundle(bundle);
    updateLinkTags(bundle, serverVersionHash);
  }

  return bundle.icon192;
}

export async function generateCustomAppIconPng(
  logoDataUrl: string,
  size = 512,
): Promise<string> {
  const src = logoDataUrl && logoDataUrl.startsWith('data:image/') ? logoDataUrl : '/school-logo.png';
  const img = await loadImg(src);
  return renderSquareLogoPng(img, size, 0.08, '#FFFFFF');
}
