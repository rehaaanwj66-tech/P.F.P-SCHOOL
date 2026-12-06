/**
 * Adversarial Security Rules Verification Specification ("Dirty Dozen" Payloads)
 * Maps each attack vector from security_spec.md to the exact Firestore rule invariant blocking it.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid?: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Student Read',
    operation: 'get',
    path: '/students/1',
    auth: null,
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Bootstrapped Admin Spoof',
    operation: 'update',
    path: '/schoolSettings/main',
    auth: { uid: 'spoof-uid', email: 'rehaaanwj66@gmail.com', email_verified: false },
    payload: { schoolName: 'Hacked School' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow Ghost Field on Student Create',
    operation: 'create',
    path: '/students/99',
    auth: { uid: 'teacher-1', email: 'teacher@school.pk', email_verified: true },
    payload: {
      id: 99,
      studentUid: 'PF-2026-0099',
      admissionNo: 'ADM-1099',
      rollNumber: '99',
      name: 'Ali',
      fatherName: 'Khan',
      className: 'Class 5',
      section: 'A',
      status: 'Active',
      authorizedUids: ['teacher-1'],
      createdByUid: 'teacher-1',
      createdAt: '2026-12-04T00:00:00.000Z',
      updatedAt: '2026-12-04T00:00:00.000Z',
      ghostPrivilegeFlag: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Self Role Escalation on User Profile',
    operation: 'update',
    path: '/users/teacher-1',
    auth: { uid: 'teacher-1', email: 'teacher@school.pk', email_verified: true },
    payload: { role: 'admin', active: 1 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Post-Setup Admin Marker Forgery',
    operation: 'create',
    path: '/admins/attacker-1',
    auth: { uid: 'attacker-1', email: 'attacker@example.com', email_verified: true },
    payload: { uid: 'attacker-1', email: 'attacker@example.com', createdAt: '2026-12-04T00:00:00.000Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Non-Admin Remote Lock Tampering',
    operation: 'update',
    path: '/appControl/status',
    auth: { uid: 'teacher-1', email: 'teacher@school.pk', email_verified: true },
    payload: { isLocked: false },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'ID Poisoning & 1MB String Exhaustion',
    operation: 'create',
    path: `/students/${'x'.repeat(200)}`,
    auth: { uid: 'teacher-1', email: 'teacher@school.pk', email_verified: true },
    payload: { name: 'A'.repeat(500) },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Creator UID Spoofing on Homework',
    operation: 'create',
    path: '/homework/5',
    auth: { uid: 'teacher-1', email: 'teacher@school.pk', email_verified: true },
    payload: {
      id: 5,
      itemType: 'notice',
      className: 'All Classes',
      section: 'All',
      subject: 'General Notice',
      title: 'Holiday',
      dueDate: '2026-12-05',
      assignedBy: 'Principal',
      authorizedUids: ['teacher-1'],
      createdByUid: 'admin-uid-spoof',
      createdAt: '2026-12-04T00:00:00.000Z',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Immutable createdAt Mutation on Student',
    operation: 'update',
    path: '/students/1',
    auth: { uid: 'teacher-1', email: 'teacher@school.pk', email_verified: true },
    payload: { createdAt: '1999-01-01T00:00:00.000Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Parent Marking Own Fee Challan Paid',
    operation: 'update',
    path: '/feeChallans/1',
    auth: { uid: 'parent-1', email: 'parent@example.com', email_verified: true },
    payload: { status: 'Paid', paidAmount: 5000, balanceAmount: 0 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Non-Admin Mutating Terminal Paid Fee Challan',
    operation: 'update',
    path: '/feeChallans/1',
    auth: { uid: 'accountant-1', email: 'acc@school.pk', email_verified: true },
    payload: { status: 'Unpaid', balanceAmount: 3000 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unfiltered User Directory PII Scraping',
    operation: 'list',
    path: '/users',
    auth: { uid: 'parent-1', email: 'parent@example.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
];
