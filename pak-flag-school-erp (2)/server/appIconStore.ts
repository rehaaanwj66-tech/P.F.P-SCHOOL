import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {Request} from 'express';
import {verifyToken} from './auth';

const DATA_DIR = process.env.ERP_DATA_DIR
  ? path.resolve(process.env.ERP_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
const ICON_STORE_FILE = path.join(DATA_DIR, 'custom-app-icons.json');

export interface CustomAppIconRecord {
  versionHash: string;
  signature: string;
  schoolName: string;
  updatedAt: string;
  icon64Base64: string;
  icon180Base64: string;
  icon192Base64: string;
  icon512Base64: string;
  iconMaskable512Base64: string;
}

export type AppIconVariant = '64.png' | '180.png' | '192.png' | '512.png' | 'maskable-512.png';

let cachedRecord: CustomAppIconRecord | null | undefined;
let cachedFirebaseApiKey: string | null = null;
const verifiedFirebaseTokenCache = new Map<string, {uid: string; expiresAt: number}>();

function getFirebaseWebApiKey(): string {
  if (cachedFirebaseApiKey !== null) return cachedFirebaseApiKey;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {apiKey?: string};
      cachedFirebaseApiKey = String(parsed.apiKey || '').trim();
      return cachedFirebaseApiKey;
    }
  } catch {
    // ignore missing config
  }
  cachedFirebaseApiKey = '';
  return '';
}

export async function isAuthorizedAppIconActor(req: Request): Promise<boolean> {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return false;

  // 1. Check local SQLite JWT if present
  const localJwtUser = verifyToken(token);
  if (localJwtUser && (localJwtUser.role === 'admin' || localJwtUser.role === 'teacher')) {
    return true;
  }

  // 2. Verify Firebase ID Token via Google Identity Toolkit
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const cached = verifiedFirebaseTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > Date.now()) {
    return true;
  }

  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) return false;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken: token}),
      },
    );
    if (!resp.ok) return false;
    const data = (await resp.json()) as {
      users?: Array<{localId?: string; emailVerified?: boolean; disabled?: boolean}>;
    };
    const user = data.users?.[0];
    if (!user?.localId || user.disabled || !user.emailVerified) {
      return false;
    }
    verifiedFirebaseTokenCache.set(tokenHash, {
      uid: user.localId,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    if (verifiedFirebaseTokenCache.size > 200) {
      const firstKey = verifiedFirebaseTokenCache.keys().next().value;
      if (firstKey) verifiedFirebaseTokenCache.delete(firstKey);
    }
    return true;
  } catch {
    return false;
  }
}

export function readCustomAppIconStore(): CustomAppIconRecord | null {
  if (cachedRecord !== undefined) return cachedRecord;
  try {
    if (!fs.existsSync(ICON_STORE_FILE)) {
      cachedRecord = null;
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(ICON_STORE_FILE, 'utf8')) as Partial<CustomAppIconRecord>;
    if (
      !parsed.versionHash ||
      !parsed.icon192Base64 ||
      !parsed.icon512Base64 ||
      !parsed.iconMaskable512Base64 ||
      !parsed.icon180Base64 ||
      !parsed.icon64Base64
    ) {
      cachedRecord = null;
      return null;
    }
    cachedRecord = parsed as CustomAppIconRecord;
    return cachedRecord;
  } catch {
    cachedRecord = null;
    return null;
  }
}

function extractPngBase64(dataUrl: unknown): string | null {
  if (typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  const prefix = 'data:image/png;base64,';
  if (!trimmed.startsWith(prefix)) return null;
  const b64 = trimmed.slice(prefix.length).replace(/\s+/g, '');
  if (!b64 || b64.length > 2_000_000 || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
    return null;
  }
  return b64;
}

export function saveCustomAppIconStore(input: {
  signature?: unknown;
  schoolName?: unknown;
  icon64?: unknown;
  icon180?: unknown;
  icon192?: unknown;
  icon512?: unknown;
  iconMaskable512?: unknown;
}): CustomAppIconRecord | null {
  const icon64Base64 = extractPngBase64(input.icon64);
  const icon180Base64 = extractPngBase64(input.icon180);
  const icon192Base64 = extractPngBase64(input.icon192);
  const icon512Base64 = extractPngBase64(input.icon512);
  const iconMaskable512Base64 = extractPngBase64(input.iconMaskable512);

  if (!icon64Base64 || !icon180Base64 || !icon192Base64 || !icon512Base64 || !iconMaskable512Base64) {
    return null;
  }

  const schoolName = String(input.schoolName || 'PAK FLAG SCHOOL ERP').trim().slice(0, 120) || 'PAK FLAG SCHOOL ERP';
  const signature = String(input.signature || '').trim().slice(0, 300);
  const versionHash = crypto
    .createHash('sha256')
    .update(icon192Base64)
    .update('|')
    .update(schoolName)
    .digest('hex')
    .slice(0, 12);

  const record: CustomAppIconRecord = {
    versionHash,
    signature: signature || versionHash,
    schoolName,
    updatedAt: new Date().toISOString(),
    icon64Base64,
    icon180Base64,
    icon192Base64,
    icon512Base64,
    iconMaskable512Base64,
  };

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  fs.writeFileSync(ICON_STORE_FILE, JSON.stringify(record));
  cachedRecord = record;
  return record;
}

export function clearCustomAppIconStore(): void {
  cachedRecord = null;
  try {
    if (fs.existsSync(ICON_STORE_FILE)) {
      fs.unlinkSync(ICON_STORE_FILE);
    }
  } catch {
    // ignore
  }
}

export function getCustomIconPngBuffer(variant: AppIconVariant): {buffer: Buffer; versionHash: string} | null {
  const store = readCustomAppIconStore();
  if (!store) return null;

  let b64 = '';
  switch (variant) {
    case '64.png':
      b64 = store.icon64Base64;
      break;
    case '180.png':
      b64 = store.icon180Base64;
      break;
    case '192.png':
      b64 = store.icon192Base64;
      break;
    case '512.png':
      b64 = store.icon512Base64;
      break;
    case 'maskable-512.png':
      b64 = store.iconMaskable512Base64;
      break;
  }
  if (!b64) return null;
  return {buffer: Buffer.from(b64, 'base64'), versionHash: store.versionHash};
}

export function buildDynamicWebManifest(store: CustomAppIconRecord | null) {
  const schoolName = store?.schoolName?.trim() || 'PAK FLAG SCHOOL ERP';
  const shortName = schoolName.length <= 12 ? schoolName : 'PakFlag ERP';
  const v = store?.versionHash ? `?v=${encodeURIComponent(store.versionHash)}` : '';
  const hasCustom = Boolean(store);

  return {
    id: '/',
    name: schoolName,
    short_name: shortName,
    description: `Official School Management ERP for ${schoolName}.`,
    theme_color: '#0B1F3A',
    background_color: hasCustom ? '#FFFFFF' : '#0B1F3A',
    display: 'standalone',
    start_url: '/',
    scope: '/',
    icons: [
      {
        src: hasCustom ? `/api/app-icon/192.png${v}` : '/pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: hasCustom ? `/api/app-icon/512.png${v}` : '/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: hasCustom ? `/api/app-icon/maskable-512.png${v}` : '/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
