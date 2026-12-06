export type UserRole = 'admin' | 'teacher' | 'accountant' | 'attendance_operator' | 'parent';

export type LanguageMode = 'en' | 'ur';
export type ThemeMode = 'light' | 'dark';

export type NavModuleId =
  | 'dashboard'
  | 'students'
  | 'new-admission'
  | 'attendance'
  | 'fee-management'
  | 'fee-challans'
  | 'payment-receipts'
  | 'teachers-staff'
  | 'staff-attendance'
  | 'salary-management'
  | 'examinations'
  | 'marks-entry'
  | 'result-cards'
  | 'roll-number-slips'
  | 'id-cards'
  | 'certificates'
  | 'timetable'
  | 'homework'
  | 'sms-notifications'
  | 'parents-portal'
  | 'accounts-ledger'
  | 'reports-hub'
  | 'school-calendar'
  | 'backup-restore'
  | 'school-settings';

export interface GradingRule {
  grade: string;
  minPercentage: number;
  remarks: string;
  pass: boolean;
}

export interface SubjectConfig {
  code: string;
  totalMarks: number;
  passMarks: number;
  enabled: boolean;
  assignedClasses: string[];
}

export interface IdCardDesignConfig {
  headerBgHex: string;
  accentHex: string;
  fontSizeScale: number;
  showDob: boolean;
  showAdmissionNo: boolean;
  showPhone: boolean;
  showFatherName: boolean;
  showValidity: boolean;
  photoWidthMm: number;
  qrSizeMm: number;
}

export interface ResultCardDesignConfig {
  preset: 'Primary' | 'Middle' | 'Secondary';
  primaryHex: string;
  accentHex: string;
  fontScale: number;
  showPassMarks: boolean;
  showPercentage: boolean;
  showGrade: boolean;
  showStatus: boolean;
  showRemarks: boolean;
  showAttendance: boolean;
  showQr: boolean;
  logoSizeMm: number;
  photoWidthMm: number;
}

export interface DocumentTemplatesConfig {
  resultCardHeader: string;
  resultCardFooter: string;
  idCardBackInstructions: string;
  rollSlipInstructions: string;
  feeReceiptFooter: string;
  certificateFooter: string;
  showWatermark: boolean;
  idCardConfig?: IdCardDesignConfig;
  resultCardConfig?: ResultCardDesignConfig;
}

export interface SmsTemplatesConfig {
  absentEn: string;
  absentUr: string;
  feeReminderEn: string;
  feeReminderUr: string;
  resultPublishedEn: string;
}

export interface SchoolSettings {
  id: number;
  schoolName: string;
  principalName: string;
  campusPhone: string;
  address: string;
  academicSession: string;
  currency: string;
  timezone: string;
  language: LanguageMode;
  theme: ThemeMode;
  logoDataUrl: string;
  classes: string[];
  classCapacities?: Record<string, number>;
  disabledClasses?: string[];
  sections: string[];
  subjects: string[];
  subjectConfigs?: Record<string, SubjectConfig>;
  feeStructure: Record<string, { monthlyFee: number; admissionFee: number; examFee: number; annualFee: number }>;
  lateFeePerDay?: number;
  autoGenerateMonthlyFees?: boolean;
  schoolStartTime: string;
  lateAfterTime: string;
  schoolEndTime: string;
  passingPercentage: number;
  gradingRules: GradingRule[];
  templates: DocumentTemplatesConfig;
  smsTemplates: SmsTemplatesConfig;
  smsGatewayUrl: string;
  smsGatewayApiKeySet?: boolean;
  cloudSyncUrl?: string;
  cloudSyncKeySet?: boolean;
  updatedAt: string;
}

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  linkedStaffId?: number | null;
  linkedStudentId?: number | null;
}

export interface UserAccountRow extends AuthUser {
  active: number;
  createdAt: string;
}

export type StudentStatus = 'Active' | 'Promoted' | 'Withdrawn';

export interface Student {
  id: number;
  studentUid: string;
  admissionNo: string;
  rollNumber: string;
  name: string;
  fatherName: string;
  motherName: string;
  dob: string;
  gender: 'Male' | 'Female' | 'Other';
  photoDataUrl: string;
  bFormNumber?: string;
  bFormDataUrl?: string;
  bFormUpdatedAt?: string;
  className: string;
  section: string;
  admissionDate: string;
  fatherMobile: string;
  motherMobile: string;
  whatsappNumber: string;
  address: string;
  previousSchool: string;
  monthlyFee: number;
  admissionFee: number;
  discount: number;
  scholarship: number;
  emergencyContact: string;
  status: StudentStatus;
  createdAt: string;
  updatedAt: string;
}

export type AttendanceStatus = 'Present' | 'Absent' | 'Leave' | 'Late' | 'Half Day';

export interface AttendanceRecord {
  id: number;
  studentId: number;
  date: string;
  status: AttendanceStatus;
  checkInTime: string;
  source: 'manual' | 'qr';
  remarks: string;
  smsSent: number;
  createdAt: string;
}

export interface FeeChallan {
  id: number;
  challanNo: string;
  studentId: number;
  monthKey: string;
  dueDate: string;
  tuitionFee: number;
  admissionFee: number;
  examFee: number;
  annualFee: number;
  otherCharges: number;
  previousBalance: number;
  discount: number;
  scholarship: number;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  status: 'Unpaid' | 'Partial' | 'Paid';
  createdAt: string;
  updatedAt: string;
}

export type PaymentMethod = 'Cash' | 'Bank Transfer' | 'JazzCash' | 'EasyPaisa' | 'Cheque';

export interface FeePayment {
  id: number;
  receiptNo: string;
  challanId: number | null;
  studentId: number;
  monthKey: string;
  amountReceived: number;
  discountGiven: number;
  previousBalance: number;
  remainingBalance: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  remarks: string;
  receivedBy: string;
  createdAt: string;
}

export interface StaffMember {
  id: number;
  staffUid: string;
  name: string;
  fatherName?: string;
  address?: string;
  photoDataUrl: string;
  mobile: string;
  qualification: string;
  designation: string;
  subjects: string[];
  assignedClasses: string[];
  joiningDate: string;
  salary: number;
  status: 'Active' | 'Inactive';
  createdAt: string;
}

export interface StaffAttendanceRecord {
  id: number;
  staffId: number;
  date: string;
  status: AttendanceStatus;
  checkInTime: string;
  remarks: string;
}

export interface StaffSalary {
  id: number;
  receiptNo: string;
  staffId: number;
  monthKey: string;
  basicSalary: number;
  allowances: number;
  deductions: number;
  netSalary: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  status: 'Paid' | 'Pending';
  createdAt: string;
}

export interface ExamTimetableItem {
  subject: string;
  examDate: string;
  startTime: string;
  endTime: string;
  totalMarks: number;
}

export interface Exam {
  id: number;
  name: string;
  academicSession: string;
  className: string;
  section: string;
  startDate: string;
  endDate: string;
  timings: string;
  totalMarksDefault: number;
  notes?: string;
  timetable: ExamTimetableItem[];
  createdAt: string;
}

export interface ExamMark {
  id: number;
  examId: number;
  studentId: number;
  subject: string;
  totalMarks: number;
  obtainedMarks: number;
  remarks: string;
  updatedAt: string;
}

export type CertificateType =
  | 'Character Certificate'
  | 'School Leaving Certificate'
  | 'Bonafide Certificate'
  | 'Merit Certificate'
  | 'Fee Clearance Certificate';

export interface CertificateRecord {
  id: number;
  certNo: string;
  studentId: number;
  certType: CertificateType;
  issueDate: string;
  details: string;
  issuedBy: string;
  createdAt: string;
}

export interface TimetableSlot {
  id: number;
  className: string;
  section: string;
  dayOfWeek: string;
  periodNo: number;
  startTime: string;
  endTime: string;
  subject: string;
  teacherId: number | null;
  room: string;
}

export interface HomeworkItem {
  id: number;
  itemType?: 'homework' | 'notice';
  className: string;
  section: string;
  subject: string;
  title: string;
  description: string;
  dueDate: string;
  assignedBy: string;
  createdAt: string;
}

export interface SmsLog {
  id: number;
  recipientName: string;
  recipientPhone: string;
  channel: 'SMS' | 'WhatsApp';
  message: string;
  status: string;
  studentId: number | null;
  createdAt: string;
}

export interface LedgerEntry {
  id: number;
  entryDate: string;
  entryType: 'Income' | 'Expense';
  category: string;
  description: string;
  amount: number;
  referenceNo: string;
  createdBy: string;
  createdAt: string;
}

export interface CalendarEvent {
  id: number;
  title: string;
  eventDate: string;
  endDate: string;
  category: 'Holiday' | 'Exam' | 'Meeting' | 'Sports' | 'Parent-Teacher' | 'Academic';
  description: string;
  createdAt: string;
}

export interface AuditLog {
  id: number;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export type SyncStateStatus =
  | 'online'
  | 'offline'
  | 'saved-local'
  | 'waiting-sync'
  | 'syncing'
  | 'sync-complete'
  | 'sync-failed';

export interface SyncConflictItem {
  id: string;
  label: string;
  method: string;
  url: string;
  reason: string;
  body: unknown;
  createdAt: string;
}

export interface FullBackupData {
  version: string;
  exportedAt: string;
  checksumSha256?: string;
  schoolName: string;
  settings: SchoolSettings;
  students: Student[];
  attendance: AttendanceRecord[];
  feeChallans: FeeChallan[];
  feePayments: FeePayment[];
  staff: StaffMember[];
  staffAttendance: StaffAttendanceRecord[];
  staffSalaries: StaffSalary[];
  exams: Exam[];
  examMarks: ExamMark[];
  certificates: CertificateRecord[];
  timetable: TimetableSlot[];
  homework: HomeworkItem[];
  smsLogs: SmsLog[];
  ledgerEntries: LedgerEntry[];
  calendarEvents: CalendarEvent[];
  auditLogs: AuditLog[];
}
