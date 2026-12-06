import {doc, getDoc, onSnapshot, type Unsubscribe} from 'firebase/firestore';
import {db, handleFirestoreError, mapFriendlyErrorMessage, OperationType} from './firebase';
import {fetchAppControlStatus} from './firestoreErp';
import {computeExamResultsForClass} from './grades';
import type {
  AttendanceRecord,
  CalendarEvent,
  Exam,
  ExamMark,
  FeeChallan,
  FeePayment,
  FullBackupData,
  GradingRule,
  HomeworkItem,
  Student,
  StudentStatus,
} from '../types/erp';

const SAVED_PARENT_PORTAL_KEY = 'pakflag_verified_parent_portal_v1';
const VERIFIER_SALT = 'pf_verify_v1:';

export interface PublicParentPortalStudentSummary {
  id: number;
  studentUid: string;
  admissionNo: string;
  rollNumber: string;
  name: string;
  fatherName: string;
  className: string;
  section: string;
  photoDataUrl: string;
  status: StudentStatus;
}

export interface PublicParentPortalSchoolInfo {
  schoolName: string;
  principalName: string;
  campusPhone: string;
  address: string;
  academicSession: string;
  currency: string;
  logoDataUrl: string;
  passingPercentage: number;
  gradingRules: GradingRule[];
}

export interface PublicParentPortalDoc {
  studentUid: string;
  student: PublicParentPortalStudentSummary;
  verifierHashes: string[];
  schoolInfo: PublicParentPortalSchoolInfo;
  attendance: AttendanceRecord[];
  feeChallans: FeeChallan[];
  feePayments: FeePayment[];
  exams: Exam[];
  examMarks: ExamMark[];
  examPositions: Record<string, {position: number; totalStudents: number}>;
  homework: HomeworkItem[];
  notices: HomeworkItem[];
  calendarEvents: CalendarEvent[];
  updatedAt: string;
  createdByUid: string;
}

export interface SavedVerifiedParentSession {
  studentUid: string;
  verifierHash: string;
  studentName?: string;
  className?: string;
  savedAt: string;
}

export interface ParentPortalDeepLinkParams {
  openParentPortal: boolean;
  studentId: string;
  sampleModeRequested: boolean;
}

export function normalizeStudentUidKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
}

export function isValidStudentUidFormat(raw: string): boolean {
  const norm = normalizeStudentUidKey(raw);
  return /^[A-Z0-9_-]{2,64}$/.test(norm);
}

/**
 * Pure-JS SHA-256 fallback so phone/DOB verification works identically in both
 * HTTPS contexts (crypto.subtle) and local HTTP test environments.
 */
function sha256HexSyncFallback(ascii: string): string {
  const rightRotate = (value: number, amount: number) =>
    (value >>> amount) | (value << (32 - amount));

  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  const lengthProperty = 'length';
  let result = '';
  const words: number[] = [];
  const utf8 = unescape(encodeURIComponent(ascii));
  const asciiBitLength = utf8[lengthProperty] * 8;

  const hash: number[] = [];
  const k: number[] = [];
  let primeCounter = 0;
  const isComposite: Record<number, number> = {};

  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = candidate;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  let padded = utf8 + '\x80';
  while ((padded[lengthProperty] % 64) - 56) padded += '\x00';
  for (let i = 0; i < padded[lengthProperty]; i++) {
    const j = padded.charCodeAt(i);
    if (j >> 8) return '';
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words[lengthProperty]] = (asciiBitLength / maxWord) | 0;
  words[words[lengthProperty]] = asciiBitLength;

  for (let j = 0; j < words[lengthProperty]; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash[7] = hash[6];
      hash[6] = hash[5];
      hash[5] = hash[4];
      hash[4] = (hash[3] + temp1) | 0;
      hash[3] = hash[2];
      hash[2] = hash[1];
      hash[1] = hash[0];
      hash[0] = (temp1 + temp2) | 0;
    }
    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

export async function hashVerifierString(rawCandidate: string): Promise<string> {
  const value = `${VERIFIER_SALT}${rawCandidate}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // fall through to sync implementation
    }
  }
  return sha256HexSyncFallback(value);
}

export function extractVerifierCandidates(raw: string): string[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];
  const set = new Set<string>();

  // Exact trimmed lowercase
  set.add(trimmed.toLowerCase());

  // Phone digit normalizations
  const digits = trimmed.replace(/[^\d]/g, '');
  if (digits.length >= 7) {
    set.add(digits);
    if (digits.startsWith('0092') && digits.length >= 13) {
      set.add(`0${digits.slice(4)}`);
      set.add(digits.slice(2));
      set.add(digits.slice(4));
    } else if (digits.startsWith('92') && digits.length >= 12) {
      set.add(`0${digits.slice(2)}`);
      set.add(digits.slice(2));
    } else if (digits.startsWith('0') && digits.length >= 10) {
      set.add(`92${digits.slice(1)}`);
      set.add(digits.slice(1));
    }
    if (digits.length >= 10) {
      set.add(digits.slice(-10));
    }
  }

  // Date of birth normalizations (YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const mm = m.padStart(2, '0');
    const dd = d.padStart(2, '0');
    set.add(`${y}-${mm}-${dd}`);
    set.add(`${dd}-${mm}-${y}`);
    set.add(`${dd}/${mm}/${y}`);
  }
  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    const mm = m.padStart(2, '0');
    const dd = d.padStart(2, '0');
    set.add(`${y}-${mm}-${dd}`);
    set.add(`${dd}-${mm}-${y}`);
    set.add(`${dd}/${mm}/${y}`);
  }

  return Array.from(set);
}

export async function buildStudentVerifierHashes(student: Student): Promise<string[]> {
  const candidates = new Set<string>();
  const sources = [
    student.fatherMobile,
    student.whatsappNumber,
    student.emergencyContact,
    student.motherMobile,
    student.dob,
  ];
  for (const s of sources) {
    if (!s) continue;
    for (const c of extractVerifierCandidates(s)) {
      candidates.add(c);
    }
  }
  const hashes = new Set<string>();
  for (const c of candidates) {
    hashes.add(await hashVerifierString(c));
    if (hashes.size >= 24) break;
  }
  return Array.from(hashes);
}

export async function buildPublicParentPortalDoc(
  student: Student,
  data: FullBackupData,
  createdByUid: string,
): Promise<PublicParentPortalDoc> {
  const studentUid = normalizeStudentUidKey(student.studentUid);
  const verifierHashes = await buildStudentVerifierHashes(student);

  const attendance = [...data.attendance]
    .filter((a) => a.studentId === student.id)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .slice(0, 120);

  const feeChallans = [...data.feeChallans]
    .filter((c) => c.studentId === student.id)
    .sort((a, b) => b.id - a.id)
    .slice(0, 48);

  const feePayments = [...data.feePayments]
    .filter((p) => p.studentId === student.id)
    .sort((a, b) => b.id - a.id)
    .slice(0, 48);

  const exams = [...data.exams]
    .filter((ex) => ex.className === student.className)
    .sort((a, b) => b.id - a.id)
    .slice(0, 20);

  const examIds = new Set(exams.map((ex) => ex.id));
  const examMarks = [...data.examMarks]
    .filter((m) => m.studentId === student.id && examIds.has(m.examId))
    .slice(0, 200);

  const classStudents = data.students.filter(
    (s) => s.status === 'Active' && s.className === student.className,
  );
  const examPositions: Record<string, {position: number; totalStudents: number}> = {};
  for (const ex of exams) {
    const classResults = computeExamResultsForClass(
      classStudents.some((s) => s.id === student.id) ? classStudents : [student, ...classStudents],
      ex,
      data.examMarks,
      data.settings.gradingRules,
      data.settings.passingPercentage,
    );
    const mine = classResults.find((r) => r.student.id === student.id);
    if (mine) {
      examPositions[String(ex.id)] = {
        position: mine.position,
        totalStudents: classResults.length,
      };
    }
  }

  const homework = [...data.homework]
    .filter(
      (h) =>
        h.itemType !== 'notice' &&
        h.className === student.className &&
        (h.section === 'All' || h.section === student.section),
    )
    .sort((a, b) => b.id - a.id)
    .slice(0, 40);

  const notices = [...data.homework]
    .filter(
      (h) =>
        h.itemType === 'notice' &&
        (h.className === 'All Classes' || h.className === student.className) &&
        (h.section === 'All' || h.section === student.section),
    )
    .sort((a, b) => b.id - a.id)
    .slice(0, 30);

  const calendarEvents = [...data.calendarEvents]
    .sort((a, b) => b.eventDate.localeCompare(a.eventDate))
    .slice(0, 20);

  return {
    studentUid,
    student: {
      id: student.id,
      studentUid,
      admissionNo: student.admissionNo,
      rollNumber: student.rollNumber,
      name: student.name,
      fatherName: student.fatherName,
      className: student.className,
      section: student.section,
      photoDataUrl: student.photoDataUrl || '',
      status: student.status,
    },
    verifierHashes,
    schoolInfo: {
      schoolName: data.settings.schoolName,
      principalName: data.settings.principalName,
      campusPhone: data.settings.campusPhone,
      address: data.settings.address,
      academicSession: data.settings.academicSession,
      currency: data.settings.currency,
      logoDataUrl: data.settings.logoDataUrl || '',
      passingPercentage: data.settings.passingPercentage,
      gradingRules: data.settings.gradingRules,
    },
    attendance,
    feeChallans,
    feePayments,
    exams,
    examMarks,
    examPositions,
    homework,
    notices,
    calendarEvents,
    updatedAt: new Date().toISOString(),
    createdByUid,
  };
}

export function portalDocToFullBackupData(portalDoc: PublicParentPortalDoc): FullBackupData {
  const {student, schoolInfo} = portalDoc;
  const studentRecord: Student = {
    id: student.id,
    studentUid: student.studentUid,
    admissionNo: student.admissionNo,
    rollNumber: student.rollNumber,
    name: student.name,
    fatherName: student.fatherName,
    motherName: '',
    dob: '',
    gender: 'Male',
    photoDataUrl: student.photoDataUrl || '',
    className: student.className,
    section: student.section,
    admissionDate: '',
    fatherMobile: '',
    motherMobile: '',
    whatsappNumber: '',
    address: '',
    previousSchool: '',
    monthlyFee: 0,
    admissionFee: 0,
    discount: 0,
    scholarship: 0,
    emergencyContact: '',
    status: student.status,
    createdAt: portalDoc.updatedAt,
    updatedAt: portalDoc.updatedAt,
  };

  return {
    version: '2.0.0-parent-portal',
    exportedAt: portalDoc.updatedAt,
    schoolName: schoolInfo.schoolName,
    settings: {
      id: 1,
      schoolName: schoolInfo.schoolName,
      principalName: schoolInfo.principalName,
      campusPhone: schoolInfo.campusPhone,
      address: schoolInfo.address,
      academicSession: schoolInfo.academicSession,
      currency: schoolInfo.currency || 'PKR',
      timezone: 'Asia/Karachi',
      language: 'en',
      theme: 'light',
      logoDataUrl: schoolInfo.logoDataUrl || '/school-logo.png',
      classes: [student.className],
      sections: [student.section],
      subjects: [],
      feeStructure: {},
      schoolStartTime: '08:00',
      lateAfterTime: '08:15',
      schoolEndTime: '13:30',
      passingPercentage: schoolInfo.passingPercentage ?? 33,
      gradingRules: schoolInfo.gradingRules || [],
      templates: {
        resultCardHeader: 'Official Academic Progress Report',
        resultCardFooter: 'Verified by Examination Controller — Pak Flag Public School.',
        idCardBackInstructions: '',
        rollSlipInstructions: '',
        feeReceiptFooter: 'Verified Official Record.',
        certificateFooter: '',
        showWatermark: true,
      },
      smsTemplates: {
        absentEn: '',
        absentUr: '',
        feeReminderEn: '',
        feeReminderUr: '',
        resultPublishedEn: '',
      },
      smsGatewayUrl: '',
      updatedAt: portalDoc.updatedAt,
    },
    students: [studentRecord],
    attendance: portalDoc.attendance || [],
    feeChallans: portalDoc.feeChallans || [],
    feePayments: portalDoc.feePayments || [],
    staff: [],
    staffAttendance: [],
    staffSalaries: [],
    exams: portalDoc.exams || [],
    examMarks: portalDoc.examMarks || [],
    certificates: [],
    timetable: [],
    homework: [...(portalDoc.notices || []), ...(portalDoc.homework || [])],
    smsLogs: [],
    ledgerEntries: [],
    calendarEvents: portalDoc.calendarEvents || [],
    auditLogs: [],
  };
}

export function getSavedVerifiedParentSession(): SavedVerifiedParentSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SAVED_PARENT_PORTAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedVerifiedParentSession;
    if (
      parsed &&
      typeof parsed.studentUid === 'string' &&
      typeof parsed.verifierHash === 'string' &&
      isValidStudentUidFormat(parsed.studentUid)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveVerifiedParentSession(session: SavedVerifiedParentSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SAVED_PARENT_PORTAL_KEY, JSON.stringify(session));
  } catch {
    // ignore storage failures
  }
}

export function clearSavedVerifiedParentSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVED_PARENT_PORTAL_KEY);
  } catch {
    // ignore
  }
}

export function parseParentPortalUrlParams(): ParentPortalDeepLinkParams {
  if (typeof window === 'undefined') {
    return {openParentPortal: false, studentId: '', sampleModeRequested: false};
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const portal = (params.get('portal') || '').trim().toLowerCase();
    const studentId = normalizeStudentUidKey(
      params.get('studentId') || params.get('studentUid') || '',
    );
    const mode = (params.get('mode') || '').trim().toLowerCase();
    const openParentPortal =
      portal === 'parent' || portal === 'parents' || Boolean(studentId);
    return {
      openParentPortal,
      studentId: isValidStudentUidFormat(studentId) ? studentId : '',
      sampleModeRequested: mode === 'sample' || mode === 'demo',
    };
  } catch {
    return {openParentPortal: false, studentId: '', sampleModeRequested: false};
  }
}

export function buildParentPortalShareUrl(studentUid?: string): string {
  if (typeof window === 'undefined') return '?portal=parent';
  try {
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('portal', 'parent');
    if (studentUid && isValidStudentUidFormat(studentUid)) {
      url.searchParams.set('studentId', normalizeStudentUidKey(studentUid));
    }
    // If running inside Capacitor local origin, keep relative web path or clean origin URL
    return url.toString();
  } catch {
    return studentUid
      ? `?portal=parent&studentId=${encodeURIComponent(normalizeStudentUidKey(studentUid))}`
      : '?portal=parent';
  }
}

export type ParentLookupResult =
  | {
      status: 'verified';
      portalDoc: PublicParentPortalDoc;
      verifierHash: string;
    }
  | {
      status: 'not_found' | 'verification_failed' | 'locked';
      message: string;
    };

async function fetchRawParentPortalDoc(studentUid: string): Promise<PublicParentPortalDoc | null> {
  const path = `parentPortals/${studentUid}`;
  try {
    const snap = await getDoc(doc(db, 'parentPortals', studentUid));
    if (!snap.exists()) return null;
    return snap.data() as PublicParentPortalDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function lookupPublicParentPortal(input: {
  studentUid: string;
  verifierInput?: string;
  savedVerifierHash?: string;
}): Promise<ParentLookupResult> {
  const normalizedUid = normalizeStudentUidKey(input.studentUid);
  if (!isValidStudentUidFormat(normalizedUid)) {
    return {
      status: 'not_found',
      message: 'Please enter a valid Student ID (for example: PF-2026-0001).',
    };
  }

  try {
    const control = await fetchAppControlStatus();
    if (control.isLocked || control.isExpired) {
      return {
        status: 'locked',
        message:
          control.reason ||
          'School portal access is temporarily locked by the Administrator. Showing Demo preview only.',
      };
    }
  } catch {
    // Allow lookup attempt if offline/cached
  }

  let docData: PublicParentPortalDoc | null = null;
  try {
    docData = await fetchRawParentPortalDoc(normalizedUid);
  } catch (err) {
    const friendly = mapFriendlyErrorMessage(err);
    return {
      status: 'not_found',
      message: `Unable to load Student ID ${normalizedUid} right now (${friendly}).`,
    };
  }

  if (!docData) {
    return {
      status: 'not_found',
      message: `No published child portal matched Student ID "${normalizedUid}". Ask the school office to confirm your Student ID, or explore Sample (Farzi) Demo Data below.`,
    };
  }

  const allowedHashes = new Set(docData.verifierHashes || []);
  if (input.savedVerifierHash && allowedHashes.has(input.savedVerifierHash)) {
    return {
      status: 'verified',
      portalDoc: docData,
      verifierHash: input.savedVerifierHash,
    };
  }

  const candidates = extractVerifierCandidates(input.verifierInput || '');
  if (candidates.length === 0) {
    return {
      status: 'verification_failed',
      message: 'Enter the registered Parent Mobile Number or Student Date of Birth (YYYY-MM-DD) to unlock this child record.',
    };
  }

  for (const c of candidates) {
    const h = await hashVerifierString(c);
    if (allowedHashes.has(h)) {
      return {
        status: 'verified',
        portalDoc: docData,
        verifierHash: h,
      };
    }
  }

  return {
    status: 'verification_failed',
    message:
      'Parent Mobile Number or Date of Birth did not match our school record for this Student ID. Real student records remain protected.',
  };
}

export function subscribePublicParentPortal(
  studentUid: string,
  verifierHash: string,
  onPortalDoc: (docData: PublicParentPortalDoc) => void,
  onRevokedOrError?: (reason: string) => void,
): Unsubscribe {
  const normalizedUid = normalizeStudentUidKey(studentUid);
  const path = `parentPortals/${normalizedUid}`;
  return onSnapshot(
    doc(db, 'parentPortals', normalizedUid),
    (snap) => {
      if (!snap.exists()) {
        onRevokedOrError?.('This student portal record is no longer available.');
        return;
      }
      const data = snap.data() as PublicParentPortalDoc;
      if (!Array.isArray(data.verifierHashes) || !data.verifierHashes.includes(verifierHash)) {
        onRevokedOrError?.('Parent verification changed on school record. Please verify again.');
        return;
      }
      onPortalDoc(data);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onRevokedOrError?.(mapFriendlyErrorMessage(wrapped));
      }
    },
  );
}
