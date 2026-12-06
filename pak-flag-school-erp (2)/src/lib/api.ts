import {
  addSyncConflict,
  cacheErpState,
  enqueueOfflineMutation,
  getQueuedMutations,
  getSyncConflicts,
  loadCachedErpState,
  removeQueuedMutation,
  removeSyncConflict,
} from './offlineDb';
import {auth, mapFriendlyErrorMessage} from './firebase';
import {handleFirestoreApiRequest} from './firestoreErp';
import type {AuthUser, FullBackupData, SyncConflictItem, SyncStateStatus} from '../types/erp';

let inMemoryAuthToken: string | null = null;
let currentErpAuthUser: AuthUser | null = null;
let demoModeActive = false;

export interface SyncSnapshot {
  status: SyncStateStatus;
  pendingCount: number;
  conflictCount: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

let currentSyncSnapshot: SyncSnapshot = {
  status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online',
  pendingCount: 0,
  conflictCount: 0,
  lastSyncAt: null,
  lastError: null,
};

const syncListeners = new Set<(snap: SyncSnapshot) => void>();

function notifySyncListeners(patch: Partial<SyncSnapshot>) {
  currentSyncSnapshot = {...currentSyncSnapshot, ...patch};
  for (const listener of syncListeners) {
    listener(currentSyncSnapshot);
  }
}

export async function refreshSyncSnapshot(): Promise<SyncSnapshot> {
  const [queue, conflicts] = await Promise.all([getQueuedMutations(), getSyncConflicts()]);
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  let status: SyncStateStatus = currentSyncSnapshot.status;
  if (!online) {
    status = queue.length > 0 ? 'saved-local' : 'offline';
  } else if (queue.length > 0 && status !== 'syncing' && status !== 'sync-failed') {
    status = 'waiting-sync';
  } else if (queue.length === 0 && conflicts.length === 0 && status !== 'syncing') {
    status = 'sync-complete';
  }
  notifySyncListeners({
    status,
    pendingCount: queue.length,
    conflictCount: conflicts.length,
  });
  return currentSyncSnapshot;
}

export function subscribeSyncStatus(listener: (snap: SyncSnapshot) => void): () => void {
  syncListeners.add(listener);
  listener(currentSyncSnapshot);
  void refreshSyncSnapshot();
  return () => syncListeners.delete(listener);
}

export function getSyncSnapshot(): SyncSnapshot {
  return currentSyncSnapshot;
}

export function setAuthToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setCurrentErpAuthUser(user: AuthUser | null) {
  currentErpAuthUser = user;
}

export function setDemoMode(enabled: boolean) {
  demoModeActive = enabled;
}

export function isDemoMode(): boolean {
  return demoModeActive;
}

export function buildDemoBootstrapData(): FullBackupData {
  const today = new Date().toISOString().slice(0, 10);
  const monthKey = today.slice(0, 7);
  const now = new Date().toISOString();
  return {
    version: '1.1.0-demo',
    exportedAt: now,
    schoolName: 'PAK FLAG PUBLIC SCHOOL SALEEM KHEL MIANWALI (DEMO PREVIEW)',
    settings: {
      id: 1,
      schoolName: 'PAK FLAG PUBLIC SCHOOL SALEEM KHEL MIANWALI',
      principalName: 'Rehan Khan',
      campusPhone: '+92 308 2036600',
      address: 'Saleem Khel, Tehsil & District Mianwali, Punjab, Pakistan',
      academicSession: '2026-2027',
      currency: 'PKR',
      timezone: 'Asia/Karachi',
      language: 'en',
      theme: 'light',
      logoDataUrl: '/school-logo.png',
      classes: ['Playgroup', 'Nursery', 'Prep', 'Class 1', 'Class 2', 'Class 5', 'Class 9', 'Class 10'],
      classCapacities: {Playgroup: 100, Nursery: 100, Prep: 100, 'Class 1': 100, 'Class 2': 100, 'Class 5': 100, 'Class 9': 100, 'Class 10': 100},
      disabledClasses: [],
      sections: ['A', 'B'],
      subjects: ['English', 'Urdu', 'Mathematics', 'Islamiat', 'Translation of Holy Quran', 'Physics', 'Computer Science'],
      feeStructure: {
        'Class 5': {monthlyFee: 3000, admissionFee: 4000, examFee: 1500, annualFee: 3500},
        'Class 9': {monthlyFee: 4500, admissionFee: 5500, examFee: 2000, annualFee: 4500},
      },
      lateFeePerDay: 20,
      autoGenerateMonthlyFees: false,
      schoolStartTime: '08:00',
      lateAfterTime: '08:15',
      schoolEndTime: '13:30',
      passingPercentage: 33,
      gradingRules: [
        {grade: 'A+', minPercentage: 90, remarks: 'Outstanding', pass: true},
        {grade: 'A', minPercentage: 80, remarks: 'Excellent', pass: true},
        {grade: 'B', minPercentage: 70, remarks: 'Very Good', pass: true},
        {grade: 'C', minPercentage: 60, remarks: 'Good', pass: true},
        {grade: 'D', minPercentage: 50, remarks: 'Satisfactory', pass: true},
        {grade: 'E', minPercentage: 33, remarks: 'Pass', pass: true},
        {grade: 'F', minPercentage: 0, remarks: 'Needs Improvement', pass: false},
      ],
      templates: {
        resultCardHeader: 'Official Academic Progress Report',
        resultCardFooter: 'Demo Sandbox Preview Only.',
        idCardBackInstructions: 'If found, return to Pak Flag Public School Saleem Khel Mianwali.',
        rollSlipInstructions: 'Bring Roll Slip daily.',
        feeReceiptFooter: 'Demo Sandbox Receipt.',
        certificateFooter: 'Demo Sandbox Certificate.',
        showWatermark: true,
      },
      smsTemplates: {
        absentEn: 'Demo absent SMS for {studentName}.',
        absentUr: 'ڈیمو غیر حاضری پیغام {studentName}',
        feeReminderEn: 'Demo fee reminder PKR {amount}.',
        feeReminderUr: 'ڈیمو فیس یاددہانی',
        resultPublishedEn: 'Demo result {obtained}/{total}.',
      },
      smsGatewayUrl: '',
      updatedAt: now,
    },
    students: [
      {
        id: 1,
        studentUid: 'DEMO-0001',
        admissionNo: 'D-101',
        rollNumber: '901',
        name: 'Hamza Khan (Demo)',
        fatherName: 'Sherbaz Khan',
        motherName: 'Rubina Bibi',
        dob: '2011-05-14',
        gender: 'Male',
        photoDataUrl: '',
        className: 'Class 9',
        section: 'A',
        admissionDate: '2026-04-01',
        fatherMobile: '+92 300 4120091',
        motherMobile: '',
        whatsappNumber: '+92 300 4120091',
        address: 'Saleem Khel, Mianwali',
        previousSchool: '',
        monthlyFee: 4500,
        admissionFee: 5500,
        discount: 0,
        scholarship: 0,
        emergencyContact: '+92 300 4120091',
        status: 'Active',
        createdAt: now,
        updatedAt: now,
      },
    ],
    attendance: [{id: 1, studentId: 1, date: today, status: 'Present', checkInTime: '08:05', source: 'manual', remarks: '', smsSent: 0, createdAt: now}],
    feeChallans: [
      {
        id: 1,
        challanNo: `DEMO-${monthKey.replace('-', '')}-001`,
        studentId: 1,
        monthKey,
        dueDate: `${monthKey}-10`,
        tuitionFee: 4500,
        admissionFee: 0,
        examFee: 0,
        annualFee: 0,
        otherCharges: 0,
        previousBalance: 0,
        discount: 0,
        scholarship: 0,
        totalAmount: 4500,
        paidAmount: 0,
        balanceAmount: 4500,
        status: 'Unpaid',
        createdAt: now,
        updatedAt: now,
      },
    ],
    feePayments: [],
    staff: [
      {
        id: 1,
        staffUid: 'DEMO-STF-001',
        name: 'Muhammad Tariq (Demo)',
        fatherName: 'Haji Abdullah',
        address: 'Saleem Khel, Mianwali',
        photoDataUrl: '',
        mobile: '+92 301 5541201',
        qualification: 'M.Sc Mathematics',
        designation: 'Senior Teacher',
        subjects: ['Mathematics'],
        assignedClasses: ['Class 9'],
        joiningDate: '2024-01-01',
        salary: 45000,
        status: 'Active',
        createdAt: now,
      },
    ],
    staffAttendance: [],
    staffSalaries: [],
    exams: [
      {
        id: 1,
        name: 'Demo Mid-Term Exam',
        academicSession: '2026-2027',
        className: 'Class 9',
        section: 'A',
        startDate: '2026-12-07',
        endDate: '2026-12-12',
        timings: '09:00 AM - 12:00 PM',
        totalMarksDefault: 100,
        notes: 'Demo sandbox preview instructions.',
        timetable: [
          {subject: 'English', examDate: '2026-12-07', startTime: '09:00', endTime: '12:00', totalMarks: 100},
          {subject: 'Translation of Holy Quran', examDate: '2026-12-09', startTime: '09:00', endTime: '11:00', totalMarks: 50},
        ],
        createdAt: now,
      },
    ],
    examMarks: [
      {id: 1, examId: 1, studentId: 1, subject: 'English', totalMarks: 100, obtainedMarks: 88, remarks: '', updatedAt: now},
      {id: 2, examId: 1, studentId: 1, subject: 'Translation of Holy Quran', totalMarks: 50, obtainedMarks: 47, remarks: '', updatedAt: now},
    ],
    certificates: [],
    timetable: [],
    homework: [],
    smsLogs: [],
    ledgerEntries: [],
    calendarEvents: [],
    auditLogs: [],
  };
}

function describeMutation(method: string, url: string): string {
  return `${method} ${url.replace(/^\/api\//, '')}`;
}

export async function apiRequest<T = unknown>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();

  if (demoModeActive) {
    if (method === 'GET' && url === '/api/bootstrap') {
      return buildDemoBootstrapData() as unknown as T;
    }
    if (method !== 'GET' && url.startsWith('/api/')) {
      throw new Error('Demo Sandbox is preview-only. Sign in with Firebase Auth to save records.');
    }
  }

  if (url.startsWith('/api/') && auth.currentUser && currentErpAuthUser) {
    try {
      const result = await handleFirestoreApiRequest<T>(url, options, currentErpAuthUser);
      if (method !== 'GET') {
        notifySyncListeners({lastSyncAt: new Date().toISOString(), lastError: null});
        void refreshSyncSnapshot();
      }
      return result;
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isNetworkFailure =
        !navigator.onLine || /offline|unavailable|network/i.test(rawMsg);

      if (isNetworkFailure) {
        if (method === 'GET' && url === '/api/bootstrap') {
          const cached = await loadCachedErpState();
          if (cached) {
            notifySyncListeners({status: 'saved-local'});
            return cached as unknown as T;
          }
        }
        if (method !== 'GET') {
          await enqueueOfflineMutation({
            method,
            url,
            body: options.body ? JSON.parse(String(options.body)) : undefined,
            label: describeMutation(method, url),
            createdAt: new Date().toISOString(),
          });
          await refreshSyncSnapshot();
          return {ok: true, queuedOffline: true} as unknown as T;
        }
      }

      const typed = err as Error & {conflict?: boolean; status?: number};
      const friendly = new Error(mapFriendlyErrorMessage(err)) as Error & {
        conflict?: boolean;
        status?: number;
      };
      friendly.conflict = typed.conflict;
      friendly.status = typed.status;
      throw friendly;
    }
  }

  throw new Error('Please sign in with Firebase Authentication first.');
}

export async function syncOfflineQueue(): Promise<{synced: number; conflicts: number}> {
  if (demoModeActive || !navigator.onLine || !auth.currentUser || !currentErpAuthUser) {
    await refreshSyncSnapshot();
    return {synced: 0, conflicts: 0};
  }
  const queued = await getQueuedMutations();
  if (queued.length === 0) {
    await refreshSyncSnapshot();
    return {synced: 0, conflicts: 0};
  }

  notifySyncListeners({status: 'syncing', lastError: null});
  let synced = 0;
  let conflicts = 0;

  for (const item of queued) {
    try {
      await apiRequest(item.url, {
        method: item.method,
        body: item.body !== undefined ? JSON.stringify(item.body) : undefined,
      });
      if (item.id !== undefined) {
        await removeQueuedMutation(item.id);
      }
      synced += 1;
    } catch (err) {
      const typed = err as Error & {conflict?: boolean; status?: number};
      if (typed.conflict || typed.status === 409) {
        const conflictItem: SyncConflictItem = {
          id: `conflict-${Date.now()}-${item.id || Math.random().toString(36).slice(2, 6)}`,
          label: item.label || describeMutation(item.method, item.url),
          method: item.method,
          url: item.url,
          reason: typed.message || 'Cloud Firestore record changed since offline edit.',
          body: item.body,
          createdAt: item.createdAt,
        };
        await addSyncConflict(conflictItem);
        if (item.id !== undefined) {
          await removeQueuedMutation(item.id);
        }
        conflicts += 1;
      } else {
        notifySyncListeners({
          status: 'sync-failed',
          lastError: typed.message || 'Sync failed — your data is safe and will retry automatically.',
        });
        await refreshSyncSnapshot();
        return {synced, conflicts};
      }
    }
  }

  notifySyncListeners({
    status: conflicts > 0 ? 'sync-failed' : 'sync-complete',
    lastSyncAt: new Date().toISOString(),
    lastError: conflicts > 0 ? `${conflicts} conflict(s) require admin review.` : null,
  });
  await refreshSyncSnapshot();
  return {synced, conflicts};
}

export async function resolveConflictForceOverwrite(conflict: SyncConflictItem): Promise<void> {
  const payload =
    conflict.body && typeof conflict.body === 'object'
      ? {...(conflict.body as Record<string, unknown>), forceOverwrite: true}
      : conflict.body;
  await apiRequest(conflict.url, {
    method: conflict.method,
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
  });
  await removeSyncConflict(conflict.id);
  await refreshSyncSnapshot();
}

export async function discardSyncConflict(conflictId: string): Promise<void> {
  await removeSyncConflict(conflictId);
  await refreshSyncSnapshot();
}

export async function saveBootstrapCache(data: FullBackupData): Promise<void> {
  if (demoModeActive) return;
  await cacheErpState(data);
}

