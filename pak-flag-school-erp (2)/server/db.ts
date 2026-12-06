import crypto from 'crypto';
import fs from 'fs';
import JSZip from 'jszip';
import path from 'path';
import initSqlJs, {Database, SqlValue} from 'sql.js';
import type {FullBackupData, SchoolSettings} from '../src/types/erp';

const DATA_DIR = process.env.ERP_DATA_DIR
  ? path.resolve(process.env.ERP_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const DB_FILE = path.join(DATA_DIR, 'pakflag_erp.sqlite');

let dbInstance: Database | null = null;
let sqlModule: Awaited<ReturnType<typeof initSqlJs>> | null = null;

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, {recursive: true});
  if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, {recursive: true});
}

function getDefaultLogoDataUrl(): string {
  try {
    const logoPath = path.resolve(process.cwd(), 'public', 'school-logo.png');
    if (fs.existsSync(logoPath)) {
      const buf = fs.readFileSync(logoPath);
      return `data:image/png;base64,${buf.toString('base64')}`;
    }
  } catch {
    // ignore fallback
  }
  return '';
}

export function getDefaultSettings(): Omit<SchoolSettings, 'updatedAt'> {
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
    logoDataUrl: getDefaultLogoDataUrl(),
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
  };
}

export function persistDb() {
  if (!dbInstance) return;
  ensureDirs();
  const binary = dbInstance.export();
  const tempFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tempFile, Buffer.from(binary));
  fs.renameSync(tempFile, DB_FILE);
}

async function ensureSqlModule() {
  if (sqlModule) return sqlModule;
  const wasmPath = path.resolve(
    process.cwd(),
    'node_modules',
    'sql.js',
    'dist',
    'sql-wasm.wasm',
  );
  sqlModule = await initSqlJs({
    locateFile: () => wasmPath,
  });
  return sqlModule;
}

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;
  ensureDirs();
  const SQL = await ensureSqlModule();
  if (fs.existsSync(DB_FILE)) {
    const fileBuf = fs.readFileSync(DB_FILE);
    if (fileBuf.length < 16 || fileBuf.subarray(0, 15).toString('ascii') !== 'SQLite format 3') {
      throw new Error(
        `Database file at "${DB_FILE}" is invalid or corrupted. Refusing to initialize an empty database. Restore from a verified backup in data/backups/.`,
      );
    }
    try {
      const opened = new SQL.Database(fileBuf);
      opened.exec('SELECT count(*) FROM sqlite_master;');
      dbInstance = opened;
    } catch (err) {
      throw new Error(
        `Existing SQLite database could not be opened (${(err as Error).message}). Refusing to start an empty database.`,
      );
    }
  } else {
    dbInstance = new SQL.Database();
  }
  initSchema(dbInstance);
  seedInitialData(dbInstance);
  migrateDefaultSubjects(dbInstance);
  persistDb();
  ensureDailyBackup();
  return dbInstance;
}

function migrateDefaultSubjects(db: Database) {
  const migrated = queryOne<{value: string}>(db, "SELECT value FROM meta WHERE key = 'migrated_quran_subject'");
  if (migrated?.value === '1') return;
  const row = queryOne<{subjects_json: string}>(db, 'SELECT subjects_json FROM school_settings WHERE id = 1');
  if (row?.subjects_json) {
    try {
      const subjects = JSON.parse(String(row.subjects_json)) as string[];
      if (Array.isArray(subjects) && !subjects.some((s) => s.toLowerCase().includes('quran'))) {
        const islIdx = subjects.findIndex((s) => s.toLowerCase() === 'islamiat');
        if (islIdx >= 0) {
          subjects.splice(islIdx + 1, 0, 'Translation of Holy Quran');
        } else {
          subjects.push('Translation of Holy Quran');
        }
        runExec(db, 'UPDATE school_settings SET subjects_json = ?, updated_at = ? WHERE id = 1', [
          JSON.stringify(subjects),
          new Date().toISOString(),
        ]);
      }
    } catch {
      // ignore malformed JSON
    }
  }
  runExec(db, "INSERT OR REPLACE INTO meta (key, value) VALUES ('migrated_quran_subject', '1')");
}

export function queryAll<T = Record<string, unknown>>(
  db: Database,
  sql: string,
  params: SqlValue[] = [],
): T[] {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as unknown as T);
  }
  stmt.free();
  return rows;
}

export function queryOne<T = Record<string, unknown>>(
  db: Database,
  sql: string,
  params: SqlValue[] = [],
): T | null {
  const rows = queryAll<T>(db, sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export function runExec(db: Database, sql: string, params: SqlValue[] = []): void {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  stmt.step();
  stmt.free();
}

function ensureColumn(db: Database, table: string, column: string, definition: string) {
  const cols = queryAll<{name: string}>(db, `PRAGMA table_info(${table})`);
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

function initSchema(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS school_settings (
      id INTEGER PRIMARY KEY,
      school_name TEXT NOT NULL,
      principal_name TEXT NOT NULL,
      campus_phone TEXT NOT NULL,
      address TEXT NOT NULL,
      academic_session TEXT NOT NULL,
      currency TEXT NOT NULL,
      timezone TEXT NOT NULL,
      language TEXT NOT NULL,
      theme TEXT NOT NULL,
      logo_data_url TEXT NOT NULL,
      classes_json TEXT NOT NULL,
      sections_json TEXT NOT NULL,
      subjects_json TEXT NOT NULL,
      fee_structure_json TEXT NOT NULL,
      school_start_time TEXT NOT NULL,
      late_after_time TEXT NOT NULL,
      school_end_time TEXT NOT NULL,
      passing_percentage INTEGER NOT NULL,
      grading_rules_json TEXT NOT NULL,
      templates_json TEXT NOT NULL,
      sms_templates_json TEXT NOT NULL,
      sms_gateway_url TEXT NOT NULL DEFAULT '',
      sms_gateway_api_key TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL,
      linked_staff_id INTEGER,
      linked_student_id INTEGER,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_uid TEXT NOT NULL UNIQUE,
      admission_no TEXT NOT NULL UNIQUE,
      roll_number TEXT NOT NULL,
      name TEXT NOT NULL,
      father_name TEXT NOT NULL,
      mother_name TEXT NOT NULL DEFAULT '',
      dob TEXT NOT NULL DEFAULT '',
      gender TEXT NOT NULL DEFAULT 'Male',
      photo_data_url TEXT NOT NULL DEFAULT '',
      class_name TEXT NOT NULL,
      section TEXT NOT NULL DEFAULT 'A',
      admission_date TEXT NOT NULL,
      father_mobile TEXT NOT NULL,
      mother_mobile TEXT NOT NULL DEFAULT '',
      whatsapp_number TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      previous_school TEXT NOT NULL DEFAULT '',
      monthly_fee REAL NOT NULL DEFAULT 0,
      admission_fee REAL NOT NULL DEFAULT 0,
      discount REAL NOT NULL DEFAULT 0,
      scholarship REAL NOT NULL DEFAULT 0,
      emergency_contact TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      check_in_time TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'manual',
      remarks TEXT NOT NULL DEFAULT '',
      sms_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(student_id, date)
    );

    CREATE TABLE IF NOT EXISTS fee_challans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challan_no TEXT NOT NULL UNIQUE,
      student_id INTEGER NOT NULL,
      month_key TEXT NOT NULL,
      due_date TEXT NOT NULL,
      tuition_fee REAL NOT NULL DEFAULT 0,
      admission_fee REAL NOT NULL DEFAULT 0,
      exam_fee REAL NOT NULL DEFAULT 0,
      annual_fee REAL NOT NULL DEFAULT 0,
      other_charges REAL NOT NULL DEFAULT 0,
      previous_balance REAL NOT NULL DEFAULT 0,
      discount REAL NOT NULL DEFAULT 0,
      scholarship REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      balance_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Unpaid',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fee_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      challan_id INTEGER,
      student_id INTEGER NOT NULL,
      month_key TEXT NOT NULL,
      amount_received REAL NOT NULL,
      discount_given REAL NOT NULL DEFAULT 0,
      previous_balance REAL NOT NULL DEFAULT 0,
      remaining_balance REAL NOT NULL DEFAULT 0,
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      received_by TEXT NOT NULL DEFAULT 'Admin',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_uid TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      photo_data_url TEXT NOT NULL DEFAULT '',
      mobile TEXT NOT NULL,
      qualification TEXT NOT NULL DEFAULT '',
      designation TEXT NOT NULL,
      subjects_json TEXT NOT NULL DEFAULT '[]',
      assigned_classes_json TEXT NOT NULL DEFAULT '[]',
      joining_date TEXT NOT NULL,
      salary REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      check_in_time TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      UNIQUE(staff_id, date)
    );

    CREATE TABLE IF NOT EXISTS staff_salaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      staff_id INTEGER NOT NULL,
      month_key TEXT NOT NULL,
      basic_salary REAL NOT NULL DEFAULT 0,
      allowances REAL NOT NULL DEFAULT 0,
      deductions REAL NOT NULL DEFAULT 0,
      net_salary REAL NOT NULL DEFAULT 0,
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      status TEXT NOT NULL DEFAULT 'Paid',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      academic_session TEXT NOT NULL,
      class_name TEXT NOT NULL,
      section TEXT NOT NULL DEFAULT 'All',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      timings TEXT NOT NULL,
      total_marks_default INTEGER NOT NULL DEFAULT 100,
      timetable_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exam_marks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      subject TEXT NOT NULL,
      total_marks REAL NOT NULL DEFAULT 100,
      obtained_marks REAL NOT NULL DEFAULT 0,
      remarks TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(exam_id, student_id, subject)
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cert_no TEXT NOT NULL UNIQUE,
      student_id INTEGER NOT NULL,
      cert_type TEXT NOT NULL,
      issue_date TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      issued_by TEXT NOT NULL DEFAULT 'Principal',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS timetable (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_name TEXT NOT NULL,
      section TEXT NOT NULL,
      day_of_week TEXT NOT NULL,
      period_no INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      subject TEXT NOT NULL,
      teacher_id INTEGER,
      room TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS homework (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_type TEXT NOT NULL DEFAULT 'homework',
      class_name TEXT NOT NULL,
      section TEXT NOT NULL,
      subject TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      due_date TEXT NOT NULL,
      assigned_by TEXT NOT NULL DEFAULT 'Teacher',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sms_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_name TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      channel TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL,
      student_id INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_date TEXT NOT NULL,
      entry_type TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      reference_no TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT 'Admin',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calendar_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  // Idempotent column migrations for existing databases
  ensureColumn(db, 'school_settings', 'class_capacities_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn(db, 'school_settings', 'disabled_classes_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'school_settings', 'subject_configs_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn(db, 'school_settings', 'late_fee_per_day', 'REAL NOT NULL DEFAULT 0');
  ensureColumn(db, 'school_settings', 'auto_generate_monthly_fees', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'school_settings', 'cloud_sync_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'school_settings', 'cloud_sync_key', "TEXT NOT NULL DEFAULT ''");

  ensureColumn(db, 'staff', 'father_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'staff', 'address', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'exams', 'notes', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'fee_payments', 'idempotency_key', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'homework', 'item_type', "TEXT NOT NULL DEFAULT 'homework'");
}

function seedInitialData(db: Database) {
  const settingsRow = queryOne(db, 'SELECT id FROM school_settings WHERE id = 1');
  const now = new Date().toISOString();
  if (!settingsRow) {
    const def = getDefaultSettings();
    runExec(
      db,
      `INSERT INTO school_settings (
        id, school_name, principal_name, campus_phone, address, academic_session,
        currency, timezone, language, theme, logo_data_url, classes_json, sections_json,
        subjects_json, fee_structure_json, school_start_time, late_after_time, school_end_time,
        passing_percentage, grading_rules_json, templates_json, sms_templates_json,
        sms_gateway_url, sms_gateway_api_key, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        1,
        def.schoolName,
        def.principalName,
        def.campusPhone,
        def.address,
        def.academicSession,
        def.currency,
        def.timezone,
        def.language,
        def.theme,
        def.logoDataUrl,
        JSON.stringify(def.classes),
        JSON.stringify(def.sections),
        JSON.stringify(def.subjects),
        JSON.stringify(def.feeStructure),
        def.schoolStartTime,
        def.lateAfterTime,
        def.schoolEndTime,
        def.passingPercentage,
        JSON.stringify(def.gradingRules),
        JSON.stringify(def.templates),
        JSON.stringify(def.smsTemplates),
        '',
        '',
        now,
      ],
    );
  }

  const seededMeta = queryOne<{value: string}>(db, "SELECT value FROM meta WHERE key = 'initial_seeded'");
  if (seededMeta) return;

  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);

  // Seed 4 Teachers / Staff
  const starterStaff = [
    {
      uid: 'STF-2026-001',
      name: 'Muhammad Tariq Niazi',
      mobile: '+92 301 5541201',
      qual: 'M.Sc Mathematics',
      desig: 'Senior Science Teacher',
      subjects: ['Mathematics', 'Physics'],
      classes: ['Class 9', 'Class 10'],
      joining: '2022-04-01',
      salary: 45000,
    },
    {
      uid: 'STF-2026-002',
      name: 'Ayesha Siddiqa',
      mobile: '+92 302 6671890',
      qual: 'M.A English',
      desig: 'English Lecturer',
      subjects: ['English', 'Social Studies'],
      classes: ['Class 6', 'Class 7', 'Class 8', 'Class 9'],
      joining: '2023-03-15',
      salary: 40000,
    },
    {
      uid: 'STF-2026-003',
      name: 'Hafiz Usman Ghani',
      mobile: '+92 333 8812093',
      qual: 'M.A Islamiat & Urdu',
      desig: 'Urdu & Islamiat Teacher',
      subjects: ['Urdu', 'Islamiat', 'Pakistan Studies'],
      classes: ['Class 5', 'Class 8', 'Class 9', 'Class 10'],
      joining: '2021-08-10',
      salary: 38000,
    },
    {
      uid: 'STF-2026-004',
      name: 'Sanaullah Khan',
      mobile: '+92 345 7710294',
      qual: 'B.S Computer Science',
      desig: 'IT & Primary Coordinator',
      subjects: ['Computer Science', 'General Science'],
      classes: ['Class 5', 'Class 6', 'Class 9'],
      joining: '2024-01-10',
      salary: 36000,
    },
  ];

  for (const s of starterStaff) {
    runExec(
      db,
      `INSERT INTO staff (staff_uid, name, photo_data_url, mobile, qualification, designation, subjects_json, assigned_classes_json, joining_date, salary, status, created_at)
       VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, 'Active', ?)`,
      [s.uid, s.name, s.mobile, s.qual, s.desig, JSON.stringify(s.subjects), JSON.stringify(s.classes), s.joining, s.salary, now],
    );
  }

  // Seed 6 Students across Class 9 and Class 5
  const starterStudents = [
    {
      uid: 'PF-2026-0001',
      adm: 'ADM-1001',
      roll: '901',
      name: 'Hamza Ali Khan',
      father: 'Malik Sherbaz Khan',
      mother: 'Rubina Bibi',
      dob: '2011-05-14',
      gender: 'Male',
      cls: 'Class 9',
      sec: 'A',
      fMob: '+92 300 4120091',
      wa: '+92 300 4120091',
      addr: 'Mohalla Gharbi, Saleem Khel, Mianwali',
      fee: 4500,
      admFee: 5500,
      disc: 0,
      sch: 0,
    },
    {
      uid: 'PF-2026-0002',
      adm: 'ADM-1002',
      roll: '902',
      name: 'Fatima Noor',
      father: 'Ghulam Abbas',
      mother: 'Nasreen Akhtar',
      dob: '2011-08-22',
      gender: 'Female',
      cls: 'Class 9',
      sec: 'A',
      fMob: '+92 304 5198201',
      wa: '+92 304 5198201',
      addr: 'Main Bazar Road, Saleem Khel, Mianwali',
      fee: 4500,
      admFee: 5500,
      disc: 500,
      sch: 0,
    },
    {
      uid: 'PF-2026-0003',
      adm: 'ADM-1003',
      roll: '903',
      name: 'Bilal Ahmed',
      father: 'Haji Noor Muhammad',
      mother: 'Kausar Parveen',
      dob: '2011-02-10',
      gender: 'Male',
      cls: 'Class 9',
      sec: 'A',
      fMob: '+92 312 6671234',
      wa: '+92 312 6671234',
      addr: 'Chak No. 4, Saleem Khel, Mianwali',
      fee: 4500,
      admFee: 5500,
      disc: 0,
      sch: 500,
    },
    {
      uid: 'PF-2026-0004',
      adm: 'ADM-1004',
      roll: '501',
      name: 'Zainab Bibi',
      father: 'Riaz Hussain',
      mother: 'Shazia Bibi',
      dob: '2015-11-03',
      gender: 'Female',
      cls: 'Class 5',
      sec: 'A',
      fMob: '+92 306 7788991',
      wa: '+92 306 7788991',
      addr: 'Station Road, Saleem Khel, Mianwali',
      fee: 3000,
      admFee: 4000,
      disc: 0,
      sch: 0,
    },
    {
      uid: 'PF-2026-0005',
      adm: 'ADM-1005',
      roll: '502',
      name: 'Umar Farooq',
      father: 'Attaullah Khan',
      mother: 'Samina Kausar',
      dob: '2015-04-19',
      gender: 'Male',
      cls: 'Class 5',
      sec: 'A',
      fMob: '+92 345 9912340',
      wa: '+92 345 9912340',
      addr: 'Kamar Mushani Road, Mianwali',
      fee: 3000,
      admFee: 4000,
      disc: 300,
      sch: 0,
    },
    {
      uid: 'PF-2026-0006',
      adm: 'ADM-1006',
      roll: '503',
      name: 'Hira Tariq',
      father: 'Tariq Mahmood',
      mother: 'Farzana Begum',
      dob: '2015-09-28',
      gender: 'Female',
      cls: 'Class 5',
      sec: 'A',
      fMob: '+92 331 4455667',
      wa: '+92 331 4455667',
      addr: 'Saleem Khel Colony, Mianwali',
      fee: 3000,
      admFee: 4000,
      disc: 0,
      sch: 0,
    },
  ];

  for (const st of starterStudents) {
    runExec(
      db,
      `INSERT INTO students (
        student_uid, admission_no, roll_number, name, father_name, mother_name, dob, gender,
        photo_data_url, class_name, section, admission_date, father_mobile, mother_mobile,
        whatsapp_number, address, previous_school, monthly_fee, admission_fee, discount,
        scholarship, emergency_contact, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, '2026-04-01', ?, '', ?, ?, 'Govt Primary School', ?, ?, ?, ?, ?, 'Active', ?, ?)`,
      [
        st.uid,
        st.adm,
        st.roll,
        st.name,
        st.father,
        st.mother,
        st.dob,
        st.gender,
        st.cls,
        st.sec,
        st.fMob,
        st.wa,
        st.addr,
        st.fee,
        st.admFee,
        st.disc,
        st.sch,
        st.fMob,
        now,
        now,
      ],
    );
  }

  // Seed today's sample attendance for first 4 students
  for (let id = 1; id <= 4; id++) {
    runExec(
      db,
      `INSERT INTO attendance (student_id, date, status, check_in_time, source, remarks, sms_sent, created_at)
       VALUES (?, ?, ?, '08:04', 'manual', '', 0, ?)`,
      [id, today, id === 3 ? 'Late' : 'Present', now],
    );
  }

  // Seed monthly fee challans for currentMonth
  const challanStatuses = [
    {id: 1, fee: 4500, disc: 0, sch: 0, paid: 4500, status: 'Paid'},
    {id: 2, fee: 4500, disc: 500, sch: 0, paid: 4000, status: 'Paid'},
    {id: 3, fee: 4500, disc: 0, sch: 500, paid: 2000, status: 'Partial'},
    {id: 4, fee: 3000, disc: 0, sch: 0, paid: 0, status: 'Unpaid'},
    {id: 5, fee: 3000, disc: 300, sch: 0, paid: 2700, status: 'Paid'},
    {id: 6, fee: 3000, disc: 0, sch: 0, paid: 0, status: 'Unpaid'},
  ];

  for (const c of challanStatuses) {
    const total = Math.max(0, c.fee - c.disc - c.sch);
    const bal = Math.max(0, total - c.paid);
    const challanNo = `CHL-${currentMonth.replace('-', '')}-00${c.id}`;
    runExec(
      db,
      `INSERT INTO fee_challans (
        challan_no, student_id, month_key, due_date, tuition_fee, admission_fee, exam_fee,
        annual_fee, other_charges, previous_balance, discount, scholarship, total_amount,
        paid_amount, balance_amount, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [challanNo, c.id, currentMonth, `${currentMonth}-10`, c.fee, c.disc, c.sch, total, c.paid, bal, c.status, now, now],
    );
    if (c.paid > 0) {
      const recNo = `RCP-${currentMonth.replace('-', '')}-00${c.id}`;
      runExec(
        db,
        `INSERT INTO fee_payments (
          receipt_no, challan_id, student_id, month_key, amount_received, discount_given,
          previous_balance, remaining_balance, payment_date, payment_method, remarks, received_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Cash', 'Monthly tuition fee', 'Rehan Khan', ?)`,
        [recNo, c.id, c.id, currentMonth, c.paid, c.disc, total, bal, today, now],
      );
      runExec(
        db,
        `INSERT INTO ledger_entries (entry_date, entry_type, category, description, amount, reference_no, created_by, created_at)
         VALUES (?, 'Income', 'Student Fee', ?, ?, ?, 'Rehan Khan', ?)`,
        [today, `Fee Receipt ${recNo} (Student #${c.id})`, c.paid, recNo, now],
      );
    }
  }

  // Seed Sample Exam with Subject-wise Timetable + Sample Marks for Class 9
  const class9Timetable = [
    {subject: 'English', examDate: '2026-12-07', startTime: '09:00', endTime: '12:00', totalMarks: 100},
    {subject: 'Urdu', examDate: '2026-12-09', startTime: '09:00', endTime: '12:00', totalMarks: 100},
    {subject: 'Mathematics', examDate: '2026-12-11', startTime: '09:00', endTime: '12:00', totalMarks: 100},
    {subject: 'Physics', examDate: '2026-12-14', startTime: '09:00', endTime: '12:00', totalMarks: 100},
    {subject: 'Islamiat', examDate: '2026-12-16', startTime: '09:00', endTime: '11:30', totalMarks: 50},
  ];
  runExec(
    db,
    `INSERT INTO exams (name, academic_session, class_name, section, start_date, end_date, timings, total_marks_default, timetable_json, created_at)
     VALUES ('Mid-Term Examination 2026', '2026-2027', 'Class 9', 'A', '2026-12-07', '2026-12-16', '09:00 AM - 12:00 PM', 100, ?, ?)`,
    [JSON.stringify(class9Timetable), now],
  );

  const sampleMarks: Array<[number, string, number, number]> = [
    [1, 'English', 100, 86],
    [1, 'Urdu', 100, 82],
    [1, 'Mathematics', 100, 91],
    [1, 'Physics', 100, 84],
    [1, 'Islamiat', 50, 45],
    [2, 'English', 100, 92],
    [2, 'Urdu', 100, 89],
    [2, 'Mathematics', 100, 88],
    [2, 'Physics', 100, 90],
    [2, 'Islamiat', 50, 47],
    [3, 'English', 100, 72],
    [3, 'Urdu', 100, 74],
    [3, 'Mathematics', 100, 68],
    [3, 'Physics', 100, 70],
    [3, 'Islamiat', 50, 41],
  ];
  for (const [sid, subj, tot, obt] of sampleMarks) {
    runExec(
      db,
      `INSERT INTO exam_marks (exam_id, student_id, subject, total_marks, obtained_marks, remarks, updated_at)
       VALUES (1, ?, ?, ?, ?, '', ?)`,
      [sid, subj, tot, obt, now],
    );
  }

  // Seed Calendar Events
  const events = [
    ['Mid-Term Examinations Begin', '2026-12-07', '2026-12-16', 'Exam', 'Mid-term exams for Classes Playgroup to 10.'],
    ['Quaid-e-Azam Day Holiday', '2026-12-25', '2026-12-25', 'Holiday', 'Public holiday across campus.'],
    ['Parent-Teacher Meeting (PTM)', '2026-12-30', '2026-12-30', 'Parent-Teacher', 'Mid-term progress review with parents from 09:00 AM to 01:00 PM.'],
  ];
  for (const [title, sDate, eDate, cat, desc] of events) {
    runExec(
      db,
      `INSERT INTO calendar_events (title, event_date, end_date, category, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [title, sDate, eDate, cat, desc, now],
    );
  }

  // Seed Sample Homework
  runExec(
    db,
    `INSERT INTO homework (class_name, section, subject, title, description, due_date, assigned_by, created_at)
     VALUES ('Class 9', 'A', 'Mathematics', 'Chapter 4 Exercise 4.2', 'Solve questions 1 through 10 neatly in homework register.', ?, 'Muhammad Tariq Niazi', ?)`,
    [today, now],
  );

  // Seed Sample Timetable Slots for Class 9 A
  const ttSlots = [
    ['Monday', 1, '08:00', '08:45', 'English', 2, 'Room 9-A'],
    ['Monday', 2, '08:45', '09:30', 'Mathematics', 1, 'Room 9-A'],
    ['Monday', 3, '09:30', '10:15', 'Physics', 1, 'Lab 1'],
    ['Monday', 4, '10:35', '11:20', 'Urdu', 3, 'Room 9-A'],
    ['Monday', 5, '11:20', '12:05', 'Islamiat', 3, 'Room 9-A'],
  ] as const;
  for (const [day, pNo, st, en, sub, tId, rm] of ttSlots) {
    runExec(
      db,
      `INSERT INTO timetable (class_name, section, day_of_week, period_no, start_time, end_time, subject, teacher_id, room)
       VALUES ('Class 9', 'A', ?, ?, ?, ?, ?, ?, ?)`,
      [day, pNo, st, en, sub, tId, rm],
    );
  }

  runExec(db, "INSERT OR REPLACE INTO meta (key, value) VALUES ('initial_seeded', '1')");
}

export function getSettingsFromDb(db: Database): SchoolSettings {
  const row = queryOne<Record<string, unknown>>(db, 'SELECT * FROM school_settings WHERE id = 1');
  if (!row) {
    const def = getDefaultSettings();
    return {...def, updatedAt: new Date().toISOString()};
  }
  const safeParse = <T>(raw: unknown, fallback: T): T => {
    try {
      if (raw === null || raw === undefined || raw === '') return fallback;
      return JSON.parse(String(raw)) as T;
    } catch {
      return fallback;
    }
  };
  const def = getDefaultSettings();
  const parsedTemplates = safeParse(row.templates_json, def.templates);
  return {
    id: 1,
    schoolName: String(row.school_name || def.schoolName),
    principalName: String(row.principal_name || def.principalName),
    campusPhone: String(row.campus_phone || def.campusPhone),
    address: String(row.address || def.address),
    academicSession: String(row.academic_session || def.academicSession),
    currency: String(row.currency || 'PKR'),
    timezone: String(row.timezone || 'Asia/Karachi'),
    language: row.language === 'ur' ? 'ur' : 'en',
    theme: row.theme === 'dark' ? 'dark' : 'light',
    logoDataUrl: String(row.logo_data_url || def.logoDataUrl),
    classes: safeParse(row.classes_json, def.classes),
    classCapacities: {
      ...(def.classCapacities || {}),
      ...safeParse<Record<string, number>>(row.class_capacities_json, {}),
    },
    disabledClasses: safeParse<string[]>(row.disabled_classes_json, []),
    sections: safeParse(row.sections_json, def.sections),
    subjects: safeParse(row.subjects_json, def.subjects),
    subjectConfigs: {
      ...(def.subjectConfigs || {}),
      ...safeParse<SchoolSettings['subjectConfigs']>(row.subject_configs_json, {}),
    },
    feeStructure: safeParse(row.fee_structure_json, def.feeStructure),
    lateFeePerDay: Number(row.late_fee_per_day ?? 0),
    autoGenerateMonthlyFees: Boolean(row.auto_generate_monthly_fees),
    schoolStartTime: String(row.school_start_time || def.schoolStartTime),
    lateAfterTime: String(row.late_after_time || def.lateAfterTime),
    schoolEndTime: String(row.school_end_time || def.schoolEndTime),
    passingPercentage: Number(row.passing_percentage ?? def.passingPercentage),
    gradingRules: safeParse(row.grading_rules_json, def.gradingRules),
    templates: {
      ...def.templates,
      ...parsedTemplates,
      idCardConfig: {
        ...def.templates.idCardConfig!,
        ...(parsedTemplates.idCardConfig || {}),
      },
      resultCardConfig: {
        ...def.templates.resultCardConfig!,
        ...(parsedTemplates.resultCardConfig || {}),
      },
    },
    smsTemplates: safeParse(row.sms_templates_json, def.smsTemplates),
    smsGatewayUrl: String(row.sms_gateway_url || ''),
    smsGatewayApiKeySet: Boolean(row.sms_gateway_api_key),
    cloudSyncUrl: String(row.cloud_sync_url || ''),
    cloudSyncKeySet: Boolean(row.cloud_sync_key),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

export function exportFullBackup(db: Database): FullBackupData {
  const settings = getSettingsFromDb(db);
  const students = queryAll<Record<string, unknown>>(db, 'SELECT * FROM students ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    studentUid: String(r.student_uid),
    admissionNo: String(r.admission_no),
    rollNumber: String(r.roll_number),
    name: String(r.name),
    fatherName: String(r.father_name),
    motherName: String(r.mother_name || ''),
    dob: String(r.dob || ''),
    gender: (r.gender as 'Male' | 'Female' | 'Other') || 'Male',
    photoDataUrl: String(r.photo_data_url || ''),
    className: String(r.class_name),
    section: String(r.section || 'A'),
    admissionDate: String(r.admission_date),
    fatherMobile: String(r.father_mobile),
    motherMobile: String(r.mother_mobile || ''),
    whatsappNumber: String(r.whatsapp_number || ''),
    address: String(r.address || ''),
    previousSchool: String(r.previous_school || ''),
    monthlyFee: Number(r.monthly_fee || 0),
    admissionFee: Number(r.admission_fee || 0),
    discount: Number(r.discount || 0),
    scholarship: Number(r.scholarship || 0),
    emergencyContact: String(r.emergency_contact || ''),
    status: (r.status as 'Active' | 'Promoted' | 'Withdrawn') || 'Active',
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  const attendance = queryAll<Record<string, unknown>>(db, 'SELECT * FROM attendance ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    studentId: Number(r.student_id),
    date: String(r.date),
    status: r.status as FullBackupData['attendance'][number]['status'],
    checkInTime: String(r.check_in_time || ''),
    source: (r.source as 'manual' | 'qr') || 'manual',
    remarks: String(r.remarks || ''),
    smsSent: Number(r.sms_sent || 0),
    createdAt: String(r.created_at),
  }));

  const feeChallans = queryAll<Record<string, unknown>>(db, 'SELECT * FROM fee_challans ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    challanNo: String(r.challan_no),
    studentId: Number(r.student_id),
    monthKey: String(r.month_key),
    dueDate: String(r.due_date),
    tuitionFee: Number(r.tuition_fee || 0),
    admissionFee: Number(r.admission_fee || 0),
    examFee: Number(r.exam_fee || 0),
    annualFee: Number(r.annual_fee || 0),
    otherCharges: Number(r.other_charges || 0),
    previousBalance: Number(r.previous_balance || 0),
    discount: Number(r.discount || 0),
    scholarship: Number(r.scholarship || 0),
    totalAmount: Number(r.total_amount || 0),
    paidAmount: Number(r.paid_amount || 0),
    balanceAmount: Number(r.balance_amount || 0),
    status: r.status as 'Unpaid' | 'Partial' | 'Paid',
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  const feePayments = queryAll<Record<string, unknown>>(db, 'SELECT * FROM fee_payments ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    receiptNo: String(r.receipt_no),
    challanId: r.challan_id === null ? null : Number(r.challan_id),
    studentId: Number(r.student_id),
    monthKey: String(r.month_key),
    amountReceived: Number(r.amount_received || 0),
    discountGiven: Number(r.discount_given || 0),
    previousBalance: Number(r.previous_balance || 0),
    remainingBalance: Number(r.remaining_balance || 0),
    paymentDate: String(r.payment_date),
    paymentMethod: r.payment_method as FullBackupData['feePayments'][number]['paymentMethod'],
    remarks: String(r.remarks || ''),
    receivedBy: String(r.received_by || ''),
    createdAt: String(r.created_at),
  }));

  const staff = queryAll<Record<string, unknown>>(db, 'SELECT * FROM staff ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    staffUid: String(r.staff_uid),
    name: String(r.name),
    fatherName: String(r.father_name || ''),
    address: String(r.address || ''),
    photoDataUrl: String(r.photo_data_url || ''),
    mobile: String(r.mobile),
    qualification: String(r.qualification || ''),
    designation: String(r.designation),
    subjects: JSON.parse(String(r.subjects_json || '[]')),
    assignedClasses: JSON.parse(String(r.assigned_classes_json || '[]')),
    joiningDate: String(r.joining_date),
    salary: Number(r.salary || 0),
    status: (r.status as 'Active' | 'Inactive') || 'Active',
    createdAt: String(r.created_at),
  }));

  const staffAttendance = queryAll<Record<string, unknown>>(db, 'SELECT * FROM staff_attendance ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    staffId: Number(r.staff_id),
    date: String(r.date),
    status: r.status as FullBackupData['staffAttendance'][number]['status'],
    checkInTime: String(r.check_in_time || ''),
    remarks: String(r.remarks || ''),
  }));

  const staffSalaries = queryAll<Record<string, unknown>>(db, 'SELECT * FROM staff_salaries ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    receiptNo: String(r.receipt_no),
    staffId: Number(r.staff_id),
    monthKey: String(r.month_key),
    basicSalary: Number(r.basic_salary || 0),
    allowances: Number(r.allowances || 0),
    deductions: Number(r.deductions || 0),
    netSalary: Number(r.net_salary || 0),
    paymentDate: String(r.payment_date),
    paymentMethod: r.payment_method as FullBackupData['staffSalaries'][number]['paymentMethod'],
    status: (r.status as 'Paid' | 'Pending') || 'Paid',
    createdAt: String(r.created_at),
  }));

  const exams = queryAll<Record<string, unknown>>(db, 'SELECT * FROM exams ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    academicSession: String(r.academic_session),
    className: String(r.class_name),
    section: String(r.section || 'All'),
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    timings: String(r.timings),
    totalMarksDefault: Number(r.total_marks_default || 100),
    notes: String(r.notes || ''),
    timetable: JSON.parse(String(r.timetable_json || '[]')),
    createdAt: String(r.created_at),
  }));

  const examMarks = queryAll<Record<string, unknown>>(db, 'SELECT * FROM exam_marks ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    examId: Number(r.exam_id),
    studentId: Number(r.student_id),
    subject: String(r.subject),
    totalMarks: Number(r.total_marks || 100),
    obtainedMarks: Number(r.obtained_marks || 0),
    remarks: String(r.remarks || ''),
    updatedAt: String(r.updated_at),
  }));

  const certificates = queryAll<Record<string, unknown>>(db, 'SELECT * FROM certificates ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    certNo: String(r.cert_no),
    studentId: Number(r.student_id),
    certType: r.cert_type as FullBackupData['certificates'][number]['certType'],
    issueDate: String(r.issue_date),
    details: String(r.details || ''),
    issuedBy: String(r.issued_by || ''),
    createdAt: String(r.created_at),
  }));

  const timetable = queryAll<Record<string, unknown>>(db, 'SELECT * FROM timetable ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    className: String(r.class_name),
    section: String(r.section),
    dayOfWeek: String(r.day_of_week),
    periodNo: Number(r.period_no),
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    subject: String(r.subject),
    teacherId: r.teacher_id === null ? null : Number(r.teacher_id),
    room: String(r.room || ''),
  }));

  const homework = queryAll<Record<string, unknown>>(db, 'SELECT * FROM homework ORDER BY id ASC').map((r) => ({
    id: Number(r.id),
    itemType: (r.item_type === 'notice' ? 'notice' : 'homework') as 'homework' | 'notice',
    className: String(r.class_name),
    section: String(r.section),
    subject: String(r.subject),
    title: String(r.title),
    description: String(r.description),
    dueDate: String(r.due_date),
    assignedBy: String(r.assigned_by || ''),
    createdAt: String(r.created_at),
  }));

  const smsLogs = queryAll<Record<string, unknown>>(db, 'SELECT * FROM sms_logs ORDER BY id DESC LIMIT 500').map((r) => ({
    id: Number(r.id),
    recipientName: String(r.recipient_name),
    recipientPhone: String(r.recipient_phone),
    channel: (r.channel as 'SMS' | 'WhatsApp') || 'SMS',
    message: String(r.message),
    status: String(r.status),
    studentId: r.student_id === null ? null : Number(r.student_id),
    createdAt: String(r.created_at),
  }));

  const ledgerEntries = queryAll<Record<string, unknown>>(db, 'SELECT * FROM ledger_entries ORDER BY id DESC').map((r) => ({
    id: Number(r.id),
    entryDate: String(r.entry_date),
    entryType: (r.entry_type as 'Income' | 'Expense') || 'Income',
    category: String(r.category),
    description: String(r.description),
    amount: Number(r.amount || 0),
    referenceNo: String(r.reference_no || ''),
    createdBy: String(r.created_by || ''),
    createdAt: String(r.created_at),
  }));

  const calendarEvents = queryAll<Record<string, unknown>>(db, 'SELECT * FROM calendar_events ORDER BY event_date ASC').map((r) => ({
    id: Number(r.id),
    title: String(r.title),
    eventDate: String(r.event_date),
    endDate: String(r.end_date),
    category: r.category as FullBackupData['calendarEvents'][number]['category'],
    description: String(r.description || ''),
    createdAt: String(r.created_at),
  }));

  const auditLogs = queryAll<Record<string, unknown>>(db, 'SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300').map((r) => ({
    id: Number(r.id),
    actorName: String(r.actor_name),
    actorRole: String(r.actor_role),
    action: String(r.action),
    entityType: String(r.entity_type),
    entityId: String(r.entity_id),
    details: String(r.details || ''),
    createdAt: String(r.created_at),
  }));

  const payload: Omit<FullBackupData, 'checksumSha256'> = {
    version: '1.1.0',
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
  return {
    ...payload,
    checksumSha256: computeBackupChecksum(payload),
  };
}

export function computeBackupChecksum(backup: Omit<FullBackupData, 'checksumSha256'>): string {
  const hash = crypto.createHash('sha256');
  hash.update(
    JSON.stringify({
      version: backup.version,
      schoolName: backup.schoolName,
      settings: backup.settings,
      students: backup.students,
      attendance: backup.attendance,
      feeChallans: backup.feeChallans,
      feePayments: backup.feePayments,
      staff: backup.staff,
      staffAttendance: backup.staffAttendance,
      staffSalaries: backup.staffSalaries,
      exams: backup.exams,
      examMarks: backup.examMarks,
      certificates: backup.certificates,
      timetable: backup.timetable,
      homework: backup.homework,
      smsLogs: backup.smsLogs,
      ledgerEntries: backup.ledgerEntries,
      calendarEvents: backup.calendarEvents,
    }),
  );
  return hash.digest('hex');
}

export function verifyBackupPayload(backup: FullBackupData) {
  if (!backup || typeof backup !== 'object' || !Array.isArray(backup.students) || !backup.settings) {
    return {
      valid: false,
      checksumMatch: null as boolean | null,
      error: 'Invalid backup structure: missing settings or students list.',
      counts: null,
    };
  }
  const {checksumSha256, ...rest} = backup;
  const computed = computeBackupChecksum(rest);
  const checksumMatch = checksumSha256 ? checksumSha256 === computed : null;
  return {
    valid: checksumMatch === null ? true : checksumMatch,
    checksumMatch,
    exportedAt: backup.exportedAt,
    schoolName: backup.schoolName || backup.settings.schoolName,
    counts: {
      students: backup.students?.length || 0,
      staff: backup.staff?.length || 0,
      attendance: backup.attendance?.length || 0,
      feeChallans: backup.feeChallans?.length || 0,
      feePayments: backup.feePayments?.length || 0,
      exams: backup.exams?.length || 0,
      examMarks: backup.examMarks?.length || 0,
      certificates: backup.certificates?.length || 0,
      ledgerEntries: backup.ledgerEntries?.length || 0,
    },
    error: checksumMatch === false ? 'SHA-256 integrity checksum mismatch — file may be modified or corrupted.' : undefined,
  };
}

export function createPreRestoreSnapshot(db: Database): string {
  ensureDirs();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(BACKUP_DIR, `pre_restore_${stamp}.json`);
  const data = exportFullBackup(db);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  return filePath;
}

export function restoreFullBackup(db: Database, backup: FullBackupData): void {
  if (!backup || !Array.isArray(backup.students) || !backup.settings) {
    throw new Error('Invalid backup structure. Required settings and students arrays are missing.');
  }
  if (backup.checksumSha256) {
    const check = verifyBackupPayload(backup);
    if (!check.valid) {
      throw new Error(check.error || 'Backup checksum verification failed.');
    }
  }

  // Always preserve an automatic pre-restore safety snapshot before overwriting tables
  createPreRestoreSnapshot(db);

  db.exec('BEGIN TRANSACTION;');
  try {
    const tables = [
      'students',
      'attendance',
      'fee_challans',
      'fee_payments',
      'staff',
      'staff_attendance',
      'staff_salaries',
      'exams',
      'exam_marks',
      'certificates',
      'timetable',
      'homework',
      'sms_logs',
      'ledger_entries',
      'calendar_events',
      'audit_logs',
    ];
    for (const t of tables) {
      db.exec(`DELETE FROM ${t};`);
    }

    const s = backup.settings;
    runExec(
      db,
      `UPDATE school_settings SET
        school_name = ?, principal_name = ?, campus_phone = ?, address = ?, academic_session = ?,
        currency = ?, timezone = ?, language = ?, theme = ?, logo_data_url = ?,
        classes_json = ?, class_capacities_json = ?, disabled_classes_json = ?,
        sections_json = ?, subjects_json = ?, subject_configs_json = ?, fee_structure_json = ?,
        late_fee_per_day = ?, auto_generate_monthly_fees = ?,
        school_start_time = ?, late_after_time = ?, school_end_time = ?, passing_percentage = ?,
        grading_rules_json = ?, templates_json = ?, sms_templates_json = ?, sms_gateway_url = ?,
        cloud_sync_url = ?, updated_at = ?
       WHERE id = 1`,
      [
        s.schoolName,
        s.principalName,
        s.campusPhone,
        s.address,
        s.academicSession,
        s.currency || 'PKR',
        s.timezone || 'Asia/Karachi',
        s.language || 'en',
        s.theme || 'light',
        s.logoDataUrl || '',
        JSON.stringify(s.classes || []),
        JSON.stringify(s.classCapacities || {}),
        JSON.stringify(s.disabledClasses || []),
        JSON.stringify(s.sections || []),
        JSON.stringify(s.subjects || []),
        JSON.stringify(s.subjectConfigs || {}),
        JSON.stringify(s.feeStructure || {}),
        Number(s.lateFeePerDay ?? 0),
        s.autoGenerateMonthlyFees ? 1 : 0,
        s.schoolStartTime || '08:00',
        s.lateAfterTime || '08:15',
        s.schoolEndTime || '13:30',
        Number(s.passingPercentage ?? 33),
        JSON.stringify(s.gradingRules || []),
        JSON.stringify(s.templates || {}),
        JSON.stringify(s.smsTemplates || {}),
        s.smsGatewayUrl || '',
        s.cloudSyncUrl || '',
        new Date().toISOString(),
      ],
    );

    for (const st of backup.students) {
      runExec(
        db,
        `INSERT INTO students (
          id, student_uid, admission_no, roll_number, name, father_name, mother_name, dob, gender,
          photo_data_url, class_name, section, admission_date, father_mobile, mother_mobile,
          whatsapp_number, address, previous_school, monthly_fee, admission_fee, discount,
          scholarship, emergency_contact, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          st.id,
          st.studentUid,
          st.admissionNo,
          st.rollNumber,
          st.name,
          st.fatherName,
          st.motherName || '',
          st.dob || '',
          st.gender || 'Male',
          st.photoDataUrl || '',
          st.className,
          st.section || 'A',
          st.admissionDate,
          st.fatherMobile,
          st.motherMobile || '',
          st.whatsappNumber || '',
          st.address || '',
          st.previousSchool || '',
          st.monthlyFee || 0,
          st.admissionFee || 0,
          st.discount || 0,
          st.scholarship || 0,
          st.emergencyContact || '',
          st.status || 'Active',
          st.createdAt || new Date().toISOString(),
          st.updatedAt || new Date().toISOString(),
        ],
      );
    }

    for (const a of backup.attendance || []) {
      runExec(
        db,
        `INSERT OR REPLACE INTO attendance (id, student_id, date, status, check_in_time, source, remarks, sms_sent, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [a.id, a.studentId, a.date, a.status, a.checkInTime || '', a.source || 'manual', a.remarks || '', a.smsSent || 0, a.createdAt || new Date().toISOString()],
      );
    }

    for (const c of backup.feeChallans || []) {
      runExec(
        db,
        `INSERT INTO fee_challans (
          id, challan_no, student_id, month_key, due_date, tuition_fee, admission_fee, exam_fee,
          annual_fee, other_charges, previous_balance, discount, scholarship, total_amount,
          paid_amount, balance_amount, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          c.id,
          c.challanNo,
          c.studentId,
          c.monthKey,
          c.dueDate,
          c.tuitionFee || 0,
          c.admissionFee || 0,
          c.examFee || 0,
          c.annualFee || 0,
          c.otherCharges || 0,
          c.previousBalance || 0,
          c.discount || 0,
          c.scholarship || 0,
          c.totalAmount || 0,
          c.paidAmount || 0,
          c.balanceAmount || 0,
          c.status || 'Unpaid',
          c.createdAt || new Date().toISOString(),
          c.updatedAt || new Date().toISOString(),
        ],
      );
    }

    for (const p of backup.feePayments || []) {
      runExec(
        db,
        `INSERT INTO fee_payments (
          id, receipt_no, challan_id, student_id, month_key, amount_received, discount_given,
          previous_balance, remaining_balance, payment_date, payment_method, remarks, received_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          p.id,
          p.receiptNo,
          p.challanId ?? null,
          p.studentId,
          p.monthKey,
          p.amountReceived,
          p.discountGiven || 0,
          p.previousBalance || 0,
          p.remainingBalance || 0,
          p.paymentDate,
          p.paymentMethod || 'Cash',
          p.remarks || '',
          p.receivedBy || 'Admin',
          p.createdAt || new Date().toISOString(),
        ],
      );
    }

    for (const stf of backup.staff || []) {
      runExec(
        db,
        `INSERT INTO staff (
          id, staff_uid, name, father_name, address, photo_data_url, mobile, qualification, designation,
          subjects_json, assigned_classes_json, joining_date, salary, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          stf.id,
          stf.staffUid,
          stf.name,
          stf.fatherName || '',
          stf.address || '',
          stf.photoDataUrl || '',
          stf.mobile,
          stf.qualification || '',
          stf.designation,
          JSON.stringify(stf.subjects || []),
          JSON.stringify(stf.assignedClasses || []),
          stf.joiningDate,
          stf.salary || 0,
          stf.status || 'Active',
          stf.createdAt || new Date().toISOString(),
        ],
      );
    }

    for (const sa of backup.staffAttendance || []) {
      runExec(
        db,
        `INSERT OR REPLACE INTO staff_attendance (id, staff_id, date, status, check_in_time, remarks)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [sa.id, sa.staffId, sa.date, sa.status, sa.checkInTime || '', sa.remarks || ''],
      );
    }

    for (const ss of backup.staffSalaries || []) {
      runExec(
        db,
        `INSERT INTO staff_salaries (
          id, receipt_no, staff_id, month_key, basic_salary, allowances, deductions,
          net_salary, payment_date, payment_method, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ss.id,
          ss.receiptNo,
          ss.staffId,
          ss.monthKey,
          ss.basicSalary || 0,
          ss.allowances || 0,
          ss.deductions || 0,
          ss.netSalary || 0,
          ss.paymentDate,
          ss.paymentMethod || 'Cash',
          ss.status || 'Paid',
          ss.createdAt || new Date().toISOString(),
        ],
      );
    }

    for (const ex of backup.exams || []) {
      runExec(
        db,
        `INSERT INTO exams (
          id, name, academic_session, class_name, section, start_date, end_date,
          timings, total_marks_default, notes, timetable_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ex.id,
          ex.name,
          ex.academicSession,
          ex.className,
          ex.section || 'All',
          ex.startDate,
          ex.endDate,
          ex.timings,
          ex.totalMarksDefault || 100,
          ex.notes || '',
          JSON.stringify(ex.timetable || []),
          ex.createdAt || new Date().toISOString(),
        ],
      );
    }

    for (const em of backup.examMarks || []) {
      runExec(
        db,
        `INSERT OR REPLACE INTO exam_marks (id, exam_id, student_id, subject, total_marks, obtained_marks, remarks, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [em.id, em.examId, em.studentId, em.subject, em.totalMarks, em.obtainedMarks, em.remarks || '', em.updatedAt || new Date().toISOString()],
      );
    }

    for (const cert of backup.certificates || []) {
      runExec(
        db,
        `INSERT INTO certificates (id, cert_no, student_id, cert_type, issue_date, details, issued_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [cert.id, cert.certNo, cert.studentId, cert.certType, cert.issueDate, cert.details || '', cert.issuedBy || 'Principal', cert.createdAt || new Date().toISOString()],
      );
    }

    for (const tt of backup.timetable || []) {
      runExec(
        db,
        `INSERT INTO timetable (id, class_name, section, day_of_week, period_no, start_time, end_time, subject, teacher_id, room)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [tt.id, tt.className, tt.section, tt.dayOfWeek, tt.periodNo, tt.startTime, tt.endTime, tt.subject, tt.teacherId ?? null, tt.room || ''],
      );
    }

    for (const hw of backup.homework || []) {
      runExec(
        db,
        `INSERT INTO homework (id, item_type, class_name, section, subject, title, description, due_date, assigned_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          hw.id,
          hw.itemType === 'notice' ? 'notice' : 'homework',
          hw.className,
          hw.section,
          hw.subject,
          hw.title,
          hw.description,
          hw.dueDate,
          hw.assignedBy || 'Teacher',
          hw.createdAt || new Date().toISOString(),
        ],
      );
    }

    for (const sm of backup.smsLogs || []) {
      runExec(
        db,
        `INSERT INTO sms_logs (id, recipient_name, recipient_phone, channel, message, status, student_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [sm.id, sm.recipientName, sm.recipientPhone, sm.channel, sm.message, sm.status, sm.studentId ?? null, sm.createdAt || new Date().toISOString()],
      );
    }

    for (const le of backup.ledgerEntries || []) {
      runExec(
        db,
        `INSERT INTO ledger_entries (id, entry_date, entry_type, category, description, amount, reference_no, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [le.id, le.entryDate, le.entryType, le.category, le.description, le.amount, le.referenceNo || '', le.createdBy || 'Admin', le.createdAt || new Date().toISOString()],
      );
    }

    for (const ce of backup.calendarEvents || []) {
      runExec(
        db,
        `INSERT INTO calendar_events (id, title, event_date, end_date, category, description, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [ce.id, ce.title, ce.eventDate, ce.endDate, ce.category, ce.description || '', ce.createdAt || new Date().toISOString()],
      );
    }

    runExec(db, "INSERT OR REPLACE INTO meta (key, value) VALUES ('initial_seeded', '1')");
    db.exec('COMMIT;');
    persistDb();
    ensureDailyBackup(true);
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function ensureDailyBackup(force = false): string {
  ensureDirs();
  const today = new Date().toISOString().slice(0, 10);
  const filePath = path.join(BACKUP_DIR, `pakflag_backup_${today}.json`);
  if (!dbInstance) return filePath;
  if (force || !fs.existsSync(filePath)) {
    const data = exportFullBackup(dbInstance);
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }
  return filePath;
}

export function listDailyBackups(): Array<{fileName: string; sizeBytes: number; modifiedAt: string}> {
  ensureDirs();
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json'));
  return files
    .map((fileName) => {
      const fullPath = path.join(BACKUP_DIR, fileName);
      const stat = fs.statSync(fullPath);
      return {
        fileName,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

export function getDailyBackupContent(fileName: string): string {
  const safeName = path.basename(fileName);
  const resolved = path.resolve(BACKUP_DIR, safeName);
  if (!resolved.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('Invalid backup filename');
  }
  if (!fs.existsSync(resolved)) {
    throw new Error('Backup file not found');
  }
  return fs.readFileSync(resolved, 'utf-8');
}

export function getSqliteFileBuffer(): Buffer {
  persistDb();
  return fs.readFileSync(DB_FILE);
}

export interface EncryptedBackupEnvelope {
  format: 'pakflag-erp-encrypted-v1';
  algorithm: 'aes-256-gcm';
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  exportedAt: string;
  schoolName: string;
}

export function createEncryptedBackupEnvelope(db: Database, passphrase: string): EncryptedBackupEnvelope {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Encryption passphrase must be at least 4 characters.');
  }
  const payload = exportFullBackup(db);
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf-8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    format: 'pakflag-erp-encrypted-v1',
    algorithm: 'aes-256-gcm',
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    ciphertext: encrypted.toString('base64'),
    exportedAt: payload.exportedAt,
    schoolName: payload.schoolName,
  };
}

export function decryptAndVerifyBackupEnvelope(
  envelope: EncryptedBackupEnvelope,
  passphrase: string,
): FullBackupData {
  if (!envelope || envelope.format !== 'pakflag-erp-encrypted-v1' || !envelope.ciphertext) {
    throw new Error('Invalid encrypted backup file format.');
  }
  if (!passphrase) {
    throw new Error('Passphrase is required to decrypt this backup.');
  }
  try {
    const salt = Buffer.from(envelope.salt, 'hex');
    const iv = Buffer.from(envelope.iv, 'hex');
    const authTag = Buffer.from(envelope.authTag, 'hex');
    const key = crypto.scryptSync(passphrase, salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]);
    const parsed = JSON.parse(decrypted.toString('utf-8')) as FullBackupData;
    const check = verifyBackupPayload(parsed);
    if (!check.valid) {
      throw new Error(check.error || 'Decrypted backup checksum verification failed.');
    }
    return parsed;
  } catch (err) {
    const msg = (err as Error).message;
    if (msg.includes('checksum')) throw err;
    throw new Error('Incorrect passphrase or corrupted encrypted backup file.');
  }
}

export async function restoreRawSqliteBuffer(buf: Buffer): Promise<{restoredStudents: number}> {
  if (!buf || buf.length < 16 || buf.subarray(0, 15).toString('ascii') !== 'SQLite format 3') {
    throw new Error('Invalid SQLite file header. Expected a valid .sqlite database file.');
  }
  const SQL = await ensureSqlModule();
  const candidate = new SQL.Database(buf);
  try {
    const tbls = queryAll<{name: string}>(
      candidate,
      "SELECT name FROM sqlite_master WHERE type='table'",
    ).map((r) => r.name);
    if (!tbls.includes('students') || !tbls.includes('school_settings')) {
      candidate.close();
      throw new Error('This SQLite file does not contain Pak Flag ERP tables (students / school_settings).');
    }
  } catch (err) {
    try {
      candidate.close();
    } catch {
      // ignore
    }
    throw err;
  }

  if (dbInstance) {
    createPreRestoreSnapshot(dbInstance);
  }
  initSchema(candidate);
  dbInstance = candidate;
  persistDb();
  ensureDailyBackup(true);
  const cnt = queryOne<{cnt: number}>(dbInstance, 'SELECT COUNT(*) as cnt FROM students');
  return {restoredStudents: Number(cnt?.cnt ?? 0)};
}

function parseDataUrlToBuffer(dataUrl: string): {ext: string; buffer: Buffer} | null {
  const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/.exec(dataUrl || '');
  if (!match) return null;
  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt.includes('svg') ? 'svg' : 'png';
  return {ext, buffer: Buffer.from(match[2], 'base64')};
}

export async function exportPhotosZipBuffer(db: Database): Promise<Buffer> {
  const zip = new JSZip();
  const settings = getSettingsFromDb(db);
  const manifest: {schoolLogo?: string; students: Record<string, string>; staff: Record<string, string>} = {
    students: {},
    staff: {},
  };
  if (settings.logoDataUrl) {
    const parsed = parseDataUrlToBuffer(settings.logoDataUrl);
    if (parsed) {
      const name = `school-logo.${parsed.ext}`;
      zip.file(name, parsed.buffer);
      manifest.schoolLogo = name;
    }
  }
  const studentRows = queryAll<{student_uid: string; name: string; photo_data_url: string}>(
    db,
    "SELECT student_uid, name, photo_data_url FROM students WHERE photo_data_url != ''",
  );
  for (const s of studentRows) {
    const parsed = parseDataUrlToBuffer(s.photo_data_url);
    if (parsed) {
      const file = `students/${s.student_uid}.${parsed.ext}`;
      zip.file(file, parsed.buffer);
      manifest.students[s.student_uid] = file;
    }
  }
  const staffRows = queryAll<{staff_uid: string; name: string; photo_data_url: string}>(
    db,
    "SELECT staff_uid, name, photo_data_url FROM staff WHERE photo_data_url != ''",
  );
  for (const st of staffRows) {
    const parsed = parseDataUrlToBuffer(st.photo_data_url);
    if (parsed) {
      const file = `staff/${st.staff_uid}.${parsed.ext}`;
      zip.file(file, parsed.buffer);
      manifest.staff[st.staff_uid] = file;
    }
  }
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  return zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'});
}

export async function importPhotosZipBuffer(
  db: Database,
  buf: Buffer,
): Promise<{studentsUpdated: number; staffUpdated: number; logoUpdated: boolean}> {
  const zip = await JSZip.loadAsync(buf);
  let studentsUpdated = 0;
  let staffUpdated = 0;
  let logoUpdated = false;
  const now = new Date().toISOString();

  for (const [entryPath, zipObj] of Object.entries(zip.files)) {
    if (zipObj.dir) continue;
    const lower = entryPath.toLowerCase();
    const ext = path.extname(lower).replace('.', '');
    if (!['png', 'jpg', 'jpeg', 'webp'].includes(ext)) continue;
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
    const base64 = (await zipObj.async('nodebuffer')).toString('base64');
    const dataUrl = `data:${mime};base64,${base64}`;
    const baseName = path.basename(entryPath, path.extname(entryPath));

    if (baseName.toLowerCase() === 'school-logo') {
      runExec(db, 'UPDATE school_settings SET logo_data_url = ?, updated_at = ? WHERE id = 1', [dataUrl, now]);
      logoUpdated = true;
    } else if (lower.startsWith('students/') || /^pf-/i.test(baseName)) {
      const existing = queryOne<{id: number}>(db, 'SELECT id FROM students WHERE UPPER(student_uid) = ?', [
        baseName.toUpperCase(),
      ]);
      if (existing) {
        runExec(db, 'UPDATE students SET photo_data_url = ?, updated_at = ? WHERE id = ?', [
          dataUrl,
          now,
          existing.id,
        ]);
        studentsUpdated += 1;
      }
    } else if (lower.startsWith('staff/') || /^stf-/i.test(baseName)) {
      const existing = queryOne<{id: number}>(db, 'SELECT id FROM staff WHERE UPPER(staff_uid) = ?', [
        baseName.toUpperCase(),
      ]);
      if (existing) {
        runExec(db, 'UPDATE staff SET photo_data_url = ? WHERE id = ?', [dataUrl, existing.id]);
        staffUpdated += 1;
      }
    }
  }
  persistDb();
  return {studentsUpdated, staffUpdated, logoUpdated};
}
