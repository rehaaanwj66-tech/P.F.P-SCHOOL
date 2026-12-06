import type {FullBackupData, SyncConflictItem} from '../types/erp';

const DB_NAME = 'pakflag_erp_offline';
const DB_VERSION = 2;
const STORE_STATE = 'erp_state';
const STORE_QUEUE = 'sync_queue';
const STORE_CONFLICTS = 'sync_conflicts';

export interface QueuedMutation {
  id?: number;
  method: string;
  url: string;
  body: unknown;
  label?: string;
  createdAt: string;
  lastError?: string;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE, {keyPath: 'key'});
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, {keyPath: 'id', autoIncrement: true});
      }
      if (!db.objectStoreNames.contains(STORE_CONFLICTS)) {
        db.createObjectStore(STORE_CONFLICTS, {keyPath: 'id'});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheErpState(data: FullBackupData): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, 'readwrite');
      tx.objectStore(STORE_STATE).put({key: 'bootstrap', data, savedAt: new Date().toISOString()});
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // IndexedDB unavailable in private sandboxed modes
  }
}

export async function loadCachedErpState(): Promise<FullBackupData | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise<FullBackupData | null>((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, 'readonly');
      const req = tx.objectStore(STORE_STATE).get('bootstrap');
      req.onsuccess = () => {
        const val = req.result as {data?: FullBackupData} | undefined;
        resolve(val?.data ?? null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function enqueueOfflineMutation(mutation: Omit<QueuedMutation, 'id'>): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).add(mutation);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getQueuedMutations(): Promise<QueuedMutation[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise<QueuedMutation[]>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve((req.result as QueuedMutation[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeQueuedMutation(id: number): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function addSyncConflict(conflict: SyncConflictItem): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CONFLICTS, 'readwrite');
      tx.objectStore(STORE_CONFLICTS).put(conflict);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function getSyncConflicts(): Promise<SyncConflictItem[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise<SyncConflictItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_CONFLICTS, 'readonly');
      const req = tx.objectStore(STORE_CONFLICTS).getAll();
      req.onsuccess = () => resolve((req.result as SyncConflictItem[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeSyncConflict(id: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CONFLICTS, 'readwrite');
      tx.objectStore(STORE_CONFLICTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
