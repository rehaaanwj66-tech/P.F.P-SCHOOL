import type {User as FirebaseUser} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import JSZip from 'jszip';
import type {
  AttendanceRecord,
  AuditLog,
  AuthUser,
  CalendarEvent,
  CertificateRecord,
  Exam,
  ExamMark,
  FeeChallan,
  FeePayment,
  FullBackupData,
  HomeworkItem,
  LedgerEntry,
  SchoolSettings,
  SmsLog,
  StaffAttendanceRecord,
  StaffMember,
  StaffSalary,
  Student,
  TimetableSlot,
  UserAccountRow,
  UserRole,
} from '../types/erp';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  createSecondaryAuthAccount,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {buildPublicParentPortalDoc, normalizeStudentUidKey} from './parentPortalService';

export interface AppControlStatusState {
  exists: boolean;
  isLocked: boolean;
  isExpired: boolean;
  trialExpiresAt: string | null;
  reason: string;
}

type StoredRecord<T> = T & {
  authorizedUids?: string[];
  createdByUid?: string;
};

const ERP_COLLECTION_NAMES = [
  'students',
  'attendance',
  'feeChallans',
  'feePayments',
  'staff',
  'staffAttendance',
  'staffSalaries',
  'exams',
  'examMarks',
  'certificates',
  'timetable',
  'homework',
  'smsLogs',
  'ledgerEntries',
  'calendarEvents',
  'auditLogs',
] as const;

export function getDefaultSchoolSettings(): SchoolSettings {
  return {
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
    logoDataUrl: '',
    classes: [
      'Playgroup',
      'Nursery',
      'Prep',
      'Class 1',
      'Class 2',
      'Class 3',
      'Class 4',
      'Class 5',
      'Class 6',
      'Class 7',
      'Class 8',
      'Class 9',
      'Class 10',
    ],
    classCapacities: {
      Playgroup: 100,
      Nursery: 100,
      Prep: 100,
      'Class 1': 100,
      'Class 2': 100,
      'Class 3': 100,
      'Class 4': 100,
      'Class 5': 100,
      'Class 6': 100,
      'Class 7': 100,
      'Class 8': 100,
      'Class 9': 100,
      'Class 10': 100,
    },
    disabledClasses: [],
    sections: ['A', 'B', 'C'],
    subjects: [
      'English',
      'Urdu',
      'Mathematics',
      'Islamiat',
      'Translation of Holy Quran',
      'General Science',
      'Social Studies',
      'Pakistan Studies',
      'Computer Science',
      'Physics',
      'Chemistry',
      'Biology',
    ],
    subjectConfigs: {
      English: {code: 'ENG', totalMarks: 100, passMarks: 33, enabled: true, assignedClasses: []},
      Urdu: {code: 'URD', totalMarks: 100, passMarks: 33, enabled: true, assignedClasses: []},
      Mathematics: {code: 'MTH', totalMarks: 100, passMarks: 33, enabled: true, assignedClasses: []},
      Islamiat: {code: 'ISL', totalMarks: 50, passMarks: 17, enabled: true, assignedClasses: []},
      'Translation of Holy Quran': {code: 'QRN', totalMarks: 50, passMarks: 17, enabled: true, assignedClasses: []},
      'General Science': {code: 'GSC', totalMarks: 100, passMarks: 33, enabled: true, assignedClasses: []},
      'Social Studies': {code: 'SST', totalMarks: 100, passMarks: 33, enabled: true, assignedClasses: []},
      'Pakistan Studies': {code: 'PST', totalMarks: 50, passMarks: 17, enabled: true, assignedClasses: []},
      'Computer Science': {code: 'CSC', totalMarks: 100, passMarks: 33, enabled: true, assignedClasses: []},
      Physics: {code: 'PHY', totalMarks: 100, passMarks: 33, enabled: true, assignedClasses: []},
      Chemistry: {code: 'CHM', totalMarks: 100, passMarks: 33, enabled: true, assignedClasses: []},
      Biology: {code: 'BIO', totalMarks: 100, passMarks: 33, enabled: true, assignedClasses: []},
    },
    feeStructure: {
      Playgroup: {monthlyFee: 2000, admissionFee: 3000, examFee: 1000, annualFee: 2500},
      Nursery: {monthlyFee: 2000, admissionFee: 3000, examFee: 1000, annualFee: 2500},
      Prep: {monthlyFee: 2200, admissionFee: 3000, examFee: 1000, annualFee: 2500},
      'Class 1': {monthlyFee: 2500, admissionFee: 3500, examFee: 1200, annualFee: 3000},
      'Class 2': {monthlyFee: 2500, admissionFee: 3500, examFee: 1200, annualFee: 3000},
      'Class 3': {monthlyFee: 2800, admissionFee: 3500, examFee: 1200, annualFee: 3000},
      'Class 4': {monthlyFee: 2800, admissionFee: 3500, examFee: 1200, annualFee: 3000},
      'Class 5': {monthlyFee: 3000, admissionFee: 4000, examFee: 1500, annualFee: 3500},
      'Class 6': {monthlyFee: 3500, admissionFee: 4500, examFee: 1500, annualFee: 3500},
      'Class 7': {monthlyFee: 3500, admissionFee: 4500, examFee: 1500, annualFee: 3500},
      'Class 8': {monthlyFee: 3800, admissionFee: 5000, examFee: 1800, annualFee: 4000},
      'Class 9': {monthlyFee: 4500, admissionFee: 5500, examFee: 2000, annualFee: 4500},
      'Class 10': {monthlyFee: 4800, admissionFee: 5500, examFee: 2000, annualFee: 4500},
    },
    lateFeePerDay: 0,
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
      resultCardFooter: 'Errors and omissions excepted. Verified by Examination Controller.',
      idCardBackInstructions:
        'If found, please return to Pak Flag Public School Saleem Khel Mianwali. Contact: +92 308 2036600. This card is non-transferable.',
      rollSlipInstructions:
        '1. Bring this Roll Number Slip daily to the examination hall. 2. Report 15 minutes before paper start time. 3. Electronic gadgets and calculators (unless permitted) are strictly prohibited.',
      feeReceiptFooter: 'Thank you for timely fee submission. Computer-generated official receipt.',
      certificateFooter: 'Issued under the seal and authority of the Principal.',
      showWatermark: true,
      idCardConfig: {
        headerBgHex: '#0B1F3A',
        accentHex: '#F59E0B',
        fontSizeScale: 1,
        showDob: true,
        showAdmissionNo: true,
        showPhone: true,
        showFatherName: true,
        showValidity: true,
        photoWidthMm: 16.5,
        qrSizeMm: 13.5,
      },
      resultCardConfig: {
        preset: 'Secondary',
        primaryHex: '#0B1F3A',
        accentHex: '#F59E0B',
        fontScale: 1,
        showPassMarks: true,
        showPercentage: true,
        showGrade: true,
        showStatus: true,
        showRemarks: true,
        showAttendance: true,
        showQr: true,
        logoSizeMm: 22,
        photoWidthMm: 22,
      },
    },
    smsTemplates: {
      absentEn:
        'Dear Parent, your child {studentName} of {className} ({section}) is marked absent today ({date}) at Pak Flag Public School Saleem Khel Mianwali. Contact: +92 308 2036600.',
      absentUr:
        'محترم والدین، آپ کا بچہ {studentName} جماعت {className} ({section}) آج مورخہ {date} کو پاک فلیگ پبلک اسکول سلیم خیل میانوالی میں غیر حاضر ہے۔ رابطہ: 2036600 308 92+',
      feeReminderEn:
        'Dear Parent, monthly fee of PKR {amount} for {studentName} ({className}) for {month} is pending. Please clear dues by {dueDate}. Pak Flag Public School.',
      feeReminderUr:
        'محترم والدین، {studentName} ({className}) کی ماہ {month} کی فیس مبلغ {amount} روپے واجب الادا ہے۔ برائے مہربانی {dueDate} تک جمع کروائیں۔ پاک فلیگ پبلک اسکول۔',
      resultPublishedEn:
        'Dear Parent, {examName} result for {studentName} ({className}) has been published: {obtained}/{total} ({percentage}%, Grade {grade}). Pak Flag Public School.',
    },
    smsGatewayUrl: '',
    smsGatewayApiKeySet: false,
    cloudSyncUrl: '',
    cloudSyncKeySet: false,
    updatedAt: new Date().toISOString(),
  };
}

function isCurrentUserBootstrappedAdmin(): boolean {
  const user = auth.currentUser;
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase(),
  );
}

function getRequiredCurrentUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required before accessing Cloud Firestore.');
  return uid;
}

function stripMeta<T>(docData: DocumentData): T {
  const copy = {...docData};
  delete copy.authorizedUids;
  delete copy.createdByUid;
  return copy as T;
}

function sanitizeImageString(val: unknown): string {
  const s = String(val || '');
  if (!s) return '';
  if (s.length > 340000) {
    throw new Error('Selected image is too large for Cloud Firestore. Please upload a smaller image (under 250 KB).');
  }
  return s;
}

function sanitizeDocumentDataUrl(val: unknown): string {
  const s = String(val || '');
  if (!s) return '';
  if (s.length > 355000) {
    throw new Error('Scanned B-Form file exceeds Cloud Firestore limit (~350 KB). Please re-scan or compress it first.');
  }
  return s;
}

function sanitizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    // invalid url
  }
  return '';
}

function parseTrialExpiry(raw: unknown): {expiresAtMs: number | null; isoLabel: string | null} {
  if (raw === null || raw === undefined || raw === '') {
    return {expiresAtMs: null, isoLabel: null};
  }
  if (raw instanceof Timestamp) {
    const d = raw.toDate();
    return {expiresAtMs: d.getTime(), isoLabel: d.toISOString()};
  }
  if (typeof raw === 'object' && raw !== null && 'seconds' in raw) {
    const secs = Number((raw as {seconds: unknown}).seconds);
    if (Number.isFinite(secs)) {
      const d = new Date(secs * 1000);
      return {expiresAtMs: d.getTime(), isoLabel: d.toISOString()};
    }
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const d = new Date(raw);
    return {expiresAtMs: raw, isoLabel: Number.isNaN(d.getTime()) ? null : d.toISOString()};
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const endOfDay = Date.parse(`${trimmed}T23:59:59.999`);
      return {expiresAtMs: Number.isNaN(endOfDay) ? null : endOfDay, isoLabel: trimmed};
    }
    const parsed = Date.parse(trimmed);
    return {expiresAtMs: Number.isNaN(parsed) ? null : parsed, isoLabel: trimmed};
  }
  return {expiresAtMs: null, isoLabel: null};
}

function evaluateAppControlData(exists: boolean, data?: DocumentData): AppControlStatusState {
  if (!exists || !data) {
    return {
      exists: false,
      isLocked: false,
      isExpired: false,
      trialExpiresAt: null,
      reason: '',
    };
  }
  const isLocked = data.isLocked === true;
  const {expiresAtMs, isoLabel} = parseTrialExpiry(data.trialExpiresAt);
  const isExpired = expiresAtMs !== null && Date.now() > expiresAtMs;
  return {
    exists: true,
    isLocked,
    isExpired,
    trialExpiresAt: isoLabel,
    reason: typeof data.reason === 'string' ? data.reason : '',
  };
}

export async function fetchAppControlStatus(): Promise<AppControlStatusState> {
  const path = 'appControl/status';
  try {
    const snap = await getDoc(doc(db, 'appControl', 'status'));
    return evaluateAppControlData(snap.exists(), snap.data());
  } catch (err) {
    // Allow graceful offline fallback if cached or let permission errors bubble cleanly
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('offline') || msg.includes('unavailable')) {
      return {exists: false, isLocked: false, isExpired: false, trialExpiresAt: null, reason: ''};
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export function subscribeAppControlStatus(
  onStatus: (state: AppControlStatusState) => void,
): Unsubscribe {
  const path = 'appControl/status';
  return onSnapshot(
    doc(db, 'appControl', 'status'),
    (snap) => {
      onStatus(evaluateAppControlData(snap.exists(), snap.data()));
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, path);
    },
  );
}

export async function updateAppControlStatus(input: {
  isLocked: boolean;
  trialExpiresAt?: string | null;
  reason?: string;
}): Promise<void> {
  const path = 'appControl/status';
  try {
    await setDoc(doc(db, 'appControl', 'status'), {
      isLocked: Boolean(input.isLocked),
      trialExpiresAt: input.trialExpiresAt ? String(input.trialExpiresAt).trim() : null,
      reason: String(input.reason || '').slice(0, 300),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function resolveOrBootstrapUserProfile(
  firebaseUser: FirebaseUser,
  setupDefaults?: {fullName?: string; username?: string},
): Promise<AuthUser> {
  const uid = firebaseUser.uid;
  const userPath = `users/${uid}`;
  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  if (userSnap.exists()) {
    const data = userSnap.data() as UserAccountRow;
    if (data.active !== 1) {
      throw new Error('Your school user account has been deactivated by the Principal/Admin.');
    }
    return {
      id: Number(data.id),
      username: data.username,
      fullName: data.fullName,
      email: data.email || firebaseUser.email || '',
      role: data.role,
      linkedStaffId: data.linkedStaffId ?? null,
      linkedStudentId: data.linkedStudentId ?? null,
    };
  }

  // User profile missing — check if first-run school setup OR bootstrapped admin email
  let settingsExists = false;
  try {
    const settingsSnap = await getDoc(doc(db, 'schoolSettings', 'main'));
    settingsExists = settingsSnap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'schoolSettings/main');
  }

  const isBootAdmin =
    firebaseUser.emailVerified &&
    firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  if (!settingsExists || isBootAdmin) {
    if (!firebaseUser.emailVerified) {
      throw new Error('Please verify your email address first before activating the school database.');
    }
    const now = new Date().toISOString();
    const displayName =
      setupDefaults?.fullName?.trim() ||
      firebaseUser.displayName?.trim() ||
      'Rehan Khan';
    const email = firebaseUser.email || '';
    const username =
      setupDefaults?.username?.trim() ||
      email.split('@')[0] ||
      'principal';

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'admins', uid), {
        uid,
        email,
        fullName: displayName,
        createdAt: now,
      });
      const userDoc: UserAccountRow & {uid: string; authorizedUids: string[]; createdByUid: string} = {
        id: 1,
        uid,
        username,
        fullName: displayName,
        email,
        role: 'admin',
        active: 1,
        linkedStaffId: null,
        linkedStudentId: null,
        authorizedUids: [uid],
        createdByUid: uid,
        createdAt: now,
      };
      batch.set(doc(db, 'users', uid), userDoc);

      if (!settingsExists) {
        const def = getDefaultSchoolSettings();
        batch.set(doc(db, 'schoolSettings', 'main'), {
          ...def,
          principalName: displayName,
          updatedAt: now,
          authorizedUids: [uid],
          createdByUid: uid,
        });
      }
      await batch.commit();
      return {
        id: 1,
        username,
        fullName: displayName,
        email,
        role: 'admin',
        linkedStaffId: null,
        linkedStudentId: null,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, userPath);
    }
  }

  throw new Error(
    'This email is not registered in the school user directory yet. Ask your Principal/Admin to add your account in School Settings.',
  );
}

async function listCollectionDocs<T>(colName: string): Promise<Array<StoredRecord<T> & {docId: string}>> {
  const uid = getRequiredCurrentUid();
  try {
    const q: Query<DocumentData> = isCurrentUserBootstrappedAdmin()
      ? collection(db, colName)
      : query(collection(db, colName), where('authorizedUids', 'array-contains', uid));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({...(d.data() as StoredRecord<T>), docId: d.id}));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

async function getSchoolAuthorizedUids(includeUid?: string): Promise<string[]> {
  const currentUid = getRequiredCurrentUid();
  const set = new Set<string>([currentUid]);
  if (includeUid) set.add(includeUid);
  try {
    const users = await listCollectionDocs<UserAccountRow & {uid?: string}>('users');
    for (const u of users) {
      if (u.active === 1 && u.uid && u.role !== 'parent') {
        set.add(u.uid);
      }
    }
  } catch {
    // Non-admin roles may only see their own user doc; preserve settings authorizedUids
    try {
      const settingsSnap = await getDoc(doc(db, 'schoolSettings', 'main'));
      const arr = settingsSnap.data()?.authorizedUids;
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (typeof item === 'string' && item) set.add(item);
        }
      }
    } catch {
      // ignore
    }
  }
  return Array.from(set).slice(0, 50);
}

function nextNumericId(rows: Array<{id: number}>): number {
  let maxId = 0;
  for (const r of rows) {
    const n = Number(r.id || 0);
    if (n > maxId) maxId = n;
  }
  return maxId + 1;
}

async function appendAuditLog(
  authUser: AuthUser,
  action: string,
  entityType: string,
  entityId: string | number,
  details: string,
  authorizedUids?: string[],
): Promise<void> {
  const uid = getRequiredCurrentUid();
  const id = Date.now();
  const now = new Date().toISOString();
  const uids = authorizedUids && authorizedUids.length > 0 ? authorizedUids : [uid];
  try {
    await setDoc(doc(db, 'auditLogs', String(id)), {
      id,
      actorName: authUser.fullName || 'Admin',
      actorRole: authUser.role || 'admin',
      action: String(action).slice(0, 64),
      entityType: String(entityType).slice(0, 64),
      entityId: String(entityId || 'system').slice(0, 80),
      details: String(details || '').slice(0, 400),
      authorizedUids: uids,
      createdByUid: uid,
      createdAt: now,
    });
  } catch {
    // Non-blocking audit log write
  }
}

async function grantUserAccessToSchoolDocs(
  newUid: string,
  role: UserRole,
  linkedStudentId?: number | null,
): Promise<void> {
  const targetCollections: ReadonlyArray<string> =
    role === 'parent'
      ? ['students', 'attendance', 'feeChallans', 'feePayments', 'examMarks', 'exams', 'homework', 'calendarEvents']
      : ERP_COLLECTION_NAMES;

  const pendingRefs: Array<ReturnType<typeof doc>> = [doc(db, 'schoolSettings', 'main')];

  for (const colName of targetCollections) {
    const docs = await listCollectionDocs<{studentId?: number; id?: number}>(colName);
    for (const item of docs) {
      if (role === 'parent' && linkedStudentId) {
        if (colName === 'students' && item.id !== linkedStudentId) continue;
        if (
          ['attendance', 'feeChallans', 'feePayments', 'examMarks'].includes(colName) &&
          item.studentId !== linkedStudentId
        ) {
          continue;
        }
      }
      pendingRefs.push(doc(db, colName, item.docId));
    }
  }

  for (let i = 0; i < pendingRefs.length; i += 400) {
    const chunk = pendingRefs.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const ref of chunk) {
      batch.update(ref, {authorizedUids: arrayUnion(newUid)});
    }
    await batch.commit();
  }
}

export async function loadErpBootstrap(authUser: AuthUser): Promise<FullBackupData> {
  const uid = getRequiredCurrentUid();
  const settingsPath = 'schoolSettings/main';
  let settingsSnap;
  try {
    settingsSnap = await getDoc(doc(db, 'schoolSettings', 'main'));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, settingsPath);
  }

  let settings: SchoolSettings;
  if (settingsSnap.exists()) {
    settings = {
      ...getDefaultSchoolSettings(),
      ...stripMeta<SchoolSettings>(settingsSnap.data()),
    };
  } else {
    settings = getDefaultSchoolSettings();
    if (authUser.role === 'admin') {
      try {
        await setDoc(doc(db, 'schoolSettings', 'main'), {
          ...settings,
          authorizedUids: [uid],
          createdByUid: uid,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, settingsPath);
      }
    }
  }

  const [
    studentsRaw,
    attendanceRaw,
    feeChallansRaw,
    feePaymentsRaw,
    staffRaw,
    staffAttendanceRaw,
    staffSalariesRaw,
    examsRaw,
    examMarksRaw,
    certificatesRaw,
    timetableRaw,
    homeworkRaw,
    smsLogsRaw,
    ledgerEntriesRaw,
    calendarEventsRaw,
    auditLogsRaw,
  ] = await Promise.all([
    listCollectionDocs<Student>('students'),
    listCollectionDocs<AttendanceRecord>('attendance'),
    listCollectionDocs<FeeChallan>('feeChallans'),
    listCollectionDocs<FeePayment>('feePayments'),
    listCollectionDocs<StaffMember>('staff'),
    listCollectionDocs<StaffAttendanceRecord>('staffAttendance'),
    listCollectionDocs<StaffSalary>('staffSalaries'),
    listCollectionDocs<Exam>('exams'),
    listCollectionDocs<ExamMark>('examMarks'),
    listCollectionDocs<CertificateRecord>('certificates'),
    listCollectionDocs<TimetableSlot>('timetable'),
    listCollectionDocs<HomeworkItem>('homework'),
    listCollectionDocs<SmsLog>('smsLogs'),
    listCollectionDocs<LedgerEntry>('ledgerEntries'),
    listCollectionDocs<CalendarEvent>('calendarEvents'),
    authUser.role === 'admin' ? listCollectionDocs<AuditLog>('auditLogs') : Promise.resolve([]),
  ]);

  let students = studentsRaw.map((d) => stripMeta<Student>(d));
  let attendance = attendanceRaw.map((d) => stripMeta<AttendanceRecord>(d));
  let feeChallans = feeChallansRaw.map((d) => stripMeta<FeeChallan>(d));
  let feePayments = feePaymentsRaw.map((d) => stripMeta<FeePayment>(d));
  let examMarks = examMarksRaw.map((d) => stripMeta<ExamMark>(d));

  if (authUser.role === 'parent' && authUser.linkedStudentId) {
    const sid = authUser.linkedStudentId;
    students = students.filter((s) => s.id === sid);
    attendance = attendance.filter((a) => a.studentId === sid);
    feeChallans = feeChallans.filter((c) => c.studentId === sid);
    feePayments = feePayments.filter((p) => p.studentId === sid);
    examMarks = examMarks.filter((m) => m.studentId === sid);
  }

  students.sort((a, b) => a.className.localeCompare(b.className) || a.rollNumber.localeCompare(b.rollNumber));
  attendance.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  feeChallans.sort((a, b) => b.id - a.id);
  feePayments.sort((a, b) => b.id - a.id);

  const staff = staffRaw.map((d) => stripMeta<StaffMember>(d)).sort((a, b) => b.id - a.id);
  const staffAttendance = staffAttendanceRaw.map((d) => stripMeta<StaffAttendanceRecord>(d)).sort((a, b) => b.date.localeCompare(a.date));
  const staffSalaries = staffSalariesRaw.map((d) => stripMeta<StaffSalary>(d)).sort((a, b) => b.id - a.id);
  const exams = examsRaw.map((d) => stripMeta<Exam>(d)).sort((a, b) => b.id - a.id);
  const certificates = certificatesRaw.map((d) => stripMeta<CertificateRecord>(d)).sort((a, b) => b.id - a.id);
  const timetable = timetableRaw.map((d) => stripMeta<TimetableSlot>(d)).sort((a, b) => a.periodNo - b.periodNo);
  const homework = homeworkRaw.map((d) => stripMeta<HomeworkItem>(d)).sort((a, b) => b.id - a.id);
  const smsLogs = smsLogsRaw.map((d) => stripMeta<SmsLog>(d)).sort((a, b) => b.id - a.id).slice(0, 200);
  const ledgerEntries = ledgerEntriesRaw.map((d) => stripMeta<LedgerEntry>(d)).sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.id - a.id);
  const calendarEvents = calendarEventsRaw.map((d) => stripMeta<CalendarEvent>(d)).sort((a, b) => a.eventDate.localeCompare(b.eventDate));
  const auditLogs = auditLogsRaw.map((d) => stripMeta<AuditLog>(d)).sort((a, b) => b.id - a.id).slice(0, 150);

  const result: FullBackupData = {
    version: '2.0.0-firestore',
    exportedAt: new Date().toISOString(),
    schoolName: settings.schoolName,
    settings,
    students,
    attendance,
    feeChallans,
    feePayments,
    staff,
    staffAttendance,
    staffSalaries,
    exams,
    examMarks,
    certificates,
    timetable,
    homework,
    smsLogs,
    ledgerEntries,
    calendarEvents,
    auditLogs,
  };

  if (authUser.role !== 'parent') {
    void syncChangedParentPortals(result, uid);
  }

  return result;
}

const PORTAL_FP_STORAGE_KEY = 'pakflag_parent_portal_sync_fp_v1';

function computePortalSyncFingerprint(payload: unknown): string {
  const str = JSON.stringify(payload);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(36)}-${(h1 >>> 0).toString(36)}-${str.length}`;
}

async function syncChangedParentPortals(data: FullBackupData, createdByUid: string): Promise<void> {
  if (typeof window === 'undefined' || !auth.currentUser?.emailVerified) return;
  let prevMap: Record<string, string> = {};
  try {
    const raw = window.localStorage.getItem(PORTAL_FP_STORAGE_KEY);
    if (raw) prevMap = JSON.parse(raw) as Record<string, string>;
  } catch {
    prevMap = {};
  }

  const nextMap: Record<string, string> = {...prevMap};
  const pendingWrites: Array<{docId: string; payload: Awaited<ReturnType<typeof buildPublicParentPortalDoc>>}> = [];

  for (const st of data.students) {
    const portalDoc = await buildPublicParentPortalDoc(st, data, createdByUid);
    const {updatedAt: _ignoreUpdatedAt, ...stableFields} = portalDoc;
    const fp = computePortalSyncFingerprint(stableFields);
    if (prevMap[portalDoc.studentUid] !== fp) {
      pendingWrites.push({docId: portalDoc.studentUid, payload: portalDoc});
      nextMap[portalDoc.studentUid] = fp;
    }
  }

  if (pendingWrites.length === 0) return;

  try {
    for (let i = 0; i < pendingWrites.length; i += 40) {
      const batch = writeBatch(db);
      for (const item of pendingWrites.slice(i, i + 40)) {
        batch.set(doc(db, 'parentPortals', item.docId), item.payload);
      }
      await batch.commit();
    }
    window.localStorage.setItem(PORTAL_FP_STORAGE_KEY, JSON.stringify(nextMap));
  } catch {
    // Non-blocking background sync — ignore transient offline or permission warnings
  }
}

async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function encryptWithPassphrase(plainText: string, passphrase: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const keyMat = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    {name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256'},
    keyMat,
    {name: 'AES-GCM', length: 256},
    false,
    ['encrypt'],
  );
  const cipherBuf = await crypto.subtle.encrypt(
    {name: 'AES-GCM', iv},
    key,
    new TextEncoder().encode(plainText),
  );
  const bytes = new Uint8Array(cipherBuf);
  const tag = bytes.slice(bytes.length - 16);
  const cipher = bytes.slice(0, bytes.length - 16);
  const toB64 = (arr: Uint8Array) => btoa(String.fromCharCode(...arr));
  return {
    format: 'PAKFLAG-ERP-ENCRYPTED-V1',
    algorithm: 'aes-256-gcm',
    kdf: 'pbkdf2-sha256-120000',
    salt: toB64(salt),
    iv: toB64(iv),
    tag: toB64(tag),
    ciphertext: toB64(cipher),
    createdAt: new Date().toISOString(),
  };
}

async function decryptWithPassphrase(envelope: Record<string, unknown>, passphrase: string): Promise<string> {
  const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const salt = fromB64(String(envelope.salt || ''));
  const iv = fromB64(String(envelope.iv || ''));
  const tag = fromB64(String(envelope.tag || ''));
  const cipher = fromB64(String(envelope.ciphertext || ''));
  const combined = new Uint8Array(cipher.length + tag.length);
  combined.set(cipher, 0);
  combined.set(tag, cipher.length);

  const keyMat = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    {name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256'},
    keyMat,
    {name: 'AES-GCM', length: 256},
    false,
    ['decrypt'],
  );
  const plainBuf = await crypto.subtle.decrypt({name: 'AES-GCM', iv}, key, combined);
  return new TextDecoder().decode(plainBuf);
}

async function restoreFullBackupToFirestore(backup: FullBackupData, authUser: AuthUser): Promise<{restoredStudents: number}> {
  const uid = getRequiredCurrentUid();
  const authorizedUids = await getSchoolAuthorizedUids();
  const now = new Date().toISOString();

  // Clear existing ERP collections cleanly in chunks
  for (const colName of ERP_COLLECTION_NAMES) {
    const existing = await listCollectionDocs(colName);
    for (let i = 0; i < existing.length; i += 400) {
      const batch = writeBatch(db);
      for (const docItem of existing.slice(i, i + 400)) {
        batch.delete(doc(db, colName, docItem.docId));
      }
      await batch.commit();
    }
  }

  // Write settings
  const def = getDefaultSchoolSettings();
  await setDoc(doc(db, 'schoolSettings', 'main'), {
    ...def,
    ...backup.settings,
    id: 1,
    logoDataUrl: sanitizeImageString(backup.settings.logoDataUrl || ''),
    updatedAt: now,
    authorizedUids,
    createdByUid: uid,
  });

  const writeList = async (colName: string, items: Array<Record<string, unknown>>, idKey?: (item: Record<string, unknown>) => string) => {
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db);
      for (const raw of items.slice(i, i + 400)) {
        const docId = idKey ? idKey(raw) : String(raw.id);
        batch.set(doc(db, colName, docId), {
          ...raw,
          authorizedUids,
          createdByUid: uid,
        });
      }
      await batch.commit();
    }
  };

  await writeList('students', (backup.students || []) as unknown as Array<Record<string, unknown>>);
  await writeList('attendance', (backup.attendance || []) as unknown as Array<Record<string, unknown>>, (r) => `${r.studentId}_${r.date}`);
  await writeList('feeChallans', (backup.feeChallans || []) as unknown as Array<Record<string, unknown>>);
  await writeList('feePayments', (backup.feePayments || []) as unknown as Array<Record<string, unknown>>);
  await writeList('staff', (backup.staff || []) as unknown as Array<Record<string, unknown>>);
  await writeList('staffAttendance', (backup.staffAttendance || []) as unknown as Array<Record<string, unknown>>, (r) => `${r.staffId}_${r.date}`);
  await writeList('staffSalaries', (backup.staffSalaries || []) as unknown as Array<Record<string, unknown>>);
  await writeList('exams', (backup.exams || []) as unknown as Array<Record<string, unknown>>);
  await writeList('examMarks', (backup.examMarks || []) as unknown as Array<Record<string, unknown>>, (r) => `${r.examId}_${r.studentId}_${String(r.subject || '').replace(/[^a-zA-Z0-9_-]/g, '_')}`);
  await writeList('certificates', (backup.certificates || []) as unknown as Array<Record<string, unknown>>);
  await writeList('timetable', (backup.timetable || []) as unknown as Array<Record<string, unknown>>);
  await writeList('homework', (backup.homework || []) as unknown as Array<Record<string, unknown>>);
  await writeList('smsLogs', (backup.smsLogs || []) as unknown as Array<Record<string, unknown>>);
  await writeList('ledgerEntries', (backup.ledgerEntries || []) as unknown as Array<Record<string, unknown>>);
  await writeList('calendarEvents', (backup.calendarEvents || []) as unknown as Array<Record<string, unknown>>);

  await appendAuditLog(authUser, 'RESTORE', 'backup', 'cloud-restore', `Restored ${backup.students?.length || 0} students to Firestore`, authorizedUids);
  return {restoredStudents: backup.students?.length || 0};
}

export async function generateFirestorePhotosZipBlob(authUser: AuthUser): Promise<Blob> {
  const data = await loadErpBootstrap(authUser);
  const zip = new JSZip();
  const dataUrlToBytes = (dataUrl: string) => {
    const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/.exec(dataUrl);
    if (!match) return null;
    const ext = match[1].includes('png') ? 'png' : 'jpg';
    const bin = atob(match[2]);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return {ext, bytes: arr};
  };

  if (data.settings.logoDataUrl) {
    const parsed = dataUrlToBytes(data.settings.logoDataUrl);
    if (parsed) zip.file(`school-logo.${parsed.ext}`, parsed.bytes);
  }
  for (const st of data.students) {
    if (st.photoDataUrl) {
      const parsed = dataUrlToBytes(st.photoDataUrl);
      if (parsed) zip.file(`students/${st.studentUid}.${parsed.ext}`, parsed.bytes);
    }
    if (st.bFormDataUrl && st.bFormDataUrl.startsWith('data:image/')) {
      const parsedDoc = dataUrlToBytes(st.bFormDataUrl);
      if (parsedDoc) zip.file(`bforms/${st.studentUid}.${parsedDoc.ext}`, parsedDoc.bytes);
    }
  }
  for (const stf of data.staff) {
    if (stf.photoDataUrl) {
      const parsed = dataUrlToBytes(stf.photoDataUrl);
      if (parsed) zip.file(`staff/${stf.staffUid}.${parsed.ext}`, parsed.bytes);
    }
  }
  return zip.generateAsync({type: 'blob'});
}

export async function handleFirestoreApiRequest<T = unknown>(
  url: string,
  options: RequestInit,
  authUser: AuthUser,
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const uid = getRequiredCurrentUid();
  const body = options.body ? (JSON.parse(String(options.body)) as Record<string, unknown>) : {};
  const cleanUrl = url.split('?')[0];

  // BOOTSTRAP
  if (method === 'GET' && cleanUrl === '/api/bootstrap') {
    return (await loadErpBootstrap(authUser)) as unknown as T;
  }

  // USERS
  if (cleanUrl === '/api/users' && method === 'GET') {
    const rows = await listCollectionDocs<UserAccountRow>('users');
    const users = rows.map((r) => stripMeta<UserAccountRow>(r)).sort((a, b) => a.id - b.id);
    return {users} as unknown as T;
  }

  if (cleanUrl === '/api/users' && method === 'POST') {
    const username = String(body.username || '').trim();
    const fullName = String(body.fullName || '').trim();
    const emailInput = String(body.email || username).trim();
    const role = String(body.role || 'teacher') as UserRole;
    const password = String(body.password || '');
    const linkedStaffId = body.linkedStaffId ? Number(body.linkedStaffId) : null;
    const linkedStudentId = body.linkedStudentId ? Number(body.linkedStudentId) : null;

    if (!emailInput.includes('@')) {
      throw new Error('Please enter a valid email address in the Email / Username field so Firebase Auth login works.');
    }
    if (!fullName || password.length < 6) {
      throw new Error('Full Name, valid Email, and Password (min 6 characters) are required.');
    }

    const existingUsers = await listCollectionDocs<UserAccountRow>('users');
    const newNumericId = nextNumericId(existingUsers);
    const created = await createSecondaryAuthAccount(emailInput, password);
    const authorizedUids = await getSchoolAuthorizedUids(created.uid);
    const now = new Date().toISOString();

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', created.uid), {
      id: newNumericId,
      uid: created.uid,
      username: username || emailInput.split('@')[0],
      fullName,
      email: created.email,
      role,
      active: 1,
      linkedStaffId,
      linkedStudentId,
      authorizedUids,
      createdByUid: uid,
      createdAt: now,
    });
    if (role === 'admin') {
      batch.set(doc(db, 'admins', created.uid), {
        uid: created.uid,
        email: created.email,
        fullName,
        createdAt: now,
      });
    }
    try {
      await batch.commit();
      await grantUserAccessToSchoolDocs(created.uid, role, linkedStudentId);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${created.uid}`);
    }
    await appendAuditLog(authUser, 'CREATE', 'users', created.email, `Created ${role} user ${fullName}`, authorizedUids);
    return {ok: true, id: newNumericId} as unknown as T;
  }

  const userMatch = /^\/api\/users\/(\d+)$/.exec(cleanUrl);
  if (userMatch && method === 'PUT') {
    const targetId = Number(userMatch[1]);
    const users = await listCollectionDocs<UserAccountRow & {uid: string}>('users');
    const target = users.find((u) => Number(u.id) === targetId);
    if (!target) throw new Error('User account not found.');
    const nextRole = (body.role ? String(body.role) : target.role) as UserRole;
    const nextActive = body.active !== undefined ? (body.active ? 1 : 0) : target.active;
    const nextFullName = String(body.fullName ?? target.fullName).trim() || target.fullName;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.docId), {
        fullName: nextFullName,
        role: nextRole,
        active: nextActive,
      });
      if (nextRole === 'admin' && target.role !== 'admin') {
        batch.set(doc(db, 'admins', target.docId), {
          uid: target.docId,
          email: target.email,
          fullName: nextFullName,
          createdAt: new Date().toISOString(),
        });
      } else if (nextRole !== 'admin' && target.role === 'admin' && target.docId !== uid) {
        batch.delete(doc(db, 'admins', target.docId));
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${target.docId}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'users', target.username, `Updated role=${nextRole}, active=${nextActive}`);
    return {ok: true} as unknown as T;
  }

  if (userMatch && method === 'DELETE') {
    const targetId = Number(userMatch[1]);
    const users = await listCollectionDocs<UserAccountRow>('users');
    const target = users.find((u) => Number(u.id) === targetId);
    if (!target) throw new Error('User not found.');
    if (target.docId === uid) throw new Error('You cannot delete your own active admin account.');
    try {
      await deleteDoc(doc(db, 'users', target.docId));
      try {
        await deleteDoc(doc(db, 'admins', target.docId));
      } catch {
        // ignore if not admin
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${target.docId}`);
    }
    await appendAuditLog(authUser, 'DELETE', 'users', target.username, 'Removed user access');
    return {ok: true} as unknown as T;
  }

  // SETTINGS
  if (cleanUrl === '/api/settings' && method === 'PUT') {
    const existingSnap = await getDoc(doc(db, 'schoolSettings', 'main'));
    const current = existingSnap.exists()
      ? stripMeta<SchoolSettings>(existingSnap.data())
      : getDefaultSchoolSettings();
    const authorizedUids = await getSchoolAuthorizedUids();
    const now = new Date().toISOString();
    const updated: Record<string, unknown> = {
      ...current,
      ...body,
      id: 1,
      logoDataUrl: sanitizeImageString(body.logoDataUrl ?? current.logoDataUrl),
      smsGatewayUrl: sanitizeUrl(String(body.smsGatewayUrl ?? current.smsGatewayUrl ?? '')),
      cloudSyncUrl: sanitizeUrl(String(body.cloudSyncUrl ?? current.cloudSyncUrl ?? '')),
      smsGatewayApiKeySet: Boolean(body.smsGatewayApiKey || current.smsGatewayApiKeySet),
      cloudSyncKeySet: Boolean(body.cloudSyncKey || current.cloudSyncKeySet),
      updatedAt: now,
      authorizedUids,
      createdByUid: existingSnap.data()?.createdByUid || uid,
    };
    delete updated.smsGatewayApiKey;
    delete updated.cloudSyncKey;
    try {
      await setDoc(doc(db, 'schoolSettings', 'main'), updated);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'schoolSettings/main');
    }
    await appendAuditLog(authUser, 'UPDATE', 'school_settings', 'main', 'Updated School Settings', authorizedUids);
    return {settings: updated} as unknown as T;
  }

  // STUDENTS
  if (cleanUrl === '/api/students' && method === 'POST') {
    const name = String(body.name || '').trim();
    const fatherName = String(body.fatherName || '').trim();
    const className = String(body.className || '').trim();
    const rollNumber = String(body.rollNumber || '').trim();
    const fatherMobile = String(body.fatherMobile || '').trim();
    if (!name || !fatherName || !className || !rollNumber || !fatherMobile) {
      throw new Error('Student Name, Father Name, Class, Roll Number, and Father Mobile are required.');
    }

    const settingsSnap = await getDoc(doc(db, 'schoolSettings', 'main'));
    const settings = settingsSnap.exists() ? (settingsSnap.data() as SchoolSettings) : getDefaultSchoolSettings();
    if (settings.disabledClasses?.includes(className)) {
      throw new Error(`${className} is currently disabled in School Settings.`);
    }

    const existingStudents = await listCollectionDocs<Student>('students');
    const activeCount = existingStudents.filter((s) => s.className === className && s.status === 'Active').length;
    const cap = settings.classCapacities?.[className] ?? 100;
    if (!body.allowCapacityOverride && activeCount >= cap) {
      throw new Error(`${className} has reached its configured capacity (${activeCount}/${cap}).`);
    }

    const nextId = nextNumericId(existingStudents);
    const section = String(body.section || 'A');
    const studentUid = String(body.studentUid || '').trim() || `PF-2026-${String(nextId).padStart(4, '0')}`;
    const admissionNo = String(body.admissionNo || '').trim() || `ADM-${1000 + nextId}`;

    const duplicate = existingStudents.find(
      (s) =>
        s.admissionNo === admissionNo ||
        s.studentUid === studentUid ||
        (s.className === className && s.section === section && s.rollNumber === rollNumber && s.status === 'Active'),
    );
    if (duplicate) {
      throw new Error('Duplicate Admission Number, Student ID, or Roll Number in the same class/section.');
    }

    const now = new Date().toISOString();
    const authorizedUids = await getSchoolAuthorizedUids();
    const studentDoc = {
      id: nextId,
      studentUid,
      admissionNo,
      rollNumber,
      name,
      fatherName,
      motherName: String(body.motherName || ''),
      dob: String(body.dob || ''),
      gender: (body.gender || 'Male') as Student['gender'],
      photoDataUrl: sanitizeImageString(body.photoDataUrl || ''),
      bFormNumber: String(body.bFormNumber || '').trim().slice(0, 32),
      bFormDataUrl: sanitizeDocumentDataUrl(body.bFormDataUrl || ''),
      bFormUpdatedAt: body.bFormDataUrl ? now : '',
      className,
      section,
      admissionDate: String(body.admissionDate || now.slice(0, 10)),
      fatherMobile,
      motherMobile: String(body.motherMobile || ''),
      whatsappNumber: String(body.whatsappNumber || fatherMobile),
      address: String(body.address || ''),
      previousSchool: String(body.previousSchool || ''),
      monthlyFee: Number(body.monthlyFee || 0),
      admissionFee: Number(body.admissionFee || 0),
      discount: Number(body.discount || 0),
      scholarship: Number(body.scholarship || 0),
      emergencyContact: String(body.emergencyContact || fatherMobile),
      status: (body.status || 'Active') as Student['status'],
      authorizedUids,
      createdByUid: uid,
      createdAt: now,
      updatedAt: now,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'students', String(nextId)), studentDoc);

    if (body.generateInitialChallan !== false) {
      const monthKey = String(body.admissionDate || now.slice(0, 10)).slice(0, 7);
      const tuition = Number(body.monthlyFee || 0);
      const admFee = Number(body.admissionFee || 0);
      const disc = Number(body.discount || 0);
      const sch = Number(body.scholarship || 0);
      const total = Math.max(0, tuition + admFee - disc - sch);
      if (total > 0) {
        const existingChallans = await listCollectionDocs<FeeChallan>('feeChallans');
        const chId = nextNumericId(existingChallans);
        const challanNo = `CHL-${monthKey.replace('-', '')}-${String(nextId).padStart(3, '0')}`;
        batch.set(doc(db, 'feeChallans', String(chId)), {
          id: chId,
          challanNo,
          studentId: nextId,
          monthKey,
          dueDate: `${monthKey}-10`,
          tuitionFee: tuition,
          admissionFee: admFee,
          examFee: 0,
          annualFee: 0,
          otherCharges: 0,
          previousBalance: 0,
          discount: disc,
          scholarship: sch,
          totalAmount: total,
          paidAmount: 0,
          balanceAmount: total,
          status: 'Unpaid',
          authorizedUids,
          createdByUid: uid,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `students/${nextId}`);
    }
    await appendAuditLog(authUser, 'CREATE', 'student', studentUid, `Admitted ${name} (${className})`, authorizedUids);
    return {id: nextId, studentUid, admissionNo} as unknown as T;
  }

  if (cleanUrl === '/api/students/bulk-promote' && method === 'POST') {
    const studentIds = Array.isArray(body.studentIds) ? body.studentIds.map(Number) : [];
    const nextClass = String(body.nextClass || '').trim();
    const nextSection = String(body.nextSection || '').trim();
    const updateFee = Boolean(body.updateFeeToClassRate);
    if (studentIds.length === 0 || !nextClass) {
      throw new Error('Select at least one student and a target class.');
    }
    const settingsSnap = await getDoc(doc(db, 'schoolSettings', 'main'));
    const settings = settingsSnap.exists() ? (settingsSnap.data() as SchoolSettings) : getDefaultSchoolSettings();
    const feeRate = settings.feeStructure?.[nextClass]?.monthlyFee;
    const now = new Date().toISOString();
    const students = await listCollectionDocs<Student>('students');
    const batch = writeBatch(db);
    let promoted = 0;
    for (const sid of studentIds) {
      const existing = students.find((s) => s.id === sid);
      if (!existing) continue;
      batch.update(doc(db, 'students', existing.docId), {
        className: nextClass,
        section: nextSection || existing.section,
        ...(updateFee && typeof feeRate === 'number' && feeRate > 0 ? {monthlyFee: feeRate} : {}),
        status: 'Active',
        updatedAt: now,
      });
      promoted += 1;
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'students');
    }
    await appendAuditLog(authUser, 'BULK_PROMOTE', 'student', nextClass, `Bulk promoted ${promoted} students to ${nextClass}`);
    return {ok: true, promoted, nextClass, nextSection: nextSection || 'Same'} as unknown as T;
  }

  if (cleanUrl === '/api/students/import' && method === 'POST') {
    const rows = Array.isArray(body.rows) ? (body.rows as Array<Record<string, unknown>>) : [];
    if (rows.length === 0) throw new Error('No rows provided for import.');
    const existing = await listCollectionDocs<Student>('students');
    let seq = nextNumericId(existing) - 1;
    const now = new Date().toISOString();
    const authorizedUids = await getSchoolAuthorizedUids();
    let imported = 0;

    const batch = writeBatch(db);
    for (const r of rows) {
      const name = String(r.name || r['Student Name'] || '').trim();
      const fatherName = String(r.fatherName || r["Father's Name"] || '').trim();
      const className = String(r.className || r.Class || '').trim();
      if (!name || !fatherName || !className) continue;
      seq += 1;
      const studentUid = String(r.studentUid || `PF-2026-${String(seq).padStart(4, '0')}`);
      const admissionNo = String(r.admissionNo || `ADM-${1000 + seq}`);
      const rollNumber = String(r.rollNumber || r['Roll Number'] || seq);
      batch.set(doc(db, 'students', String(seq)), {
        id: seq,
        studentUid,
        admissionNo,
        rollNumber,
        name,
        fatherName,
        motherName: '',
        dob: String(r.dob || ''),
        gender: String(r.gender || 'Male'),
        photoDataUrl: '',
        bFormNumber: String(r.bFormNumber || r['B-Form'] || '').trim().slice(0, 32),
        bFormDataUrl: '',
        bFormUpdatedAt: '',
        className,
        section: String(r.section || r.Section || 'A'),
        admissionDate: now.slice(0, 10),
        fatherMobile: String(r.fatherMobile || r['Father Mobile'] || '+92 300 0000000'),
        motherMobile: '',
        whatsappNumber: String(r.whatsappNumber || r.fatherMobile || '+92 300 0000000'),
        address: String(r.address || r.Address || ''),
        previousSchool: '',
        monthlyFee: Number(r.monthlyFee || r['Monthly Fee'] || 3000),
        admissionFee: 0,
        discount: 0,
        scholarship: 0,
        emergencyContact: String(r.fatherMobile || '+92 300 0000000'),
        status: 'Active',
        authorizedUids,
        createdByUid: uid,
        createdAt: now,
        updatedAt: now,
      });
      imported += 1;
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'students');
    }
    await appendAuditLog(authUser, 'IMPORT', 'student', imported, `Imported ${imported} students`, authorizedUids);
    return {imported} as unknown as T;
  }

  const studentPromoteMatch = /^\/api\/students\/(\d+)\/promote$/.exec(cleanUrl);
  if (studentPromoteMatch && method === 'POST') {
    const id = Number(studentPromoteMatch[1]);
    const nextClass = String(body.nextClass || '').trim();
    const nextSection = String(body.nextSection || 'A').trim();
    if (!nextClass) throw new Error('Target class is required for promotion.');
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'students', String(id)), {
        className: nextClass,
        section: nextSection,
        status: 'Active',
        updatedAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `students/${id}`);
    }
    await appendAuditLog(authUser, 'PROMOTE', 'student', id, `Promoted to ${nextClass} (${nextSection})`);
    return {ok: true} as unknown as T;
  }

  const studentWithdrawMatch = /^\/api\/students\/(\d+)\/withdraw$/.exec(cleanUrl);
  if (studentWithdrawMatch && method === 'POST') {
    const id = Number(studentWithdrawMatch[1]);
    try {
      await updateDoc(doc(db, 'students', String(id)), {
        status: 'Withdrawn',
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `students/${id}`);
    }
    await appendAuditLog(authUser, 'WITHDRAW', 'student', id, 'Marked student as Withdrawn');
    return {ok: true} as unknown as T;
  }

  const studentMatch = /^\/api\/students\/(\d+)$/.exec(cleanUrl);
  if (studentMatch && method === 'PUT') {
    const id = Number(studentMatch[1]);
    const snap = await getDoc(doc(db, 'students', String(id)));
    if (!snap.exists()) throw new Error('Student record not found.');
    const existing = snap.data() as Student;
    if (
      typeof body.expectedUpdatedAt === 'string' &&
      body.expectedUpdatedAt &&
      !body.forceOverwrite &&
      existing.updatedAt !== body.expectedUpdatedAt
    ) {
      const conflictErr = new Error(
        `Conflict: Student record #${id} was modified on Cloud Firestore (${existing.updatedAt}).`,
      ) as Error & {conflict?: boolean; status?: number};
      conflictErr.conflict = true;
      conflictErr.status = 409;
      throw conflictErr;
    }
    const now = new Date().toISOString();
        const nextBFormDataUrl = sanitizeDocumentDataUrl(
          body.bFormDataUrl !== undefined ? body.bFormDataUrl : existing.bFormDataUrl || '',
        );
        const nextBFormUpdatedAt =
          body.bFormDataUrl !== undefined && body.bFormDataUrl !== existing.bFormDataUrl
            ? nextBFormDataUrl
              ? now
              : ''
            : String(existing.bFormUpdatedAt || '');
        try {
          await updateDoc(doc(db, 'students', String(id)), {
            rollNumber: String(body.rollNumber ?? existing.rollNumber),
            name: String(body.name ?? existing.name),
            fatherName: String(body.fatherName ?? existing.fatherName),
            motherName: String(body.motherName ?? existing.motherName ?? ''),
            dob: String(body.dob ?? existing.dob ?? ''),
            gender: String(body.gender ?? existing.gender ?? 'Male'),
            photoDataUrl: sanitizeImageString(body.photoDataUrl ?? existing.photoDataUrl ?? ''),
            bFormNumber: String(body.bFormNumber ?? existing.bFormNumber ?? '').trim().slice(0, 32),
            bFormDataUrl: nextBFormDataUrl,
            bFormUpdatedAt: nextBFormUpdatedAt,
            className: String(body.className ?? existing.className),
            section: String(body.section ?? existing.section ?? 'A'),
            admissionDate: String(body.admissionDate ?? existing.admissionDate ?? now.slice(0, 10)),
            fatherMobile: String(body.fatherMobile ?? existing.fatherMobile ?? ''),
            motherMobile: String(body.motherMobile ?? existing.motherMobile ?? ''),
            whatsappNumber: String(body.whatsappNumber ?? existing.whatsappNumber ?? ''),
            address: String(body.address ?? existing.address ?? ''),
            previousSchool: String(body.previousSchool ?? existing.previousSchool ?? ''),
            monthlyFee: Number(body.monthlyFee ?? existing.monthlyFee ?? 0),
            admissionFee: Number(body.admissionFee ?? existing.admissionFee ?? 0),
            discount: Number(body.discount ?? existing.discount ?? 0),
            scholarship: Number(body.scholarship ?? existing.scholarship ?? 0),
            emergencyContact: String(body.emergencyContact ?? existing.emergencyContact ?? ''),
            status: String(body.status ?? existing.status ?? 'Active'),
            updatedAt: now,
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `students/${id}`);
        }
    await appendAuditLog(authUser, 'UPDATE', 'student', id, `Updated student ${String(body.name || id)}`);
    return {ok: true} as unknown as T;
  }

  if (studentMatch && method === 'DELETE') {
    const id = Number(studentMatch[1]);
    const stSnap = await getDoc(doc(db, 'students', String(id)));
    const targetStudentUid = stSnap.exists()
      ? normalizeStudentUidKey(String((stSnap.data() as Student).studentUid || ''))
      : '';
    const [att, ch, pay, mk, cert] = await Promise.all([
      listCollectionDocs<AttendanceRecord>('attendance'),
      listCollectionDocs<FeeChallan>('feeChallans'),
      listCollectionDocs<FeePayment>('feePayments'),
      listCollectionDocs<ExamMark>('examMarks'),
      listCollectionDocs<CertificateRecord>('certificates'),
    ]);
    const toDelete = [
      ...att.filter((x) => x.studentId === id).map((x) => doc(db, 'attendance', x.docId)),
      ...ch.filter((x) => x.studentId === id).map((x) => doc(db, 'feeChallans', x.docId)),
      ...pay.filter((x) => x.studentId === id).map((x) => doc(db, 'feePayments', x.docId)),
      ...mk.filter((x) => x.studentId === id).map((x) => doc(db, 'examMarks', x.docId)),
      ...cert.filter((x) => x.studentId === id).map((x) => doc(db, 'certificates', x.docId)),
      doc(db, 'students', String(id)),
    ];
    if (targetStudentUid) {
      toDelete.push(doc(db, 'parentPortals', targetStudentUid));
    }
    for (let i = 0; i < toDelete.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of toDelete.slice(i, i + 400)) batch.delete(ref);
      await batch.commit();
    }
    await appendAuditLog(authUser, 'DELETE', 'student', id, 'Deleted student record');
    return {ok: true} as unknown as T;
  }

  // ATTENDANCE
  if (cleanUrl === '/api/attendance' && method === 'POST') {
    const date = String(body.date || '');
    const records = Array.isArray(body.records)
      ? (body.records as Array<{studentId: number; status: AttendanceRecord['status']; checkInTime?: string; remarks?: string}>)
      : [];
    if (!date || records.length === 0) throw new Error('Date and attendance records are required.');
    const existing = await listCollectionDocs<AttendanceRecord>('attendance');
    let nextId = nextNumericId(existing);
    const authorizedUids = await getSchoolAuthorizedUids();
    const now = new Date().toISOString();
    const defaultTime = new Date().toTimeString().slice(0, 5);

    const batch = writeBatch(db);
    for (const rec of records) {
      const docId = `${rec.studentId}_${date}`;
      const match = existing.find((e) => e.docId === docId || (e.studentId === rec.studentId && e.date === date));
      if (match) {
        batch.update(doc(db, 'attendance', match.docId), {
          status: rec.status,
          checkInTime: rec.checkInTime || match.checkInTime || defaultTime,
          remarks: rec.remarks || '',
        });
      } else {
        batch.set(doc(db, 'attendance', docId), {
          id: nextId++,
          studentId: Number(rec.studentId),
          date,
          status: rec.status,
          checkInTime: rec.checkInTime || defaultTime,
          source: 'manual',
          remarks: rec.remarks || '',
          smsSent: 0,
          authorizedUids,
          createdByUid: uid,
          createdAt: now,
        });
      }
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'attendance');
    }
    await appendAuditLog(authUser, 'SAVE', 'attendance', date, `Saved ${records.length} attendance entries`, authorizedUids);
    return {ok: true, count: records.length} as unknown as T;
  }

  if (cleanUrl === '/api/attendance/qr' && method === 'POST') {
    const code = String(body.qrValue || '').trim();
    const targetDate = String(body.date || new Date().toISOString().slice(0, 10));
    if (!code) throw new Error('Empty QR code payload.');
    let lookupUid = code;
    if (code.startsWith('{')) {
      try {
        const parsed = JSON.parse(code) as {studentUid?: string; uid?: string; id?: number};
        lookupUid = parsed.studentUid || parsed.uid || String(parsed.id || '');
      } catch {
        // use raw
      }
    }
    const students = await listCollectionDocs<Student>('students');
    const student = students.find(
      (s) =>
        s.status === 'Active' &&
        (s.studentUid === lookupUid || s.admissionNo === lookupUid || String(s.id) === lookupUid),
    );
    if (!student) throw new Error(`No active student matched QR identifier "${lookupUid}".`);

    const attendance = await listCollectionDocs<AttendanceRecord>('attendance');
    const docId = `${student.id}_${targetDate}`;
    const existing = attendance.find((a) => a.docId === docId || (a.studentId === student.id && a.date === targetDate));
    if (existing) {
      const dupErr = new Error(
        `Attendance already marked today (${existing.status} at ${existing.checkInTime}) for ${student.name}.`,
      ) as Error & {status?: number};
      dupErr.status = 409;
      throw dupErr;
    }

    const settingsSnap = await getDoc(doc(db, 'schoolSettings', 'main'));
    const settings = settingsSnap.exists() ? (settingsSnap.data() as SchoolSettings) : getDefaultSchoolSettings();
    const nowTime = new Date().toTimeString().slice(0, 5);
    const isLate = nowTime > settings.lateAfterTime;
    const status: AttendanceRecord['status'] = isLate ? 'Late' : 'Present';
    const authorizedUids = await getSchoolAuthorizedUids();
    const nextId = nextNumericId(attendance);

    try {
      await setDoc(doc(db, 'attendance', docId), {
        id: nextId,
        studentId: student.id,
        date: targetDate,
        status,
        checkInTime: nowTime,
        source: 'qr',
        remarks: isLate ? `Arrived after ${settings.lateAfterTime}` : 'QR Scan Check-in',
        smsSent: 0,
        authorizedUids,
        createdByUid: uid,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `attendance/${docId}`);
    }
    await appendAuditLog(authUser, 'QR_SCAN', 'attendance', student.studentUid, `Marked ${status} at ${nowTime}`, authorizedUids);
    return {
      ok: true,
      status,
      checkInTime: nowTime,
      student: {
        id: student.id,
        studentUid: student.studentUid,
        name: student.name,
        fatherName: student.fatherName,
        className: student.className,
        section: student.section,
        rollNumber: student.rollNumber,
        photoDataUrl: student.photoDataUrl,
      },
    } as unknown as T;
  }

  // FEE CHALLANS
  if (cleanUrl === '/api/fee-challans/generate' && method === 'POST') {
    const scope = String(body.scope || 'all');
    const studentId = body.studentId ? Number(body.studentId) : undefined;
    const className = body.className ? String(body.className) : undefined;
    const monthKey = String(body.monthKey || '');
    const dueDate = String(body.dueDate || '');
    const examFee = Number(body.examFee || 0);
    const annualFee = Number(body.annualFee || 0);
    const otherCharges = Number(body.otherCharges || 0);
    const lateFee = Number(body.lateFee || 0);
    const applyAutoLateFee = Boolean(body.applyAutoLateFee);
    const includePreviousBalance = body.includePreviousBalance !== false;

    if (!monthKey || !dueDate) throw new Error('Month and Due Date are required.');

    const [students, existingChallans, settingsSnap] = await Promise.all([
      listCollectionDocs<Student>('students'),
      listCollectionDocs<FeeChallan>('feeChallans'),
      getDoc(doc(db, 'schoolSettings', 'main')),
    ]);
    const settings = settingsSnap.exists() ? (settingsSnap.data() as SchoolSettings) : getDefaultSchoolSettings();

    const targets = students.filter((s) => {
      if (s.status !== 'Active') return false;
      if (scope === 'individual') return s.id === studentId;
      if (scope === 'class') return s.className === className;
      return true;
    });

    const todayIso = new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    const authorizedUids = await getSchoolAuthorizedUids();
    let nextId = nextNumericId(existingChallans);
    let created = 0;

    const batch = writeBatch(db);
    for (const st of targets) {
      if (existingChallans.some((c) => c.studentId === st.id && c.monthKey === monthKey)) continue;
      let prevBal = 0;
      let autoLate = 0;
      const unpaid = existingChallans.filter((c) => c.studentId === st.id && c.status !== 'Paid');
      if (includePreviousBalance) {
        prevBal = unpaid.reduce((acc, c) => acc + Number(c.balanceAmount || 0), 0);
      }
      if (applyAutoLateFee && Number(settings.lateFeePerDay || 0) > 0) {
        const overdue = unpaid
          .filter((c) => c.dueDate < todayIso)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
        if (overdue) {
          const daysLate = Math.max(0, Math.floor((Date.parse(todayIso) - Date.parse(overdue.dueDate)) / 86400000));
          autoLate = daysLate * Number(settings.lateFeePerDay || 0);
        }
      }

      const tuition = Number(st.monthlyFee || 0);
      const disc = Number(st.discount || 0);
      const sch = Number(st.scholarship || 0);
      const extraCharges = otherCharges + lateFee + autoLate;
      const total = Math.max(0, tuition + examFee + annualFee + extraCharges + prevBal - disc - sch);
      const chId = nextId++;
      const challanNo = `CHL-${monthKey.replace('-', '')}-${String(st.id).padStart(3, '0')}`;

      batch.set(doc(db, 'feeChallans', String(chId)), {
        id: chId,
        challanNo,
        studentId: st.id,
        monthKey,
        dueDate,
        tuitionFee: tuition,
        admissionFee: 0,
        examFee,
        annualFee,
        otherCharges: extraCharges,
        previousBalance: prevBal,
        discount: disc,
        scholarship: sch,
        totalAmount: total,
        paidAmount: 0,
        balanceAmount: total,
        status: total === 0 ? 'Paid' : 'Unpaid',
        authorizedUids,
        createdByUid: uid,
        createdAt: now,
        updatedAt: now,
      });
      created += 1;
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'feeChallans');
    }
    await appendAuditLog(authUser, 'GENERATE', 'fee_challans', monthKey, `Generated ${created} fee challans`, authorizedUids);
    return {created} as unknown as T;
  }

  const challanMatch = /^\/api\/fee-challans\/(\d+)$/.exec(cleanUrl);
  if (challanMatch && method === 'PUT') {
    const id = Number(challanMatch[1]);
    const snap = await getDoc(doc(db, 'feeChallans', String(id)));
    if (!snap.exists()) throw new Error('Fee challan not found.');
    const ch = snap.data() as FeeChallan;

    const dueDate = String(body.dueDate ?? ch.dueDate);
    const tuitionFee = Math.max(0, Number(body.tuitionFee ?? ch.tuitionFee));
    const admissionFee = Math.max(0, Number(body.admissionFee ?? ch.admissionFee));
    const examFee = Math.max(0, Number(body.examFee ?? ch.examFee));
    const annualFee = Math.max(0, Number(body.annualFee ?? ch.annualFee));
    const otherCharges = Math.max(0, Number(body.otherCharges ?? ch.otherCharges));
    const previousBalance = Math.max(0, Number(body.previousBalance ?? ch.previousBalance));
    const discount = Math.max(0, Number(body.discount ?? ch.discount));
    const scholarship = Math.max(0, Number(body.scholarship ?? ch.scholarship));
    const paidAmount = Math.max(0, Number(ch.paidAmount ?? 0));
    const totalAmount = Math.max(
      0,
      tuitionFee + admissionFee + examFee + annualFee + otherCharges + previousBalance - discount - scholarship,
    );
    const balanceAmount = Math.max(0, totalAmount - paidAmount);
    const status = balanceAmount <= 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid';

    try {
      await updateDoc(doc(db, 'feeChallans', String(id)), {
        dueDate,
        tuitionFee,
        admissionFee,
        examFee,
        annualFee,
        otherCharges,
        previousBalance,
        discount,
        scholarship,
        totalAmount,
        balanceAmount,
        status,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `feeChallans/${id}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'fee_challans', ch.challanNo, `Updated challan total to PKR ${totalAmount}`);
    return {ok: true, totalAmount, balanceAmount, status} as unknown as T;
  }

  if (challanMatch && method === 'DELETE') {
    const id = Number(challanMatch[1]);
    try {
      await deleteDoc(doc(db, 'feeChallans', String(id)));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `feeChallans/${id}`);
    }
    await appendAuditLog(authUser, 'DELETE', 'fee_challans', id, 'Deleted challan');
    return {ok: true} as unknown as T;
  }

  // FEE PAYMENTS
  if (cleanUrl === '/api/fee-payments' && method === 'POST') {
    const challanId = body.challanId ? Number(body.challanId) : null;
    const studentId = Number(body.studentId || 0);
    const monthKey = String(body.monthKey || new Date().toISOString().slice(0, 7));
    const amountReceived = Number(body.amountReceived || 0);
    const discountGiven = Number(body.discountGiven || 0);
    const paymentDate = String(body.paymentDate || new Date().toISOString().slice(0, 10));
    const paymentMethod = String(body.paymentMethod || 'Cash');
    const remarks = String(body.remarks || '');
    const idempotencyKey = String(body.idempotencyKey || '');

    if (!studentId || amountReceived <= 0) {
      throw new Error('Valid student and positive payment amount are required.');
    }

    const [payments, challans, ledger, students] = await Promise.all([
      listCollectionDocs<FeePayment & {idempotencyKey?: string}>('feePayments'),
      listCollectionDocs<FeeChallan>('feeChallans'),
      listCollectionDocs<LedgerEntry>('ledgerEntries'),
      listCollectionDocs<Student>('students'),
    ]);

    if (idempotencyKey) {
      const dupKey = payments.find((p) => p.idempotencyKey === idempotencyKey);
      if (dupKey) {
        return {
          id: dupKey.id,
          receiptNo: dupKey.receiptNo,
          remainingBalance: dupKey.remainingBalance,
          duplicatePrevented: true,
        } as unknown as T;
      }
    }

    const now = new Date().toISOString();
    const authorizedUids = await getSchoolAuthorizedUids();
    const payId = nextNumericId(payments);
    const receiptNo = `RCP-${monthKey.replace('-', '')}-${String(payId).padStart(4, '0')}`;
    let prevBal = 0;
    let remaining = 0;

    const batch = writeBatch(db);
    if (challanId) {
      const ch = challans.find((c) => c.id === challanId);
      if (ch) {
        if (ch.status === 'Paid' && ch.balanceAmount <= 0) {
          throw new Error(`Challan ${ch.challanNo} is already fully paid.`);
        }
        prevBal = Number(ch.balanceAmount || 0);
        const settled = amountReceived + discountGiven;
        const newPaid = Number(ch.paidAmount || 0) + settled;
        remaining = Math.max(0, Number(ch.totalAmount || 0) - newPaid);
        const newStatus = remaining <= 0 ? 'Paid' : 'Partial';
        batch.update(doc(db, 'feeChallans', ch.docId), {
          paidAmount: newPaid,
          balanceAmount: remaining,
          discount: Number(ch.discount || 0) + discountGiven,
          status: newStatus,
          updatedAt: now,
        });
      }
    } else {
      prevBal = challans
        .filter((c) => c.studentId === studentId && c.status !== 'Paid')
        .reduce((acc, c) => acc + Number(c.balanceAmount || 0), 0);
      remaining = Math.max(0, prevBal - amountReceived - discountGiven);
    }

    batch.set(doc(db, 'feePayments', String(payId)), {
      id: payId,
      receiptNo,
      challanId,
      studentId,
      monthKey,
      amountReceived,
      discountGiven,
      previousBalance: prevBal,
      remainingBalance: remaining,
      paymentDate,
      paymentMethod,
      remarks,
      receivedBy: authUser.fullName || 'Admin',
      idempotencyKey,
      authorizedUids,
      createdByUid: uid,
      createdAt: now,
    });

    const st = students.find((s) => s.id === studentId);
    const ledgerId = nextNumericId(ledger);
    batch.set(doc(db, 'ledgerEntries', String(ledgerId)), {
      id: ledgerId,
      entryDate: paymentDate,
      entryType: 'Income',
      category: 'Student Fee',
      description: `Fee Receipt ${receiptNo} — ${st?.name || `Student #${studentId}`}`,
      amount: amountReceived,
      referenceNo: receiptNo,
      createdBy: authUser.fullName || 'Admin',
      authorizedUids,
      createdByUid: uid,
      createdAt: now,
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `feePayments/${payId}`);
    }
    await appendAuditLog(authUser, 'PAYMENT', 'fee_payments', receiptNo, `Collected PKR ${amountReceived}`, authorizedUids);
    return {id: payId, receiptNo, remainingBalance: remaining} as unknown as T;
  }

  const payMatch = /^\/api\/fee-payments\/(\d+)$/.exec(cleanUrl);
  if (payMatch && method === 'PUT') {
    const id = Number(payMatch[1]);
    const snap = await getDoc(doc(db, 'feePayments', String(id)));
    if (!snap.exists()) throw new Error('Payment receipt not found.');
    const existing = snap.data() as FeePayment;
    try {
      await updateDoc(doc(db, 'feePayments', String(id)), {
        paymentDate: String(body.paymentDate ?? existing.paymentDate),
        paymentMethod: String(body.paymentMethod ?? existing.paymentMethod),
        remarks: String(body.remarks ?? existing.remarks ?? ''),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `feePayments/${id}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'fee_payments', existing.receiptNo, 'Updated receipt details');
    return {ok: true} as unknown as T;
  }

  // STAFF
  if (cleanUrl === '/api/staff' && method === 'POST') {
    const name = String(body.name || '').trim();
    const mobile = String(body.mobile || '').trim();
    const designation = String(body.designation || '').trim();
    if (!name || !mobile || !designation) throw new Error('Name, Mobile, and Designation are required.');

    const existing = await listCollectionDocs<StaffMember>('staff');
    const id = nextNumericId(existing);
    const staffUid = `STF-2026-${String(id).padStart(3, '0')}`;
    const authorizedUids = await getSchoolAuthorizedUids();
    const now = new Date().toISOString();

    try {
      await setDoc(doc(db, 'staff', String(id)), {
        id,
        staffUid,
        name,
        fatherName: String(body.fatherName || ''),
        address: String(body.address || ''),
        photoDataUrl: sanitizeImageString(body.photoDataUrl || ''),
        mobile,
        qualification: String(body.qualification || ''),
        designation,
        subjects: Array.isArray(body.subjects) ? body.subjects.map(String) : [],
        assignedClasses: Array.isArray(body.assignedClasses) ? body.assignedClasses.map(String) : [],
        joiningDate: String(body.joiningDate || now.slice(0, 10)),
        salary: Number(body.salary || 0),
        status: String(body.status || 'Active'),
        authorizedUids,
        createdByUid: uid,
        createdAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `staff/${id}`);
    }
    await appendAuditLog(authUser, 'CREATE', 'staff', staffUid, `Added staff ${name}`, authorizedUids);
    return {ok: true, staffUid} as unknown as T;
  }

  const staffMatch = /^\/api\/staff\/(\d+)$/.exec(cleanUrl);
  if (staffMatch && method === 'PUT') {
    const id = Number(staffMatch[1]);
    const snap = await getDoc(doc(db, 'staff', String(id)));
    if (!snap.exists()) throw new Error('Staff member not found.');
    const existing = snap.data() as StaffMember;
    try {
      await updateDoc(doc(db, 'staff', String(id)), {
        name: String(body.name ?? existing.name),
        fatherName: String(body.fatherName ?? existing.fatherName ?? ''),
        address: String(body.address ?? existing.address ?? ''),
        photoDataUrl: sanitizeImageString(body.photoDataUrl ?? existing.photoDataUrl ?? ''),
        mobile: String(body.mobile ?? existing.mobile),
        qualification: String(body.qualification ?? existing.qualification ?? ''),
        designation: String(body.designation ?? existing.designation),
        subjects: Array.isArray(body.subjects) ? body.subjects.map(String) : existing.subjects || [],
        assignedClasses: Array.isArray(body.assignedClasses)
          ? body.assignedClasses.map(String)
          : existing.assignedClasses || [],
        joiningDate: String(body.joiningDate ?? existing.joiningDate ?? ''),
        salary: Number(body.salary ?? existing.salary ?? 0),
        status: String(body.status ?? existing.status ?? 'Active'),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `staff/${id}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'staff', id, `Updated staff ${String(body.name || id)}`);
    return {ok: true} as unknown as T;
  }

  if (staffMatch && method === 'DELETE') {
    const id = Number(staffMatch[1]);
    const [sAtt, sSal] = await Promise.all([
      listCollectionDocs<StaffAttendanceRecord>('staffAttendance'),
      listCollectionDocs<StaffSalary>('staffSalaries'),
    ]);
    const batch = writeBatch(db);
    sAtt.filter((a) => a.staffId === id).forEach((a) => batch.delete(doc(db, 'staffAttendance', a.docId)));
    sSal.filter((s) => s.staffId === id).forEach((s) => batch.delete(doc(db, 'staffSalaries', s.docId)));
    batch.delete(doc(db, 'staff', String(id)));
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `staff/${id}`);
    }
    await appendAuditLog(authUser, 'DELETE', 'staff', id, 'Deleted staff record');
    return {ok: true} as unknown as T;
  }

  // STAFF ATTENDANCE
  if (cleanUrl === '/api/staff-attendance' && method === 'POST') {
    const date = String(body.date || '');
    const records = Array.isArray(body.records)
      ? (body.records as Array<{staffId: number; status: StaffAttendanceRecord['status']; checkInTime?: string; remarks?: string}>)
      : [];
    if (!date || records.length === 0) throw new Error('Date and staff records required.');
    const existing = await listCollectionDocs<StaffAttendanceRecord>('staffAttendance');
    let nextId = nextNumericId(existing);
    const authorizedUids = await getSchoolAuthorizedUids();
    const batch = writeBatch(db);
    for (const r of records) {
      const docId = `${r.staffId}_${date}`;
      const match = existing.find((e) => e.docId === docId || (e.staffId === r.staffId && e.date === date));
      if (match) {
        batch.update(doc(db, 'staffAttendance', match.docId), {
          status: r.status,
          checkInTime: r.checkInTime || '08:00',
          remarks: r.remarks || '',
        });
      } else {
        batch.set(doc(db, 'staffAttendance', docId), {
          id: nextId++,
          staffId: Number(r.staffId),
          date,
          status: r.status,
          checkInTime: r.checkInTime || '08:00',
          remarks: r.remarks || '',
          authorizedUids,
          createdByUid: uid,
        });
      }
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'staffAttendance');
    }
    await appendAuditLog(authUser, 'SAVE', 'staff_attendance', date, `Saved ${records.length} staff attendance rows`, authorizedUids);
    return {ok: true} as unknown as T;
  }

  // STAFF SALARIES
  if (cleanUrl === '/api/staff-salaries' && method === 'POST') {
    const staffId = Number(body.staffId || 0);
    const monthKey = String(body.monthKey || '');
    const basicSalary = Number(body.basicSalary || 0);
    const allowances = Number(body.allowances || 0);
    const deductions = Number(body.deductions || 0);
    const paymentDate = String(body.paymentDate || new Date().toISOString().slice(0, 10));
    const paymentMethod = String(body.paymentMethod || 'Cash');
    if (!staffId || !monthKey) throw new Error('Staff member and Month are required.');

    const netSalary = Math.max(0, basicSalary + allowances - deductions);
    const [salaries, ledger, staffList] = await Promise.all([
      listCollectionDocs<StaffSalary>('staffSalaries'),
      listCollectionDocs<LedgerEntry>('ledgerEntries'),
      listCollectionDocs<StaffMember>('staff'),
    ]);
    const id = nextNumericId(salaries);
    const receiptNo = `SAL-${monthKey.replace('-', '')}-${String(id).padStart(3, '0')}`;
    const now = new Date().toISOString();
    const authorizedUids = await getSchoolAuthorizedUids();
    const stf = staffList.find((s) => s.id === staffId);
    const ledgerId = nextNumericId(ledger);

    const batch = writeBatch(db);
    batch.set(doc(db, 'staffSalaries', String(id)), {
      id,
      receiptNo,
      staffId,
      monthKey,
      basicSalary,
      allowances,
      deductions,
      netSalary,
      paymentDate,
      paymentMethod,
      status: 'Paid',
      authorizedUids,
      createdByUid: uid,
      createdAt: now,
    });
    batch.set(doc(db, 'ledgerEntries', String(ledgerId)), {
      id: ledgerId,
      entryDate: paymentDate,
      entryType: 'Expense',
      category: 'Staff Salary',
      description: `Salary ${receiptNo} — ${stf?.name || `Staff #${staffId}`}`,
      amount: netSalary,
      referenceNo: receiptNo,
      createdBy: authUser.fullName || 'Admin',
      authorizedUids,
      createdByUid: uid,
      createdAt: now,
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `staffSalaries/${id}`);
    }
    await appendAuditLog(authUser, 'PAY_SALARY', 'staff_salaries', receiptNo, `Paid PKR ${netSalary}`, authorizedUids);
    return {ok: true, receiptNo, netSalary} as unknown as T;
  }

  const salaryMatch = /^\/api\/staff-salaries\/(\d+)$/.exec(cleanUrl);
  if (salaryMatch && method === 'PUT') {
    const id = Number(salaryMatch[1]);
    const snap = await getDoc(doc(db, 'staffSalaries', String(id)));
    if (!snap.exists()) throw new Error('Salary slip not found.');
    const existing = snap.data() as StaffSalary;
    const basicSalary = Math.max(0, Number(body.basicSalary ?? existing.basicSalary));
    const allowances = Math.max(0, Number(body.allowances ?? existing.allowances));
    const deductions = Math.max(0, Number(body.deductions ?? existing.deductions));
    const netSalary = Math.max(0, basicSalary + allowances - deductions);
    const paymentDate = String(body.paymentDate ?? existing.paymentDate);
    const paymentMethod = String(body.paymentMethod ?? existing.paymentMethod);

    const ledger = await listCollectionDocs<LedgerEntry>('ledgerEntries');
    const batch = writeBatch(db);
    batch.update(doc(db, 'staffSalaries', String(id)), {
      basicSalary,
      allowances,
      deductions,
      netSalary,
      paymentDate,
      paymentMethod,
    });
    const linkedLedger = ledger.find((l) => l.referenceNo === existing.receiptNo);
    if (linkedLedger) {
      batch.update(doc(db, 'ledgerEntries', linkedLedger.docId), {
        amount: netSalary,
        entryDate: paymentDate,
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `staffSalaries/${id}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'staff_salaries', existing.receiptNo, `Updated salary to PKR ${netSalary}`);
    return {ok: true, netSalary} as unknown as T;
  }

  // EXAMS & MARKS
  if (cleanUrl === '/api/exams' && method === 'POST') {
    if (!body.name || !body.className || !body.startDate || !body.endDate) {
      throw new Error('Exam name, class, start date, and end date are required.');
    }
    const existing = await listCollectionDocs<Exam>('exams');
    const id = nextNumericId(existing);
    const authorizedUids = await getSchoolAuthorizedUids();
    try {
      await setDoc(doc(db, 'exams', String(id)), {
        id,
        name: String(body.name),
        academicSession: String(body.academicSession || '2026-2027'),
        className: String(body.className),
        section: String(body.section || 'All'),
        startDate: String(body.startDate),
        endDate: String(body.endDate),
        timings: String(body.timings || '09:00 AM - 12:00 PM'),
        totalMarksDefault: Number(body.totalMarksDefault || 100),
        notes: String(body.notes || ''),
        timetable: Array.isArray(body.timetable) ? body.timetable : [],
        authorizedUids,
        createdByUid: uid,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `exams/${id}`);
    }
    await appendAuditLog(authUser, 'CREATE', 'exams', id, `Created exam ${String(body.name)}`, authorizedUids);
    return {id} as unknown as T;
  }

  const examMatch = /^\/api\/exams\/(\d+)$/.exec(cleanUrl);
  if (examMatch && method === 'PUT') {
    const id = Number(examMatch[1]);
    try {
      await updateDoc(doc(db, 'exams', String(id)), {
        name: String(body.name || ''),
        academicSession: String(body.academicSession || '2026-2027'),
        className: String(body.className || ''),
        section: String(body.section || 'All'),
        startDate: String(body.startDate || ''),
        endDate: String(body.endDate || ''),
        timings: String(body.timings || ''),
        totalMarksDefault: Number(body.totalMarksDefault || 100),
        notes: String(body.notes || ''),
        timetable: Array.isArray(body.timetable) ? body.timetable : [],
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `exams/${id}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'exams', id, `Updated exam #${id}`);
    return {ok: true} as unknown as T;
  }

  if (examMatch && method === 'DELETE') {
    const id = Number(examMatch[1]);
    const marks = await listCollectionDocs<ExamMark>('examMarks');
    const batch = writeBatch(db);
    marks.filter((m) => m.examId === id).forEach((m) => batch.delete(doc(db, 'examMarks', m.docId)));
    batch.delete(doc(db, 'exams', String(id)));
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `exams/${id}`);
    }
    await appendAuditLog(authUser, 'DELETE', 'exams', id, 'Deleted exam');
    return {ok: true} as unknown as T;
  }

  if (cleanUrl === '/api/exam-marks' && method === 'POST') {
    const examId = Number(body.examId || 0);
    const entries = Array.isArray(body.entries)
      ? (body.entries as Array<{studentId: number; subject: string; totalMarks: number; obtainedMarks: number; remarks?: string}>)
      : [];
    if (!examId || entries.length === 0) throw new Error('Exam ID and marks entries are required.');
    for (const e of entries) {
      if (Number(e.obtainedMarks) > Number(e.totalMarks) || Number(e.obtainedMarks) < 0) {
        throw new Error(`Obtained marks for ${e.subject} must be between 0 and ${e.totalMarks}.`);
      }
    }
    const existing = await listCollectionDocs<ExamMark>('examMarks');
    let nextId = nextNumericId(existing);
    const authorizedUids = await getSchoolAuthorizedUids();
    const now = new Date().toISOString();
    const batch = writeBatch(db);
    for (const e of entries) {
      const safeSubject = e.subject.replace(/[^a-zA-Z0-9_-]/g, '_');
      const docId = `${examId}_${e.studentId}_${safeSubject}`;
      const match = existing.find(
        (m) => m.docId === docId || (m.examId === examId && m.studentId === e.studentId && m.subject === e.subject),
      );
      if (match) {
        batch.update(doc(db, 'examMarks', match.docId), {
          totalMarks: Number(e.totalMarks),
          obtainedMarks: Number(e.obtainedMarks),
          remarks: e.remarks || '',
          updatedAt: now,
        });
      } else {
        batch.set(doc(db, 'examMarks', docId), {
          id: nextId++,
          examId,
          studentId: Number(e.studentId),
          subject: e.subject,
          totalMarks: Number(e.totalMarks),
          obtainedMarks: Number(e.obtainedMarks),
          remarks: e.remarks || '',
          authorizedUids,
          createdByUid: uid,
          updatedAt: now,
        });
      }
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'examMarks');
    }
    await appendAuditLog(authUser, 'SAVE', 'exam_marks', examId, `Saved ${entries.length} mark entries`, authorizedUids);
    return {ok: true, count: entries.length} as unknown as T;
  }

  // CERTIFICATES
  if (cleanUrl === '/api/certificates' && method === 'POST') {
    const studentId = Number(body.studentId || 0);
    const certType = String(body.certType || '');
    if (!studentId || !certType) throw new Error('Student and Certificate Type are required.');
    const existing = await listCollectionDocs<CertificateRecord>('certificates');
    const id = nextNumericId(existing);
    const certNo = `CERT-2026-${String(id).padStart(4, '0')}`;
    const now = new Date().toISOString();
    const authorizedUids = await getSchoolAuthorizedUids();
    try {
      await setDoc(doc(db, 'certificates', String(id)), {
        id,
        certNo,
        studentId,
        certType,
        issueDate: String(body.issueDate || now.slice(0, 10)),
        details: String(body.details || ''),
        issuedBy: authUser.fullName || 'Principal',
        authorizedUids,
        createdByUid: uid,
        createdAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `certificates/${id}`);
    }
    await appendAuditLog(authUser, 'ISSUE', 'certificates', certNo, `Issued ${certType}`, authorizedUids);
    return {ok: true, certNo} as unknown as T;
  }

  const certMatch = /^\/api\/certificates\/(\d+)$/.exec(cleanUrl);
  if (certMatch && method === 'PUT') {
    const id = Number(certMatch[1]);
    const snap = await getDoc(doc(db, 'certificates', String(id)));
    if (!snap.exists()) throw new Error('Certificate record not found.');
    const existing = snap.data() as CertificateRecord;
    try {
      await updateDoc(doc(db, 'certificates', String(id)), {
        studentId: Number(body.studentId ?? existing.studentId),
        certType: String(body.certType ?? existing.certType),
        issueDate: String(body.issueDate ?? existing.issueDate),
        details: String(body.details ?? existing.details ?? ''),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `certificates/${id}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'certificates', existing.certNo, 'Updated certificate');
    return {ok: true} as unknown as T;
  }

  if (certMatch && method === 'DELETE') {
    const id = Number(certMatch[1]);
    try {
      await deleteDoc(doc(db, 'certificates', String(id)));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `certificates/${id}`);
    }
    return {ok: true} as unknown as T;
  }

  // TIMETABLE
  if (cleanUrl === '/api/timetable' && method === 'POST') {
    const existing = await listCollectionDocs<TimetableSlot>('timetable');
    const id = nextNumericId(existing);
    const authorizedUids = await getSchoolAuthorizedUids();
    try {
      await setDoc(doc(db, 'timetable', String(id)), {
        id,
        className: String(body.className || ''),
        section: String(body.section || 'A'),
        dayOfWeek: String(body.dayOfWeek || 'Monday'),
        periodNo: Number(body.periodNo || 1),
        startTime: String(body.startTime || '08:00'),
        endTime: String(body.endTime || '08:45'),
        subject: String(body.subject || ''),
        teacherId: body.teacherId ? Number(body.teacherId) : null,
        room: String(body.room || ''),
        authorizedUids,
        createdByUid: uid,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `timetable/${id}`);
    }
    return {ok: true} as unknown as T;
  }

  const ttMatch = /^\/api\/timetable\/(\d+)$/.exec(cleanUrl);
  if (ttMatch && method === 'PUT') {
    const id = Number(ttMatch[1]);
    try {
      await updateDoc(doc(db, 'timetable', String(id)), {
        className: String(body.className || ''),
        section: String(body.section || 'A'),
        dayOfWeek: String(body.dayOfWeek || 'Monday'),
        periodNo: Number(body.periodNo || 1),
        startTime: String(body.startTime || '08:00'),
        endTime: String(body.endTime || '08:45'),
        subject: String(body.subject || ''),
        teacherId: body.teacherId ? Number(body.teacherId) : null,
        room: String(body.room || ''),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `timetable/${id}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'timetable', id, `Updated timetable period #${id}`);
    return {ok: true} as unknown as T;
  }

  if (ttMatch && method === 'DELETE') {
    const id = Number(ttMatch[1]);
    try {
      await deleteDoc(doc(db, 'timetable', String(id)));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `timetable/${id}`);
    }
    return {ok: true} as unknown as T;
  }

  // HOMEWORK & STUDENT NOTICES
  if (cleanUrl === '/api/homework' && method === 'POST') {
    const itemType = body.itemType === 'notice' ? 'notice' : 'homework';
    const className = String(body.className || (itemType === 'notice' ? 'All Classes' : '')).trim();
    const section = String(body.section || (itemType === 'notice' ? 'All' : 'A')).trim();
    const subject = String(body.subject || (itemType === 'notice' ? 'General Notice' : '')).trim();
    const title = String(body.title || '').trim();
    const description = String(body.description || '').trim();
    const dueDate = String(body.dueDate || new Date().toISOString().slice(0, 10)).trim();
    if (!className || !subject || !title) {
      throw new Error('Class, Subject/Category, and Title are required.');
    }
    const existing = await listCollectionDocs<HomeworkItem>('homework');
    const id = nextNumericId(existing);
    const authorizedUids = await getSchoolAuthorizedUids();
    try {
      await setDoc(doc(db, 'homework', String(id)), {
        id,
        itemType,
        className,
        section,
        subject,
        title,
        description,
        dueDate,
        assignedBy: authUser.fullName || 'Teacher',
        authorizedUids,
        createdByUid: uid,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `homework/${id}`);
    }
    await appendAuditLog(authUser, 'CREATE', 'homework', title, `Created ${itemType}: ${title}`, authorizedUids);
    return {ok: true} as unknown as T;
  }

  const hwMatch = /^\/api\/homework\/(\d+)$/.exec(cleanUrl);
  if (hwMatch && method === 'PUT') {
    const id = Number(hwMatch[1]);
    const itemType = body.itemType === 'notice' ? 'notice' : 'homework';
    const className = String(body.className || '').trim();
    const section = String(body.section || (itemType === 'notice' ? 'All' : 'A')).trim();
    const subject = String(body.subject || (itemType === 'notice' ? 'General Notice' : '')).trim();
    const title = String(body.title || '').trim();
    const description = String(body.description || '').trim();
    const dueDate = String(body.dueDate || '').trim();
    if (!className || !subject || !title) {
      throw new Error('Class, Subject/Category, and Title are required.');
    }
    try {
      await updateDoc(doc(db, 'homework', String(id)), {
        itemType,
        className,
        section,
        subject,
        title,
        description,
        dueDate,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `homework/${id}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'homework', id, `Updated ${itemType} ${title}`);
    return {ok: true} as unknown as T;
  }

  if (hwMatch && method === 'DELETE') {
    const id = Number(hwMatch[1]);
    try {
      await deleteDoc(doc(db, 'homework', String(id)));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `homework/${id}`);
    }
    return {ok: true} as unknown as T;
  }

  // SMS LOGS
  if (cleanUrl === '/api/sms' && method === 'POST') {
    const recipients = Array.isArray(body.recipients)
      ? (body.recipients as Array<{name: string; phone: string; message: string; channel: 'SMS' | 'WhatsApp'; studentId?: number | null}>)
      : [];
    if (recipients.length === 0) throw new Error('At least one recipient is required.');
    const [existingLogs, existingAttendance, settingsSnap] = await Promise.all([
      listCollectionDocs<SmsLog>('smsLogs'),
      listCollectionDocs<AttendanceRecord>('attendance'),
      getDoc(doc(db, 'schoolSettings', 'main')),
    ]);
    const settings = settingsSnap.exists() ? (settingsSnap.data() as SchoolSettings) : getDefaultSchoolSettings();
    const gatewayUrl = sanitizeUrl(settings.smsGatewayUrl || '');
    const hasGateway = Boolean(gatewayUrl);
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const authorizedUids = await getSchoolAuthorizedUids();
    let nextId = nextNumericId(existingLogs);
    let sentViaGateway = 0;

    const batch = writeBatch(db);
    for (const r of recipients) {
      let status = r.channel === 'WhatsApp' ? 'Prepared for WhatsApp' : 'Prepared for Device SMS';
      if (hasGateway && r.channel === 'SMS') {
        try {
          const resp = await fetch(gatewayUrl, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({to: r.phone, message: r.message}),
          });
          status = resp.ok ? 'Sent via Gateway' : `Gateway Error (${resp.status})`;
          if (resp.ok) sentViaGateway += 1;
        } catch {
          status = 'Gateway Unreachable — Prepared';
        }
      }
      const id = nextId++;
      batch.set(doc(db, 'smsLogs', String(id)), {
        id,
        recipientName: r.name,
        recipientPhone: r.phone,
        channel: r.channel,
        message: r.message,
        status,
        studentId: r.studentId ?? null,
        authorizedUids,
        createdByUid: uid,
        createdAt: now,
      });
      if (r.studentId) {
        const attMatch = existingAttendance.find((a) => a.studentId === r.studentId && a.date === today);
        if (attMatch) {
          batch.update(doc(db, 'attendance', attMatch.docId), {smsSent: 1});
        }
      }
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'smsLogs');
    }
    return {ok: true, count: recipients.length, hasGateway, sentViaGateway} as unknown as T;
  }

  // LEDGER
  if (cleanUrl === '/api/ledger' && method === 'POST') {
    if (!body.category || !body.description || Number(body.amount) <= 0) {
      throw new Error('Category, description, and positive amount are required.');
    }
    const existing = await listCollectionDocs<LedgerEntry>('ledgerEntries');
    const id = nextNumericId(existing);
    const now = new Date().toISOString();
    const authorizedUids = await getSchoolAuthorizedUids();
    try {
      await setDoc(doc(db, 'ledgerEntries', String(id)), {
        id,
        entryDate: String(body.entryDate || now.slice(0, 10)),
        entryType: body.entryType === 'Expense' ? 'Expense' : 'Income',
        category: String(body.category),
        description: String(body.description),
        amount: Number(body.amount),
        referenceNo: String(body.referenceNo || ''),
        createdBy: authUser.fullName || 'Admin',
        authorizedUids,
        createdByUid: uid,
        createdAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `ledgerEntries/${id}`);
    }
    await appendAuditLog(authUser, 'CREATE', 'ledger_entries', String(body.category), `${body.entryType}: PKR ${body.amount}`, authorizedUids);
    return {ok: true} as unknown as T;
  }

  const ledgerMatch = /^\/api\/ledger\/(\d+)$/.exec(cleanUrl);
  if (ledgerMatch && method === 'PUT') {
    const id = Number(ledgerMatch[1]);
    if (!body.category || !body.description || Number(body.amount) <= 0) {
      throw new Error('Category, description, and positive amount are required.');
    }
    try {
      await updateDoc(doc(db, 'ledgerEntries', String(id)), {
        entryDate: String(body.entryDate || new Date().toISOString().slice(0, 10)),
        entryType: body.entryType === 'Expense' ? 'Expense' : 'Income',
        category: String(body.category),
        description: String(body.description),
        amount: Number(body.amount),
        referenceNo: String(body.referenceNo || ''),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `ledgerEntries/${id}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'ledger_entries', id, `Updated ledger entry #${id}`);
    return {ok: true} as unknown as T;
  }

  if (ledgerMatch && method === 'DELETE') {
    const id = Number(ledgerMatch[1]);
    try {
      await deleteDoc(doc(db, 'ledgerEntries', String(id)));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `ledgerEntries/${id}`);
    }
    return {ok: true} as unknown as T;
  }

  // CALENDAR
  if (cleanUrl === '/api/calendar' && method === 'POST') {
    if (!body.title || !body.eventDate) throw new Error('Event title and date are required.');
    const existing = await listCollectionDocs<CalendarEvent>('calendarEvents');
    const id = nextNumericId(existing);
    const authorizedUids = await getSchoolAuthorizedUids();
    try {
      await setDoc(doc(db, 'calendarEvents', String(id)), {
        id,
        title: String(body.title),
        eventDate: String(body.eventDate),
        endDate: String(body.endDate || body.eventDate),
        category: String(body.category || 'Academic'),
        description: String(body.description || ''),
        authorizedUids,
        createdByUid: uid,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `calendarEvents/${id}`);
    }
    return {ok: true} as unknown as T;
  }

  const calMatch = /^\/api\/calendar\/(\d+)$/.exec(cleanUrl);
  if (calMatch && method === 'PUT') {
    const id = Number(calMatch[1]);
    if (!body.title || !body.eventDate) throw new Error('Event title and date are required.');
    try {
      await updateDoc(doc(db, 'calendarEvents', String(id)), {
        title: String(body.title),
        eventDate: String(body.eventDate),
        endDate: String(body.endDate || body.eventDate),
        category: String(body.category || 'Academic'),
        description: String(body.description || ''),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `calendarEvents/${id}`);
    }
    await appendAuditLog(authUser, 'UPDATE', 'calendar_events', id, `Updated event ${String(body.title)}`);
    return {ok: true} as unknown as T;
  }

  if (calMatch && method === 'DELETE') {
    const id = Number(calMatch[1]);
    try {
      await deleteDoc(doc(db, 'calendarEvents', String(id)));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `calendarEvents/${id}`);
    }
    return {ok: true} as unknown as T;
  }

  // VERIFY QR / CODE
  const verifyMatch = /^\/api\/verify\/(.+)$/.exec(cleanUrl);
  if (verifyMatch && method === 'GET') {
    const raw = decodeURIComponent(verifyMatch[1]).trim();
    let code = raw;
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as {uid?: string; certNo?: string; receiptNo?: string; challanNo?: string; staffUid?: string};
        code = parsed.certNo || parsed.uid || parsed.staffUid || parsed.challanNo || parsed.receiptNo || raw;
      } catch {
        // keep raw
      }
    }
    const upper = code.toUpperCase();
    const data = await loadErpBootstrap(authUser);

    const student = data.students.find(
      (s) => s.studentUid.toUpperCase() === upper || s.admissionNo.toUpperCase() === upper,
    );
    if (student) {
      return {
        verified: true,
        recordType: 'Student Identity Card',
        code: student.studentUid,
        title: student.name,
        subtitle: `S/D of ${student.fatherName} · ${student.className} (${student.section}) · Roll ${student.rollNumber}`,
        status: student.status,
        photoDataUrl: student.photoDataUrl || '',
        details: `Admission #: ${student.admissionNo}`,
      } as unknown as T;
    }

    const cert = data.certificates.find((c) => c.certNo.toUpperCase() === upper);
    if (cert) {
      const cst = data.students.find((s) => s.id === cert.studentId);
      return {
        verified: true,
        recordType: cert.certType,
        code: cert.certNo,
        title: cst?.name || `Student #${cert.studentId}`,
        subtitle: `S/D of ${cst?.fatherName || '-'} · ${cst?.className || ''} (${cst?.section || ''})`,
        status: `Issued ${cert.issueDate}`,
        details: cert.details || `Issued by ${cert.issuedBy}`,
      } as unknown as T;
    }

    const staffMember = data.staff.find((s) => s.staffUid.toUpperCase() === upper);
    if (staffMember) {
      return {
        verified: true,
        recordType: 'Faculty & Staff ID Card',
        code: staffMember.staffUid,
        title: staffMember.name,
        subtitle: `${staffMember.designation} (${staffMember.qualification || 'Staff'})`,
        status: staffMember.status,
        photoDataUrl: staffMember.photoDataUrl || '',
        details: `Contact: ${staffMember.mobile}`,
      } as unknown as T;
    }

    const receipt = data.feePayments.find((p) => p.receiptNo.toUpperCase() === upper);
    if (receipt) {
      const pst = data.students.find((s) => s.id === receipt.studentId);
      return {
        verified: true,
        recordType: 'Official Fee Receipt',
        code: receipt.receiptNo,
        title: pst?.name || `Student #${receipt.studentId}`,
        subtitle: `Month ${receipt.monthKey} · Paid PKR ${Number(receipt.amountReceived).toLocaleString()}`,
        status: `Paid on ${receipt.paymentDate}`,
        details: `Method: ${receipt.paymentMethod} · Received by ${receipt.receivedBy}`,
      } as unknown as T;
    }

    const challan = data.feeChallans.find((c) => c.challanNo.toUpperCase() === upper);
    if (challan) {
      const chst = data.students.find((s) => s.id === challan.studentId);
      return {
        verified: true,
        recordType: 'Monthly Fee Challan',
        code: challan.challanNo,
        title: chst?.name || `Student #${challan.studentId}`,
        subtitle: `Month ${challan.monthKey} · Total PKR ${Number(challan.totalAmount).toLocaleString()}`,
        status: challan.status,
        details: `Balance Due: PKR ${Number(challan.balanceAmount).toLocaleString()} · Due: ${challan.dueDate}`,
      } as unknown as T;
    }

    throw new Error(`No authentic record matched code "${code}".`);
  }

  // BACKUP & RESTORE
  if (cleanUrl === '/api/backup/export' && method === 'GET') {
    const data = await loadErpBootstrap(authUser);
    const {checksumSha256: _ignored, ...rest} = data;
    const checksumSha256 = await computeSha256Hex(JSON.stringify(rest));
    return {...rest, checksumSha256} as unknown as T;
  }

  if (cleanUrl === '/api/backup/restore' && method === 'POST') {
    const parsed = body as unknown as FullBackupData;
    if (!parsed?.settings || !Array.isArray(parsed.students)) {
      throw new Error('Invalid backup JSON format.');
    }
    return (await restoreFullBackupToFirestore(parsed, authUser)) as unknown as T;
  }

  if (cleanUrl === '/api/backup/export-encrypted' && method === 'POST') {
    const passphrase = String(body.passphrase || '');
    if (passphrase.length < 4) throw new Error('Passphrase must be at least 4 characters.');
    const data = await loadErpBootstrap(authUser);
    const {checksumSha256: _ignored, ...rest} = data;
    const checksumSha256 = await computeSha256Hex(JSON.stringify(rest));
    const envelope = await encryptWithPassphrase(JSON.stringify({...rest, checksumSha256}), passphrase);
    return envelope as unknown as T;
  }

  if (cleanUrl === '/api/backup/restore-encrypted' && method === 'POST') {
    const passphrase = String(body.passphrase || '');
    const envelope = body.envelope as Record<string, unknown>;
    if (!envelope || passphrase.length < 4) throw new Error('Encrypted file and passphrase required.');
    const plainText = await decryptWithPassphrase(envelope, passphrase);
    const parsed = JSON.parse(plainText) as FullBackupData;
    return (await restoreFullBackupToFirestore(parsed, authUser)) as unknown as T;
  }

  if (cleanUrl === '/api/backup/verify' && method === 'POST') {
    let target: Record<string, unknown> = body;
    let encrypted = false;
    if (body.envelope && typeof body.envelope === 'object') {
      encrypted = true;
      const passphrase = String(body.passphrase || '');
      if (passphrase.length < 4) {
        return {valid: false, checksumMatch: false, encrypted: true, error: 'Passphrase required to verify encrypted backup.'} as unknown as T;
      }
      const plainText = await decryptWithPassphrase(body.envelope as Record<string, unknown>, passphrase);
      target = JSON.parse(plainText) as Record<string, unknown>;
    }
    const {checksumSha256, ...rest} = target;
    const checksumMatch =
      typeof checksumSha256 === 'string' && checksumSha256
        ? (await computeSha256Hex(JSON.stringify(rest))) === checksumSha256
        : null;
    return {
      valid: Boolean(target.settings && Array.isArray(target.students)) && checksumMatch !== false,
      checksumMatch,
      encrypted,
      exportedAt: String(target.exportedAt || ''),
      schoolName: String(target.schoolName || ''),
      counts: {
        students: Array.isArray(target.students) ? target.students.length : 0,
        staff: Array.isArray(target.staff) ? target.staff.length : 0,
        feeChallans: Array.isArray(target.feeChallans) ? target.feeChallans.length : 0,
        feePayments: Array.isArray(target.feePayments) ? target.feePayments.length : 0,
        exams: Array.isArray(target.exams) ? target.exams.length : 0,
      },
    } as unknown as T;
  }

  if (cleanUrl === '/api/backup/import-photos' && method === 'POST') {
    const fileBase64 = String(body.fileBase64 || '');
    if (!fileBase64) throw new Error('Missing ZIP payload.');
    const bin = atob(fileBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const zip = await JSZip.loadAsync(bytes);
    const [students, staff] = await Promise.all([
      listCollectionDocs<Student>('students'),
      listCollectionDocs<StaffMember>('staff'),
    ]);

    let studentsUpdated = 0;
    let staffUpdated = 0;
    let logoUpdated = false;
    const batch = writeBatch(db);

    for (const [name, entry] of Object.entries(zip.files)) {
      if (entry.dir) continue;
      const b64 = await entry.async('base64');
      const ext = name.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
      const dataUrl = `data:image/${ext};base64,${b64}`;
      if (dataUrl.length > 340000) continue;
      if (name.startsWith('school-logo.')) {
        batch.update(doc(db, 'schoolSettings', 'main'), {logoDataUrl: dataUrl, updatedAt: new Date().toISOString()});
        logoUpdated = true;
      } else if (name.startsWith('students/')) {
        const uidPart = name.replace(/^students\//, '').replace(/\.[^.]+$/, '');
        const match = students.find((s) => s.studentUid === uidPart);
        if (match) {
          batch.update(doc(db, 'students', match.docId), {photoDataUrl: dataUrl});
          studentsUpdated += 1;
        }
      } else if (name.startsWith('staff/')) {
        const uidPart = name.replace(/^staff\//, '').replace(/\.[^.]+$/, '');
        const match = staff.find((s) => s.staffUid === uidPart);
        if (match) {
          batch.update(doc(db, 'staff', match.docId), {photoDataUrl: dataUrl});
          staffUpdated += 1;
        }
      }
    }
    await batch.commit();
    return {studentsUpdated, staffUpdated, logoUpdated} as unknown as T;
  }

  if (cleanUrl === '/api/backup/daily') {
    const key = 'pakflag_firestore_snapshots_v1';
    const raw = localStorage.getItem(key);
    const existing: Array<{fileName: string; sizeBytes: number; modifiedAt: string}> = raw ? JSON.parse(raw) : [];
    if (method === 'POST') {
      const data = await loadErpBootstrap(authUser);
      const json = JSON.stringify(data);
      const snapName = `pakflag-cloud-${new Date().toISOString().slice(0, 10)}.json`;
      const updated = [
        {fileName: snapName, sizeBytes: json.length, modifiedAt: new Date().toISOString()},
        ...existing.filter((x) => x.fileName !== snapName),
      ].slice(0, 14);
      localStorage.setItem(key, JSON.stringify(updated));
      return {backups: updated} as unknown as T;
    }
    return {backups: existing} as unknown as T;
  }

  if (cleanUrl === '/api/sync/remote' && method === 'POST') {
    const data = await loadErpBootstrap(authUser);
    const url = sanitizeUrl(data.settings.cloudSyncUrl || '');
    if (!url) throw new Error('Configure a valid Cloud Sync Webhook URL in School Settings first.');
    const resp = await fetch(url, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(data),
    });
    if (!resp.ok) throw new Error(`Remote sync endpoint returned HTTP ${resp.status}.`);
    return {syncedAt: new Date().toISOString(), studentCount: data.students.length} as unknown as T;
  }

  throw new Error(`Unsupported Firestore ERP operation: ${method} ${cleanUrl}`);
}
