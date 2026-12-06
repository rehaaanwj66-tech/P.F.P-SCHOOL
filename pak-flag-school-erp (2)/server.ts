import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import JSZip from 'jszip';
import path from 'path';
import {createServer as createViteServer} from 'vite';
import {
  type AppIconVariant,
  buildDynamicWebManifest,
  clearCustomAppIconStore,
  getCustomIconPngBuffer,
  isAuthorizedAppIconActor,
  readCustomAppIconStore,
  saveCustomAppIconStore,
} from './server/appIconStore';
import {
  type AuthedRequest,
  hasAdminClaimed,
  hasEnvAdminPasscode,
  hashPassword,
  requireAuth,
  requireRole,
  signToken,
  verifyPassword,
} from './server/auth';
import {
  createEncryptedBackupEnvelope,
  decryptAndVerifyBackupEnvelope,
  type EncryptedBackupEnvelope,
  ensureDailyBackup,
  exportFullBackup,
  exportPhotosZipBuffer,
  getDailyBackupContent,
  getDb,
  getSettingsFromDb,
  getSqliteFileBuffer,
  importPhotosZipBuffer,
  listDailyBackups,
  persistDb,
  queryAll,
  queryOne,
  restoreFullBackup,
  restoreRawSqliteBuffer,
  runExec,
  verifyBackupPayload,
} from './server/db';
import type {AuthUser, FullBackupData, UserRole} from './src/types/erp';

const PORT = Number(process.env.PORT || 3000);

function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function logAudit(
  actor: AuthUser | undefined,
  action: string,
  entityType: string,
  entityId: string | number,
  details = '',
) {
  const db = await getDb();
  runExec(
    db,
    `INSERT INTO audit_logs (actor_name, actor_role, action, entity_type, entity_id, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      actor?.fullName || 'System',
      actor?.role || 'system',
      action,
      entityType,
      String(entityId),
      details,
      new Date().toISOString(),
    ],
  );
  persistDb();
}

async function startServer() {
  let db = await getDb();
  const app = express();
  app.use(express.json({limit: '40mb'}));

  // Dynamic Custom School Logo App Icons & PWA Manifest (Android WebAPK / Chrome / iOS)
  app.get('/api/app-icon/status', (_req, res) => {
    const store = readCustomAppIconStore();
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.json({
      hasCustomIcon: Boolean(store),
      versionHash: store?.versionHash || '',
      signature: store?.signature || '',
      schoolName: store?.schoolName || '',
      updatedAt: store?.updatedAt || '',
    });
  });

  app.post('/api/app-icon/sync', async (req, res) => {
    const allowed = await isAuthorizedAppIconActor(req);
    if (!allowed) {
      res.status(401).json({error: 'Sign in with a verified school account to update the server app icon.'});
      return;
    }
    const saved = saveCustomAppIconStore(req.body || {});
    if (!saved) {
      res.status(400).json({error: 'Invalid PNG app icon payload.'});
      return;
    }
    res.json({
      ok: true,
      versionHash: saved.versionHash,
      signature: saved.signature,
      schoolName: saved.schoolName,
    });
  });

  app.post('/api/app-icon/reset', async (req, res) => {
    const allowed = await isAuthorizedAppIconActor(req);
    if (!allowed) {
      res.status(401).json({error: 'Sign in with a verified school account to reset the server app icon.'});
      return;
    }
    clearCustomAppIconStore();
    res.json({ok: true});
  });

  app.get('/api/app-icon/manifest.webmanifest', (_req, res) => {
    const store = readCustomAppIconStore();
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(buildDynamicWebManifest(store));
  });

  app.get('/manifest.webmanifest', (_req, res, next) => {
    const store = readCustomAppIconStore();
    if (!store) {
      next();
      return;
    }
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(buildDynamicWebManifest(store));
  });

  const serveVariantOrStatic = (
    variant: AppIconVariant,
    staticFileName: string,
    req: express.Request,
    res: express.Response,
    next?: express.NextFunction,
  ) => {
    const custom = getCustomIconPngBuffer(variant);
    if (custom) {
      res.setHeader('Content-Type', 'image/png');
      const vParam = String(req.query.v || '');
      res.setHeader(
        'Cache-Control',
        vParam === custom.versionHash ? 'public, max-age=31536000, immutable' : 'no-cache, must-revalidate',
      );
      res.send(custom.buffer);
      return;
    }
    if (next) {
      next();
      return;
    }
    const fallbackPath = path.resolve(process.cwd(), 'public', staticFileName);
    if (fs.existsSync(fallbackPath)) {
      res.sendFile(fallbackPath);
      return;
    }
    res.status(404).end();
  };

  app.get('/api/app-icon/64.png', (req, res) => serveVariantOrStatic('64.png', 'school-logo.png', req, res));
  app.get('/api/app-icon/180.png', (req, res) => serveVariantOrStatic('180.png', 'apple-touch-icon.png', req, res));
  app.get('/api/app-icon/192.png', (req, res) => serveVariantOrStatic('192.png', 'pwa-192x192.png', req, res));
  app.get('/api/app-icon/512.png', (req, res) => serveVariantOrStatic('512.png', 'pwa-512x512.png', req, res));
  app.get('/api/app-icon/maskable-512.png', (req, res) =>
    serveVariantOrStatic('maskable-512.png', 'pwa-maskable-512x512.png', req, res),
  );

  app.get('/pwa-192x192.png', (req, res, next) => serveVariantOrStatic('192.png', 'pwa-192x192.png', req, res, next));
  app.get('/pwa-512x512.png', (req, res, next) => serveVariantOrStatic('512.png', 'pwa-512x512.png', req, res, next));
  app.get('/pwa-maskable-512x512.png', (req, res, next) =>
    serveVariantOrStatic('maskable-512.png', 'pwa-maskable-512x512.png', req, res, next),
  );
  app.get('/apple-touch-icon.png', (req, res, next) =>
    serveVariantOrStatic('180.png', 'apple-touch-icon.png', req, res, next),
  );
  app.get('/school-logo.png', (req, res, next) => serveVariantOrStatic('192.png', 'school-logo.png', req, res, next));

  // Health & Public Branding (Login & Splash only)
  app.get('/api/health', (_req, res) => {
    res.json({ok: true, timestamp: new Date().toISOString()});
  });

  app.get('/api/public/school-branding', (_req, res) => {
    const s = getSettingsFromDb(db);
    res.json({
      schoolName: s.schoolName,
      principalName: s.principalName,
      campusPhone: s.campusPhone,
      address: s.address,
      academicSession: s.academicSession,
      logoDataUrl: s.logoDataUrl,
      language: s.language,
      theme: s.theme,
    });
  });

  // Auth Status & First-Run Setup
  app.get('/api/auth/status', (_req, res) => {
    const envActive = hasEnvAdminPasscode();
    const adminClaimed = hasAdminClaimed(db);
    res.json({
      needsSetup: !envActive && !adminClaimed,
      envPasscodeActive: envActive,
      adminClaimed,
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    if (hasEnvAdminPasscode() || hasAdminClaimed(db)) {
      res.status(403).json({error: 'Admin setup is already completed or locked by environment configuration.'});
      return;
    }
    const {username, fullName, email, password} = req.body as {
      username?: string;
      fullName?: string;
      email?: string;
      password?: string;
    };
    const cleanUser = String(username || 'principal').trim().toLowerCase();
    const cleanName = String(fullName || 'Rehan Khan').trim();
    const cleanEmail = String(email || '').trim();
    const cleanPass = String(password || '');
    if (!cleanUser || cleanPass.length < 6) {
      res.status(400).json({error: 'Username is required and password must be at least 6 characters.'});
      return;
    }
    const {hash, salt} = hashPassword(cleanPass);
    const now = new Date().toISOString();
    runExec(
      db,
      `INSERT INTO users (username, full_name, email, role, password_hash, salt, active, created_at)
       VALUES (?, ?, ?, 'admin', ?, ?, 1, ?)`,
      [cleanUser, cleanName, cleanEmail, hash, salt, now],
    );
    persistDb();
    const created = queryOne<{id: number}>(db, 'SELECT last_insert_rowid() as id');
    const authUser: AuthUser = {
      id: Number(created?.id || 1),
      username: cleanUser,
      fullName: cleanName,
      email: cleanEmail,
      role: 'admin',
    };
    const token = signToken(authUser);
    res.json({token, user: authUser});
  });

  app.post('/api/auth/login', (req, res) => {
    const {username, password} = req.body as {username?: string; password?: string};
    const cleanInput = String(username || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    if (!cleanInput || !cleanPass) {
      res.status(400).json({error: 'Please enter both username and password.'});
      return;
    }

    // Check env ADMIN_PASSCODE override if logging in as admin/principal
    const envPass = process.env.ADMIN_PASSCODE?.trim();
    if (envPass && (cleanInput === 'admin' || cleanInput === 'principal') && cleanPass === envPass) {
      const settings = getSettingsFromDb(db);
      const authUser: AuthUser = {
        id: 0,
        username: cleanInput,
        fullName: settings.principalName || 'Principal',
        email: '',
        role: 'admin',
      };
      const token = signToken(authUser);
      res.json({token, user: authUser});
      return;
    }

    const row = queryOne<Record<string, unknown>>(
      db,
      'SELECT * FROM users WHERE (LOWER(username) = ? OR LOWER(email) = ?) AND active = 1',
      [cleanInput, cleanInput],
    );
    if (!row || !verifyPassword(cleanPass, String(row.password_hash), String(row.salt))) {
      res.status(401).json({error: 'Invalid username or password.'});
      return;
    }
    const authUser: AuthUser = {
      id: Number(row.id),
      username: String(row.username),
      fullName: String(row.full_name),
      email: String(row.email || ''),
      role: row.role as UserRole,
      linkedStaffId: row.linked_staff_id === null ? null : Number(row.linked_staff_id),
      linkedStudentId: row.linked_student_id === null ? null : Number(row.linked_student_id),
    };
    const token = signToken(authUser);
    res.json({token, user: authUser});
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({user: req.authUser});
  });

  // User Accounts Management (Admin only)
  app.get('/api/users', requireAuth, requireRole('admin'), (_req, res) => {
    const users = queryAll<Record<string, unknown>>(
      db,
      'SELECT id, username, full_name, email, role, linked_staff_id, linked_student_id, active, created_at FROM users ORDER BY id ASC',
    ).map((u) => ({
      id: Number(u.id),
      username: String(u.username),
      fullName: String(u.full_name),
      email: String(u.email || ''),
      role: u.role as UserRole,
      linkedStaffId: u.linked_staff_id === null ? null : Number(u.linked_staff_id),
      linkedStudentId: u.linked_student_id === null ? null : Number(u.linked_student_id),
      active: Number(u.active),
      createdAt: String(u.created_at),
    }));
    res.json({users});
  });

  app.post('/api/users', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const {username, fullName, email, role, password, linkedStaffId, linkedStudentId} = req.body as {
      username?: string;
      fullName?: string;
      email?: string;
      role?: UserRole;
      password?: string;
      linkedStaffId?: number | null;
      linkedStudentId?: number | null;
    };
    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanName = String(fullName || '').trim();
    const cleanPass = String(password || '');
    const validRoles: UserRole[] = ['admin', 'teacher', 'accountant', 'attendance_operator', 'parent'];
    if (!cleanUser || !cleanName || cleanPass.length < 6 || !role || !validRoles.includes(role)) {
      res.status(400).json({error: 'Valid username, full name, role, and password (min 6 chars) are required.'});
      return;
    }
    const existing = queryOne(db, 'SELECT id FROM users WHERE LOWER(username) = ?', [cleanUser]);
    if (existing) {
      res.status(409).json({error: 'Username already exists.'});
      return;
    }
    const {hash, salt} = hashPassword(cleanPass);
    const now = new Date().toISOString();
    runExec(
      db,
      `INSERT INTO users (username, full_name, email, role, linked_staff_id, linked_student_id, password_hash, salt, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [cleanUser, cleanName, String(email || '').trim(), role, linkedStaffId ?? null, linkedStudentId ?? null, hash, salt, now],
    );
    persistDb();
    await logAudit(req.authUser, 'CREATE', 'user', cleanUser, `Created ${role} user ${cleanUser}`);
    res.status(201).json({ok: true});
  });

  app.put('/api/users/:id', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = queryOne<Record<string, unknown>>(db, 'SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) {
      res.status(404).json({error: 'User account not found.'});
      return;
    }
    const {fullName, email, role, active, password, linkedStaffId, linkedStudentId} = req.body as {
      fullName?: string;
      email?: string;
      role?: UserRole;
      active?: boolean | number;
      password?: string;
      linkedStaffId?: number | null;
      linkedStudentId?: number | null;
    };
    const validRoles: UserRole[] = ['admin', 'teacher', 'accountant', 'attendance_operator', 'parent'];
    const nextRole = role && validRoles.includes(role) ? role : (existing.role as UserRole);
    const nextName = String(fullName ?? existing.full_name).trim();
    const nextEmail = String(email ?? existing.email ?? '').trim();
    const nextActive = active !== undefined ? (active ? 1 : 0) : Number(existing.active);
    if (!nextName) {
      res.status(400).json({error: 'Full name cannot be empty.'});
      return;
    }
    if (req.authUser?.id === id && nextActive === 0) {
      res.status(400).json({error: 'Cannot deactivate your currently signed-in account.'});
      return;
    }
    runExec(
      db,
      'UPDATE users SET full_name = ?, email = ?, role = ?, active = ?, linked_staff_id = ?, linked_student_id = ? WHERE id = ?',
      [
        nextName,
        nextEmail,
        nextRole,
        nextActive,
        linkedStaffId !== undefined ? linkedStaffId : (existing.linked_staff_id as number | null),
        linkedStudentId !== undefined ? linkedStudentId : (existing.linked_student_id as number | null),
        id,
      ],
    );
    if (typeof password === 'string' && password.length > 0) {
      if (password.length < 6) {
        res.status(400).json({error: 'New password must be at least 6 characters.'});
        return;
      }
      const {hash, salt} = hashPassword(password);
      runExec(db, 'UPDATE users SET password_hash = ?, salt = ? WHERE id = ?', [hash, salt, id]);
    }
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'user', String(existing.username), `Updated account (${nextRole})`);
    res.json({ok: true});
  });

  app.delete('/api/users/:id', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (req.authUser && req.authUser.id === id) {
      res.status(400).json({error: 'Cannot delete the currently signed-in account.'});
      return;
    }
    runExec(db, 'DELETE FROM users WHERE id = ?', [id]);
    persistDb();
    await logAudit(req.authUser, 'DELETE', 'user', id, 'Deleted user account');
    res.json({ok: true});
  });

  // Bootstrap all data for authenticated workspace
  app.get('/api/bootstrap', requireAuth, (req: AuthedRequest, res) => {
    const data = exportFullBackup(db);
    if (req.authUser?.role === 'parent' && req.authUser.linkedStudentId) {
      const sid = req.authUser.linkedStudentId;
      const linkedStudent = data.students.find((s) => s.id === sid);
      data.students = data.students.filter((s) => s.id === sid);
      data.attendance = data.attendance.filter((a) => a.studentId === sid);
      data.feeChallans = data.feeChallans.filter((c) => c.studentId === sid);
      data.feePayments = data.feePayments.filter((p) => p.studentId === sid);
      data.examMarks = data.examMarks.filter((m) => m.studentId === sid);
      data.certificates = data.certificates.filter((c) => c.studentId === sid);
      if (linkedStudent) {
        data.homework = data.homework.filter(
          (h) =>
            h.className === 'All Classes' ||
            h.className === linkedStudent.className,
        );
      }
      data.staffSalaries = [];
      data.ledgerEntries = [];
      data.auditLogs = [];
    }
    res.json(data);
  });

  // Settings
  app.put('/api/settings', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const current = getSettingsFromDb(db);
    const now = new Date().toISOString();
    const smsUrl = String(body.smsGatewayUrl ?? current.smsGatewayUrl ?? '').trim();
    if (smsUrl && !isAllowedExternalUrl(smsUrl)) {
      res.status(400).json({error: 'SMS Gateway URL must be a valid public http(s) endpoint.'});
      return;
    }
    const cloudSyncUrl = String(body.cloudSyncUrl ?? current.cloudSyncUrl ?? '').trim();
    if (cloudSyncUrl && !isAllowedExternalUrl(cloudSyncUrl)) {
      res.status(400).json({error: 'Cloud Sync URL must be a valid public http(s) endpoint.'});
      return;
    }
    runExec(
      db,
      `UPDATE school_settings SET
        school_name = ?, principal_name = ?, campus_phone = ?, address = ?, academic_session = ?,
        currency = ?, timezone = ?, language = ?, theme = ?, logo_data_url = ?,
        classes_json = ?, class_capacities_json = ?, disabled_classes_json = ?,
        sections_json = ?, subjects_json = ?, subject_configs_json = ?, fee_structure_json = ?,
        late_fee_per_day = ?, auto_generate_monthly_fees = ?,
        school_start_time = ?, late_after_time = ?, school_end_time = ?, passing_percentage = ?,
        grading_rules_json = ?, templates_json = ?, sms_templates_json = ?,
        sms_gateway_url = ?, cloud_sync_url = ?, updated_at = ?
       WHERE id = 1`,
      [
        String(body.schoolName ?? current.schoolName),
        String(body.principalName ?? current.principalName),
        String(body.campusPhone ?? current.campusPhone),
        String(body.address ?? current.address),
        String(body.academicSession ?? current.academicSession),
        String(body.currency ?? current.currency),
        String(body.timezone ?? current.timezone),
        body.language === 'ur' ? 'ur' : 'en',
        body.theme === 'dark' ? 'dark' : 'light',
        String(body.logoDataUrl ?? current.logoDataUrl),
        JSON.stringify(body.classes ?? current.classes),
        JSON.stringify(body.classCapacities ?? current.classCapacities ?? {}),
        JSON.stringify(body.disabledClasses ?? current.disabledClasses ?? []),
        JSON.stringify(body.sections ?? current.sections),
        JSON.stringify(body.subjects ?? current.subjects),
        JSON.stringify(body.subjectConfigs ?? current.subjectConfigs ?? {}),
        JSON.stringify(body.feeStructure ?? current.feeStructure),
        Number(body.lateFeePerDay ?? current.lateFeePerDay ?? 0),
        (body.autoGenerateMonthlyFees ?? current.autoGenerateMonthlyFees) ? 1 : 0,
        String(body.schoolStartTime ?? current.schoolStartTime),
        String(body.lateAfterTime ?? current.lateAfterTime),
        String(body.schoolEndTime ?? current.schoolEndTime),
        Number(body.passingPercentage ?? current.passingPercentage),
        JSON.stringify(body.gradingRules ?? current.gradingRules),
        JSON.stringify(body.templates ?? current.templates),
        JSON.stringify(body.smsTemplates ?? current.smsTemplates),
        smsUrl,
        cloudSyncUrl,
        now,
      ],
    );
    if (typeof body.smsGatewayApiKey === 'string' && body.smsGatewayApiKey.trim()) {
      runExec(db, 'UPDATE school_settings SET sms_gateway_api_key = ? WHERE id = 1', [
        body.smsGatewayApiKey.trim(),
      ]);
    }
    if (typeof body.cloudSyncKey === 'string' && body.cloudSyncKey.trim()) {
      runExec(db, 'UPDATE school_settings SET cloud_sync_key = ? WHERE id = 1', [
        body.cloudSyncKey.trim(),
      ]);
    }
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'school_settings', 1, 'Updated school settings & templates');
    res.json({settings: getSettingsFromDb(db)});
  });

  // Students CRUD + Promote/Withdraw + Excel Import
  app.post('/api/students', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const b = req.body as Record<string, unknown>;
    const name = String(b.name || '').trim();
    const fatherName = String(b.fatherName || '').trim();
    const className = String(b.className || '').trim();
    const rollNumber = String(b.rollNumber || '').trim();
    const fatherMobile = String(b.fatherMobile || '').trim();
    if (!name || !fatherName || !className || !rollNumber || !fatherMobile) {
      res.status(400).json({error: 'Student Name, Father Name, Class, Roll Number, and Father Mobile are required.'});
      return;
    }

    const settings = getSettingsFromDb(db);
    if (settings.disabledClasses?.includes(className)) {
      res.status(400).json({error: `${className} is currently disabled in School Settings.`});
      return;
    }
    const cap = settings.classCapacities?.[className] ?? 100;
    const activeCntRow = queryOne<{cnt: number}>(
      db,
      'SELECT COUNT(*) as cnt FROM students WHERE class_name = ? AND status = "Active"',
      [className],
    );
    const activeCnt = Number(activeCntRow?.cnt ?? 0);
    if (!b.allowCapacityOverride && activeCnt >= cap) {
      res.status(409).json({
        error: `${className} has reached its configured capacity (${activeCnt}/${cap}). Update class capacity in Settings before admitting more students.`,
      });
      return;
    }

    const now = new Date().toISOString();
    const countRow = queryOne<{maxId: number}>(db, 'SELECT COALESCE(MAX(id), 0) as maxId FROM students');
    const nextNum = Number(countRow?.maxId ?? 0) + 1;
    const studentUid = String(b.studentUid || '').trim() || `PF-2026-${String(nextNum).padStart(4, '0')}`;
    const admissionNo = String(b.admissionNo || '').trim() || `ADM-${1000 + nextNum}`;

    const dupCheck = queryOne(
      db,
      'SELECT id FROM students WHERE admission_no = ? OR student_uid = ? OR (class_name = ? AND section = ? AND roll_number = ? AND status = "Active")',
      [admissionNo, studentUid, className, String(b.section || 'A'), rollNumber],
    );
    if (dupCheck) {
      res.status(409).json({error: 'Duplicate Admission Number, Student ID, or Roll Number in the same class/section.'});
      return;
    }

    runExec(
      db,
      `INSERT INTO students (
        student_uid, admission_no, roll_number, name, father_name, mother_name, dob, gender,
        photo_data_url, class_name, section, admission_date, father_mobile, mother_mobile,
        whatsapp_number, address, previous_school, monthly_fee, admission_fee, discount,
        scholarship, emergency_contact, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        studentUid,
        admissionNo,
        rollNumber,
        name,
        fatherName,
        String(b.motherName || ''),
        String(b.dob || ''),
        String(b.gender || 'Male'),
        String(b.photoDataUrl || ''),
        className,
        String(b.section || 'A'),
        String(b.admissionDate || now.slice(0, 10)),
        fatherMobile,
        String(b.motherMobile || ''),
        String(b.whatsappNumber || fatherMobile),
        String(b.address || ''),
        String(b.previousSchool || ''),
        Number(b.monthlyFee || 0),
        Number(b.admissionFee || 0),
        Number(b.discount || 0),
        Number(b.scholarship || 0),
        String(b.emergencyContact || fatherMobile),
        String(b.status || 'Active'),
        now,
        now,
      ],
    );

    const inserted = queryOne<{id: number}>(db, 'SELECT last_insert_rowid() as id');
    const newId = Number(inserted?.id);

    // Auto-generate initial monthly fee challan if requested
    if (b.generateInitialChallan !== false) {
      const monthKey = String(b.admissionDate || now.slice(0, 10)).slice(0, 7);
      const tuition = Number(b.monthlyFee || 0);
      const admFee = Number(b.admissionFee || 0);
      const disc = Number(b.discount || 0);
      const sch = Number(b.scholarship || 0);
      const total = Math.max(0, tuition + admFee - disc - sch);
      if (total > 0) {
        const challanNo = `CHL-${monthKey.replace('-', '')}-${String(newId).padStart(3, '0')}`;
        runExec(
          db,
          `INSERT INTO fee_challans (
            challan_no, student_id, month_key, due_date, tuition_fee, admission_fee, exam_fee,
            annual_fee, other_charges, previous_balance, discount, scholarship, total_amount,
            paid_amount, balance_amount, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, ?, 0, ?, 'Unpaid', ?, ?)`,
          [challanNo, newId, monthKey, `${monthKey}-10`, tuition, admFee, disc, sch, total, total, now, now],
        );
      }
    }

    persistDb();
    await logAudit(req.authUser, 'CREATE', 'student', studentUid, `Admitted ${name} (${className})`);
    res.status(201).json({id: newId, studentUid, admissionNo});
  });

  app.put('/api/students/:id', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    const existing = queryOne<Record<string, unknown>>(db, 'SELECT id, updated_at FROM students WHERE id = ?', [id]);
    if (!existing) {
      res.status(404).json({error: 'Student record not found.'});
      return;
    }
    if (
      typeof b.expectedUpdatedAt === 'string' &&
      b.expectedUpdatedAt &&
      !b.forceOverwrite &&
      String(existing.updated_at || '') !== b.expectedUpdatedAt
    ) {
      res.status(409).json({
        conflict: true,
        serverUpdatedAt: String(existing.updated_at || ''),
        error: `Conflict: Student record #${id} was modified on the server (${existing.updated_at}) after your offline edit.`,
      });
      return;
    }
    const now = new Date().toISOString();
    runExec(
      db,
      `UPDATE students SET
        roll_number = ?, name = ?, father_name = ?, mother_name = ?, dob = ?, gender = ?,
        photo_data_url = ?, class_name = ?, section = ?, admission_date = ?, father_mobile = ?,
        mother_mobile = ?, whatsapp_number = ?, address = ?, previous_school = ?, monthly_fee = ?,
        admission_fee = ?, discount = ?, scholarship = ?, emergency_contact = ?, status = ?, updated_at = ?
       WHERE id = ?`,
      [
        String(b.rollNumber || ''),
        String(b.name || ''),
        String(b.fatherName || ''),
        String(b.motherName || ''),
        String(b.dob || ''),
        String(b.gender || 'Male'),
        String(b.photoDataUrl || ''),
        String(b.className || ''),
        String(b.section || 'A'),
        String(b.admissionDate || now.slice(0, 10)),
        String(b.fatherMobile || ''),
        String(b.motherMobile || ''),
        String(b.whatsappNumber || ''),
        String(b.address || ''),
        String(b.previousSchool || ''),
        Number(b.monthlyFee || 0),
        Number(b.admissionFee || 0),
        Number(b.discount || 0),
        Number(b.scholarship || 0),
        String(b.emergencyContact || ''),
        String(b.status || 'Active'),
        now,
        id,
      ],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'student', id, `Updated student ${String(b.name || id)}`);
    res.json({ok: true});
  });

  app.post('/api/students/:id/promote', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const {nextClass, nextSection} = req.body as {nextClass?: string; nextSection?: string};
    if (!nextClass) {
      res.status(400).json({error: 'Target class is required for promotion.'});
      return;
    }
    const now = new Date().toISOString();
    runExec(
      db,
      'UPDATE students SET class_name = ?, section = ?, status = "Active", updated_at = ? WHERE id = ?',
      [nextClass, nextSection || 'A', now, id],
    );
    persistDb();
    await logAudit(req.authUser, 'PROMOTE', 'student', id, `Promoted to ${nextClass} (${nextSection || 'A'})`);
    res.json({ok: true});
  });

  app.post('/api/students/bulk-promote', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const {studentIds, nextClass, nextSection, updateFeeToClassRate} = req.body as {
      studentIds?: number[];
      nextClass?: string;
      nextSection?: string;
      updateFeeToClassRate?: boolean;
    };
    if (!Array.isArray(studentIds) || studentIds.length === 0 || !nextClass) {
      res.status(400).json({error: 'Select at least one student and a target class.'});
      return;
    }
    const settings = getSettingsFromDb(db);
    const feeRate = settings.feeStructure?.[nextClass]?.monthlyFee;
    const now = new Date().toISOString();
    let promoted = 0;
    for (const rawId of studentIds) {
      const sid = Number(rawId);
      if (!Number.isFinite(sid) || sid <= 0) continue;
      if (updateFeeToClassRate && typeof feeRate === 'number' && feeRate > 0) {
        runExec(
          db,
          'UPDATE students SET class_name = ?, section = COALESCE(NULLIF(?, ""), section), monthly_fee = ?, status = "Active", updated_at = ? WHERE id = ?',
          [nextClass, nextSection || '', feeRate, now, sid],
        );
      } else {
        runExec(
          db,
          'UPDATE students SET class_name = ?, section = COALESCE(NULLIF(?, ""), section), status = "Active", updated_at = ? WHERE id = ?',
          [nextClass, nextSection || '', now, sid],
        );
      }
      promoted += 1;
    }
    persistDb();
    await logAudit(req.authUser, 'BULK_PROMOTE', 'student', nextClass, `Bulk promoted ${promoted} students to ${nextClass}`);
    res.json({ok: true, promoted});
  });

  app.post('/api/students/:id/withdraw', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const now = new Date().toISOString();
    runExec(db, 'UPDATE students SET status = "Withdrawn", updated_at = ? WHERE id = ?', [now, id]);
    persistDb();
    await logAudit(req.authUser, 'WITHDRAW', 'student', id, 'Marked student as Withdrawn');
    res.json({ok: true});
  });

  app.delete('/api/students/:id', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    runExec(db, 'DELETE FROM attendance WHERE student_id = ?', [id]);
    runExec(db, 'DELETE FROM fee_challans WHERE student_id = ?', [id]);
    runExec(db, 'DELETE FROM fee_payments WHERE student_id = ?', [id]);
    runExec(db, 'DELETE FROM exam_marks WHERE student_id = ?', [id]);
    runExec(db, 'DELETE FROM certificates WHERE student_id = ?', [id]);
    runExec(db, 'DELETE FROM students WHERE id = ?', [id]);
    persistDb();
    await logAudit(req.authUser, 'DELETE', 'student', id, 'Deleted student record');
    res.json({ok: true});
  });

  app.post('/api/students/import', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const {rows} = req.body as {rows?: Array<Record<string, unknown>>};
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({error: 'No rows provided for import.'});
      return;
    }
    const now = new Date().toISOString();
    const countRow = queryOne<{maxId: number}>(db, 'SELECT COALESCE(MAX(id), 0) as maxId FROM students');
    let seq = Number(countRow?.maxId ?? 0);
    let imported = 0;
    for (const r of rows) {
      const name = String(r.name || r['Student Name'] || '').trim();
      const fatherName = String(r.fatherName || r["Father's Name"] || '').trim();
      const className = String(r.className || r.Class || '').trim();
      const rollNumber = String(r.rollNumber || r['Roll Number'] || '').trim();
      if (!name || !fatherName || !className) continue;
      seq += 1;
      const uid = String(r.studentUid || `PF-2026-${String(seq).padStart(4, '0')}`);
      const adm = String(r.admissionNo || `ADM-${1000 + seq}`);
      try {
        runExec(
          db,
          `INSERT INTO students (
            student_uid, admission_no, roll_number, name, father_name, mother_name, dob, gender,
            photo_data_url, class_name, section, admission_date, father_mobile, mother_mobile,
            whatsapp_number, address, previous_school, monthly_fee, admission_fee, discount,
            scholarship, emergency_contact, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, '', ?, ?, '', ?, ?, ?, ?, '', ?, ?, '', ?, 0, 0, 0, ?, 'Active', ?, ?)`,
          [
            uid,
            adm,
            rollNumber || String(seq),
            name,
            fatherName,
            String(r.dob || ''),
            String(r.gender || 'Male'),
            className,
            String(r.section || r.Section || 'A'),
            now.slice(0, 10),
            String(r.fatherMobile || r['Father Mobile'] || '+92 300 0000000'),
            String(r.whatsappNumber || r.fatherMobile || '+92 300 0000000'),
            String(r.address || r.Address || ''),
            Number(r.monthlyFee || r['Monthly Fee'] || 3000),
            String(r.fatherMobile || '+92 300 0000000'),
            now,
            now,
          ],
        );
        imported += 1;
      } catch {
        // skip duplicate row
      }
    }
    persistDb();
    await logAudit(req.authUser, 'IMPORT', 'student', imported, `Imported ${imported} students via Excel`);
    res.json({imported});
  });

  // Attendance
  app.post('/api/attendance', requireAuth, requireRole('admin', 'teacher', 'attendance_operator'), async (req: AuthedRequest, res) => {
    const {date, records} = req.body as {
      date?: string;
      records?: Array<{studentId: number; status: string; checkInTime?: string; remarks?: string}>;
    };
    if (!date || !Array.isArray(records)) {
      res.status(400).json({error: 'Date and attendance records are required.'});
      return;
    }
    const now = new Date().toISOString();
    for (const rec of records) {
      runExec(
        db,
        `INSERT INTO attendance (student_id, date, status, check_in_time, source, remarks, sms_sent, created_at)
         VALUES (?, ?, ?, ?, 'manual', ?, 0, ?)
         ON CONFLICT(student_id, date) DO UPDATE SET
           status = excluded.status,
           check_in_time = COALESCE(NULLIF(excluded.check_in_time, ''), attendance.check_in_time),
           remarks = excluded.remarks`,
        [rec.studentId, date, rec.status, rec.checkInTime || new Date().toTimeString().slice(0, 5), rec.remarks || '', now],
      );
    }
    persistDb();
    await logAudit(req.authUser, 'SAVE', 'attendance', date, `Saved ${records.length} student attendance entries`);
    res.json({ok: true, count: records.length});
  });

  app.post('/api/attendance/qr', requireAuth, requireRole('admin', 'teacher', 'attendance_operator'), async (req: AuthedRequest, res) => {
    const {qrValue, date} = req.body as {qrValue?: string; date?: string};
    const code = String(qrValue || '').trim();
    const targetDate = date || new Date().toISOString().slice(0, 10);
    if (!code) {
      res.status(400).json({error: 'Empty QR code payload.'});
      return;
    }
    // Support JSON QR payload or raw studentUid / admissionNo
    let lookupUid = code;
    if (code.startsWith('{')) {
      try {
        const parsed = JSON.parse(code) as {studentUid?: string; uid?: string; id?: number};
        lookupUid = parsed.studentUid || parsed.uid || String(parsed.id || '');
      } catch {
        // use raw
      }
    }
    const student = queryOne<Record<string, unknown>>(
      db,
      'SELECT * FROM students WHERE (student_uid = ? OR admission_no = ? OR CAST(id AS TEXT) = ?) AND status = "Active"',
      [lookupUid, lookupUid, lookupUid],
    );
    if (!student) {
      res.status(404).json({error: `No active student matched QR identifier "${lookupUid}".`});
      return;
    }
    const studentId = Number(student.id);
    const existing = queryOne<Record<string, unknown>>(
      db,
      'SELECT * FROM attendance WHERE student_id = ? AND date = ?',
      [studentId, targetDate],
    );
    if (existing) {
      res.status(409).json({
        duplicate: true,
        error: `Attendance already marked today (${existing.status} at ${existing.check_in_time}) for ${student.name}.`,
        student: {
          id: studentId,
          studentUid: student.student_uid,
          name: student.name,
          className: student.class_name,
          section: student.section,
          rollNumber: student.roll_number,
          photoDataUrl: student.photo_data_url,
        },
        existingStatus: existing.status,
      });
      return;
    }

    const settings = getSettingsFromDb(db);
    const nowTime = new Date().toTimeString().slice(0, 5);
    const isLate = nowTime > settings.lateAfterTime;
    const status = isLate ? 'Late' : 'Present';
    const nowIso = new Date().toISOString();
    runExec(
      db,
      `INSERT INTO attendance (student_id, date, status, check_in_time, source, remarks, sms_sent, created_at)
       VALUES (?, ?, ?, ?, 'qr', ?, 0, ?)`,
      [studentId, targetDate, status, nowTime, isLate ? `Arrived after ${settings.lateAfterTime}` : 'QR Scan Check-in', nowIso],
    );
    persistDb();
    await logAudit(req.authUser, 'QR_SCAN', 'attendance', student.student_uid as string, `Marked ${status} at ${nowTime}`);
    res.json({
      ok: true,
      status,
      checkInTime: nowTime,
      student: {
        id: studentId,
        studentUid: student.student_uid,
        name: student.name,
        fatherName: student.father_name,
        className: student.class_name,
        section: student.section,
        rollNumber: student.roll_number,
        photoDataUrl: student.photo_data_url,
      },
    });
  });

  // Fee Challans & Payments
  app.post('/api/fee-challans/generate', requireAuth, requireRole('admin', 'accountant'), async (req: AuthedRequest, res) => {
    const {
      scope,
      studentId,
      className,
      monthKey,
      dueDate,
      examFee = 0,
      annualFee = 0,
      otherCharges = 0,
      lateFee = 0,
      applyAutoLateFee = false,
      includePreviousBalance = true,
    } = req.body as {
      scope: 'individual' | 'class' | 'all';
      studentId?: number;
      className?: string;
      monthKey: string;
      dueDate: string;
      examFee?: number;
      annualFee?: number;
      otherCharges?: number;
      lateFee?: number;
      applyAutoLateFee?: boolean;
      includePreviousBalance?: boolean;
    };

    if (!monthKey || !dueDate) {
      res.status(400).json({error: 'Month and Due Date are required.'});
      return;
    }

    let targets: Array<Record<string, unknown>> = [];
    if (scope === 'individual' && studentId) {
      targets = queryAll(db, 'SELECT * FROM students WHERE id = ? AND status = "Active"', [studentId]);
    } else if (scope === 'class' && className) {
      targets = queryAll(db, 'SELECT * FROM students WHERE class_name = ? AND status = "Active"', [className]);
    } else if (scope === 'all') {
      targets = queryAll(db, 'SELECT * FROM students WHERE status = "Active"');
    }

    const settings = getSettingsFromDb(db);
    const todayIso = new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    let created = 0;
    for (const st of targets) {
      const sid = Number(st.id);
      const exists = queryOne(db, 'SELECT id FROM fee_challans WHERE student_id = ? AND month_key = ?', [sid, monthKey]);
      if (exists) continue;

      let prevBal = 0;
      let autoLate = 0;
      if (includePreviousBalance) {
        const balRow = queryOne<{bal: number}>(
          db,
          'SELECT COALESCE(SUM(balance_amount), 0) as bal FROM fee_challans WHERE student_id = ? AND status != "Paid"',
          [sid],
        );
        prevBal = Number(balRow?.bal ?? 0);
      }
      if (applyAutoLateFee && Number(settings.lateFeePerDay || 0) > 0) {
        const overdue = queryOne<{due_date: string}>(
          db,
          'SELECT due_date FROM fee_challans WHERE student_id = ? AND status != "Paid" AND due_date < ? ORDER BY due_date ASC LIMIT 1',
          [sid, todayIso],
        );
        if (overdue?.due_date) {
          const daysLate = Math.max(
            0,
            Math.floor((Date.parse(todayIso) - Date.parse(overdue.due_date)) / 86400000),
          );
          autoLate = daysLate * Number(settings.lateFeePerDay || 0);
        }
      }

      const tuition = Number(st.monthly_fee || 0);
      const disc = Number(st.discount || 0);
      const sch = Number(st.scholarship || 0);
      const extraCharges = Number(otherCharges) + Number(lateFee) + autoLate;
      const total = Math.max(0, tuition + Number(examFee) + Number(annualFee) + extraCharges + prevBal - disc - sch);
      const challanNo = `CHL-${monthKey.replace('-', '')}-${String(sid).padStart(3, '0')}`;

      runExec(
        db,
        `INSERT INTO fee_challans (
          challan_no, student_id, month_key, due_date, tuition_fee, admission_fee, exam_fee,
          annual_fee, other_charges, previous_balance, discount, scholarship, total_amount,
          paid_amount, balance_amount, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
        [
          challanNo,
          sid,
          monthKey,
          dueDate,
          tuition,
          Number(examFee),
          Number(annualFee),
          extraCharges,
          prevBal,
          disc,
          sch,
          total,
          total,
          total === 0 ? 'Paid' : 'Unpaid',
          now,
          now,
        ],
      );
      created += 1;
    }
    persistDb();
    await logAudit(req.authUser, 'GENERATE', 'fee_challans', monthKey, `Generated ${created} fee challans`);
    res.json({created});
  });

  app.put('/api/fee-challans/:id', requireAuth, requireRole('admin', 'accountant'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const ch = queryOne<Record<string, unknown>>(db, 'SELECT * FROM fee_challans WHERE id = ?', [id]);
    if (!ch) {
      res.status(404).json({error: 'Fee challan not found.'});
      return;
    }
    const b = req.body as Record<string, unknown>;
    const dueDate = String(b.dueDate ?? ch.due_date);
    const tuitionFee = Math.max(0, Number(b.tuitionFee ?? ch.tuition_fee));
    const admissionFee = Math.max(0, Number(b.admissionFee ?? ch.admission_fee));
    const examFee = Math.max(0, Number(b.examFee ?? ch.exam_fee));
    const annualFee = Math.max(0, Number(b.annualFee ?? ch.annual_fee));
    const otherCharges = Math.max(0, Number(b.otherCharges ?? ch.other_charges));
    const previousBalance = Math.max(0, Number(b.previousBalance ?? ch.previous_balance));
    const discount = Math.max(0, Number(b.discount ?? ch.discount));
    const scholarship = Math.max(0, Number(b.scholarship ?? ch.scholarship));
    const paidAmount = Math.max(0, Number(ch.paid_amount ?? 0));
    const totalAmount = Math.max(
      0,
      tuitionFee + admissionFee + examFee + annualFee + otherCharges + previousBalance - discount - scholarship,
    );
    const balanceAmount = Math.max(0, totalAmount - paidAmount);
    const status = balanceAmount <= 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid';
    const now = new Date().toISOString();
    runExec(
      db,
      `UPDATE fee_challans SET
        due_date = ?, tuition_fee = ?, admission_fee = ?, exam_fee = ?, annual_fee = ?,
        other_charges = ?, previous_balance = ?, discount = ?, scholarship = ?,
        total_amount = ?, balance_amount = ?, status = ?, updated_at = ?
       WHERE id = ?`,
      [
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
        now,
        id,
      ],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'fee_challans', String(ch.challan_no), `Updated challan total to PKR ${totalAmount}`);
    res.json({ok: true, totalAmount, balanceAmount, status});
  });

  app.delete('/api/fee-challans/:id', requireAuth, requireRole('admin', 'accountant'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    runExec(db, 'DELETE FROM fee_challans WHERE id = ?', [id]);
    persistDb();
    await logAudit(req.authUser, 'DELETE', 'fee_challans', id, 'Deleted challan');
    res.json({ok: true});
  });

  app.post('/api/fee-payments', requireAuth, requireRole('admin', 'accountant'), async (req: AuthedRequest, res) => {
    const {
      challanId,
      studentId,
      monthKey,
      amountReceived,
      discountGiven = 0,
      paymentDate,
      paymentMethod,
      remarks = '',
      idempotencyKey = '',
    } = req.body as {
      challanId?: number | null;
      studentId: number;
      monthKey: string;
      amountReceived: number;
      discountGiven?: number;
      paymentDate: string;
      paymentMethod: string;
      remarks?: string;
      idempotencyKey?: string;
    };

    if (!studentId || Number(amountReceived) <= 0) {
      res.status(400).json({error: 'Valid student and positive payment amount are required.'});
      return;
    }

    if (idempotencyKey) {
      const dupKey = queryOne<Record<string, unknown>>(
        db,
        'SELECT id, receipt_no, remaining_balance FROM fee_payments WHERE idempotency_key = ?',
        [idempotencyKey],
      );
      if (dupKey) {
        res.json({
          id: Number(dupKey.id),
          receiptNo: String(dupKey.receipt_no),
          remainingBalance: Number(dupKey.remaining_balance),
          duplicatePrevented: true,
        });
        return;
      }
    }

    const recentDup = queryOne<Record<string, unknown>>(
      db,
      `SELECT id, receipt_no, remaining_balance, created_at FROM fee_payments
       WHERE student_id = ? AND COALESCE(challan_id, -1) = COALESCE(?, -1)
         AND amount_received = ? AND payment_date = ?
       ORDER BY id DESC LIMIT 1`,
      [studentId, challanId ?? null, Number(amountReceived), paymentDate || new Date().toISOString().slice(0, 10)],
    );
    if (recentDup && Date.now() - Date.parse(String(recentDup.created_at)) < 10000) {
      res.status(409).json({
        error: `Duplicate fee submission blocked (Receipt ${recentDup.receipt_no} was just recorded).`,
      });
      return;
    }

    const now = new Date().toISOString();
    let prevBal = 0;
    let remaining = 0;
    const targetChallanId = challanId ?? null;

    if (targetChallanId) {
      const ch = queryOne<Record<string, unknown>>(db, 'SELECT * FROM fee_challans WHERE id = ?', [targetChallanId]);
      if (ch) {
        if (String(ch.status) === 'Paid' && Number(ch.balance_amount) <= 0) {
          res.status(409).json({error: `Challan ${ch.challan_no} is already fully paid.`});
          return;
        }
        prevBal = Number(ch.balance_amount || 0);
        const settled = Number(amountReceived) + Number(discountGiven);
        const newPaid = Number(ch.paid_amount || 0) + settled;
        remaining = Math.max(0, Number(ch.total_amount || 0) - newPaid);
        const newStatus = remaining <= 0 ? 'Paid' : 'Partial';
        runExec(
          db,
          'UPDATE fee_challans SET paid_amount = ?, balance_amount = ?, discount = discount + ?, status = ?, updated_at = ? WHERE id = ?',
          [newPaid, remaining, Number(discountGiven), newStatus, now, targetChallanId],
        );
      }
    } else {
      // Advance or direct payment without specific challan
      const balRow = queryOne<{bal: number}>(
        db,
        'SELECT COALESCE(SUM(balance_amount), 0) as bal FROM fee_challans WHERE student_id = ? AND status != "Paid"',
        [studentId],
      );
      prevBal = Number(balRow?.bal ?? 0);
      remaining = Math.max(0, prevBal - Number(amountReceived) - Number(discountGiven));
    }

    const countRow = queryOne<{maxId: number}>(db, 'SELECT COALESCE(MAX(id), 0) as maxId FROM fee_payments');
    const nextNum = Number(countRow?.maxId ?? 0) + 1;
    const receiptNo = `RCP-${(monthKey || now.slice(0, 7)).replace('-', '')}-${String(nextNum).padStart(4, '0')}`;

    runExec(
      db,
      `INSERT INTO fee_payments (
        receipt_no, challan_id, student_id, month_key, amount_received, discount_given,
        previous_balance, remaining_balance, payment_date, payment_method, remarks, received_by, idempotency_key, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        receiptNo,
        targetChallanId,
        studentId,
        monthKey || now.slice(0, 7),
        Number(amountReceived),
        Number(discountGiven),
        prevBal,
        remaining,
        paymentDate || now.slice(0, 10),
        paymentMethod || 'Cash',
        remarks,
        req.authUser?.fullName || 'Admin',
        idempotencyKey,
        now,
      ],
    );

    const inserted = queryOne<{id: number}>(db, 'SELECT last_insert_rowid() as id');
    const st = queryOne<{name: string}>(db, 'SELECT name FROM students WHERE id = ?', [studentId]);

    runExec(
      db,
      `INSERT INTO ledger_entries (entry_date, entry_type, category, description, amount, reference_no, created_by, created_at)
       VALUES (?, 'Income', 'Student Fee', ?, ?, ?, ?, ?)`,
      [
        paymentDate || now.slice(0, 10),
        `Fee Receipt ${receiptNo} — ${st?.name || `Student #${studentId}`}`,
        Number(amountReceived),
        receiptNo,
        req.authUser?.fullName || 'Admin',
        now,
      ],
    );

    persistDb();
    await logAudit(req.authUser, 'PAYMENT', 'fee_payments', receiptNo, `Collected PKR ${amountReceived} from student #${studentId}`);
    res.status(201).json({id: Number(inserted?.id), receiptNo, remainingBalance: remaining});
  });

  app.put('/api/fee-payments/:id', requireAuth, requireRole('admin', 'accountant'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = queryOne<Record<string, unknown>>(db, 'SELECT * FROM fee_payments WHERE id = ?', [id]);
    if (!existing) {
      res.status(404).json({error: 'Payment receipt not found.'});
      return;
    }
    const b = req.body as Record<string, unknown>;
    const paymentDate = String(b.paymentDate ?? existing.payment_date);
    const paymentMethod = String(b.paymentMethod ?? existing.payment_method);
    const remarks = String(b.remarks ?? existing.remarks ?? '');
    runExec(
      db,
      'UPDATE fee_payments SET payment_date = ?, payment_method = ?, remarks = ? WHERE id = ?',
      [paymentDate, paymentMethod, remarks, id],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'fee_payments', String(existing.receipt_no), `Updated receipt details`);
    res.json({ok: true});
  });

  // Staff CRUD, Attendance & Salary
  app.post('/api/staff', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const b = req.body as Record<string, unknown>;
    const name = String(b.name || '').trim();
    const mobile = String(b.mobile || '').trim();
    const designation = String(b.designation || '').trim();
    if (!name || !mobile || !designation) {
      res.status(400).json({error: 'Name, Mobile, and Designation are required.'});
      return;
    }
    const now = new Date().toISOString();
    const countRow = queryOne<{maxId: number}>(db, 'SELECT COALESCE(MAX(id), 0) as maxId FROM staff');
    const uid = `STF-2026-${String(Number(countRow?.maxId ?? 0) + 1).padStart(3, '0')}`;
    runExec(
      db,
      `INSERT INTO staff (staff_uid, name, father_name, address, photo_data_url, mobile, qualification, designation, subjects_json, assigned_classes_json, joining_date, salary, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uid,
        name,
        String(b.fatherName || ''),
        String(b.address || ''),
        String(b.photoDataUrl || ''),
        mobile,
        String(b.qualification || ''),
        designation,
        JSON.stringify(b.subjects || []),
        JSON.stringify(b.assignedClasses || []),
        String(b.joiningDate || now.slice(0, 10)),
        Number(b.salary || 0),
        String(b.status || 'Active'),
        now,
      ],
    );
    persistDb();
    await logAudit(req.authUser, 'CREATE', 'staff', uid, `Added staff ${name}`);
    res.status(201).json({ok: true, staffUid: uid});
  });

  app.put('/api/staff/:id', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    runExec(
      db,
      `UPDATE staff SET
        name = ?, father_name = ?, address = ?, photo_data_url = ?, mobile = ?, qualification = ?, designation = ?,
        subjects_json = ?, assigned_classes_json = ?, joining_date = ?, salary = ?, status = ?
       WHERE id = ?`,
      [
        String(b.name || ''),
        String(b.fatherName || ''),
        String(b.address || ''),
        String(b.photoDataUrl || ''),
        String(b.mobile || ''),
        String(b.qualification || ''),
        String(b.designation || ''),
        JSON.stringify(b.subjects || []),
        JSON.stringify(b.assignedClasses || []),
        String(b.joiningDate || ''),
        Number(b.salary || 0),
        String(b.status || 'Active'),
        id,
      ],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'staff', id, `Updated staff ${String(b.name || id)}`);
    res.json({ok: true});
  });

  app.delete('/api/staff/:id', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    runExec(db, 'DELETE FROM staff_attendance WHERE staff_id = ?', [id]);
    runExec(db, 'DELETE FROM staff_salaries WHERE staff_id = ?', [id]);
    runExec(db, 'DELETE FROM staff WHERE id = ?', [id]);
    persistDb();
    await logAudit(req.authUser, 'DELETE', 'staff', id, 'Deleted staff record');
    res.json({ok: true});
  });

  app.post('/api/staff-attendance', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const {date, records} = req.body as {
      date?: string;
      records?: Array<{staffId: number; status: string; checkInTime?: string; remarks?: string}>;
    };
    if (!date || !Array.isArray(records)) {
      res.status(400).json({error: 'Date and staff records required.'});
      return;
    }
    for (const r of records) {
      runExec(
        db,
        `INSERT INTO staff_attendance (staff_id, date, status, check_in_time, remarks)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(staff_id, date) DO UPDATE SET status = excluded.status, check_in_time = excluded.check_in_time, remarks = excluded.remarks`,
        [r.staffId, date, r.status, r.checkInTime || '08:00', r.remarks || ''],
      );
    }
    persistDb();
    await logAudit(req.authUser, 'SAVE', 'staff_attendance', date, `Saved ${records.length} staff attendance rows`);
    res.json({ok: true});
  });

  app.post('/api/staff-salaries', requireAuth, requireRole('admin', 'accountant'), async (req: AuthedRequest, res) => {
    const {staffId, monthKey, basicSalary, allowances = 0, deductions = 0, paymentDate, paymentMethod = 'Cash'} = req.body as {
      staffId: number;
      monthKey: string;
      basicSalary: number;
      allowances?: number;
      deductions?: number;
      paymentDate: string;
      paymentMethod?: string;
    };
    if (!staffId || !monthKey) {
      res.status(400).json({error: 'Staff member and Month are required.'});
      return;
    }
    const netSalary = Math.max(0, Number(basicSalary) + Number(allowances) - Number(deductions));
    const countRow = queryOne<{maxId: number}>(db, 'SELECT COALESCE(MAX(id), 0) as maxId FROM staff_salaries');
    const receiptNo = `SAL-${monthKey.replace('-', '')}-${String(Number(countRow?.maxId ?? 0) + 1).padStart(3, '0')}`;
    const now = new Date().toISOString();

    runExec(
      db,
      `INSERT INTO staff_salaries (receipt_no, staff_id, month_key, basic_salary, allowances, deductions, net_salary, payment_date, payment_method, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Paid', ?)`,
      [receiptNo, staffId, monthKey, Number(basicSalary), Number(allowances), Number(deductions), netSalary, paymentDate || now.slice(0, 10), paymentMethod, now],
    );

    const stf = queryOne<{name: string}>(db, 'SELECT name FROM staff WHERE id = ?', [staffId]);
    runExec(
      db,
      `INSERT INTO ledger_entries (entry_date, entry_type, category, description, amount, reference_no, created_by, created_at)
       VALUES (?, 'Expense', 'Staff Salary', ?, ?, ?, ?, ?)`,
      [paymentDate || now.slice(0, 10), `Salary ${receiptNo} — ${stf?.name || `Staff #${staffId}`}`, netSalary, receiptNo, req.authUser?.fullName || 'Admin', now],
    );

    persistDb();
    await logAudit(req.authUser, 'PAY_SALARY', 'staff_salaries', receiptNo, `Paid PKR ${netSalary} to staff #${staffId}`);
    res.status(201).json({ok: true, receiptNo, netSalary});
  });

  app.put('/api/staff-salaries/:id', requireAuth, requireRole('admin', 'accountant'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = queryOne<Record<string, unknown>>(db, 'SELECT * FROM staff_salaries WHERE id = ?', [id]);
    if (!existing) {
      res.status(404).json({error: 'Salary slip not found.'});
      return;
    }
    const b = req.body as Record<string, unknown>;
    const basicSalary = Math.max(0, Number(b.basicSalary ?? existing.basic_salary));
    const allowances = Math.max(0, Number(b.allowances ?? existing.allowances));
    const deductions = Math.max(0, Number(b.deductions ?? existing.deductions));
    const netSalary = Math.max(0, basicSalary + allowances - deductions);
    const paymentDate = String(b.paymentDate ?? existing.payment_date);
    const paymentMethod = String(b.paymentMethod ?? existing.payment_method);
    runExec(
      db,
      `UPDATE staff_salaries SET
        basic_salary = ?, allowances = ?, deductions = ?, net_salary = ?, payment_date = ?, payment_method = ?
       WHERE id = ?`,
      [basicSalary, allowances, deductions, netSalary, paymentDate, paymentMethod, id],
    );
    runExec(
      db,
      'UPDATE ledger_entries SET amount = ?, entry_date = ? WHERE reference_no = ?',
      [netSalary, paymentDate, String(existing.receipt_no)],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'staff_salaries', String(existing.receipt_no), `Updated salary slip to PKR ${netSalary}`);
    res.json({ok: true, netSalary});
  });

  // Exams & Marks
  app.post('/api/exams', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const b = req.body as Record<string, unknown>;
    if (!b.name || !b.className || !b.startDate || !b.endDate) {
      res.status(400).json({error: 'Exam name, class, start date, and end date are required.'});
      return;
    }
    const now = new Date().toISOString();
    runExec(
      db,
      `INSERT INTO exams (name, academic_session, class_name, section, start_date, end_date, timings, total_marks_default, notes, timetable_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(b.name),
        String(b.academicSession || '2026-2027'),
        String(b.className),
        String(b.section || 'All'),
        String(b.startDate),
        String(b.endDate),
        String(b.timings || '09:00 AM - 12:00 PM'),
        Number(b.totalMarksDefault || 100),
        String(b.notes || ''),
        JSON.stringify(b.timetable || []),
        now,
      ],
    );
    const inserted = queryOne<{id: number}>(db, 'SELECT last_insert_rowid() as id');
    persistDb();
    await logAudit(req.authUser, 'CREATE', 'exams', String(inserted?.id), `Created exam ${String(b.name)}`);
    res.status(201).json({id: Number(inserted?.id)});
  });

  app.put('/api/exams/:id', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    runExec(
      db,
      `UPDATE exams SET
        name = ?, academic_session = ?, class_name = ?, section = ?, start_date = ?, end_date = ?,
        timings = ?, total_marks_default = ?, notes = ?, timetable_json = ?
       WHERE id = ?`,
      [
        String(b.name || ''),
        String(b.academicSession || '2026-2027'),
        String(b.className || ''),
        String(b.section || 'All'),
        String(b.startDate || ''),
        String(b.endDate || ''),
        String(b.timings || ''),
        Number(b.totalMarksDefault || 100),
        String(b.notes || ''),
        JSON.stringify(b.timetable || []),
        id,
      ],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'exams', id, `Updated exam & timetable #${id}`);
    res.json({ok: true});
  });

  app.delete('/api/exams/:id', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    runExec(db, 'DELETE FROM exam_marks WHERE exam_id = ?', [id]);
    runExec(db, 'DELETE FROM exams WHERE id = ?', [id]);
    persistDb();
    await logAudit(req.authUser, 'DELETE', 'exams', id, 'Deleted exam');
    res.json({ok: true});
  });

  app.post('/api/exam-marks', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const {examId, entries} = req.body as {
      examId?: number;
      entries?: Array<{studentId: number; subject: string; totalMarks: number; obtainedMarks: number; remarks?: string}>;
    };
    if (!examId || !Array.isArray(entries)) {
      res.status(400).json({error: 'Exam ID and marks entries are required.'});
      return;
    }
    const now = new Date().toISOString();
    for (const e of entries) {
      if (Number(e.obtainedMarks) > Number(e.totalMarks) || Number(e.obtainedMarks) < 0) {
        res.status(400).json({error: `Obtained marks for ${e.subject} must be between 0 and ${e.totalMarks}.`});
        return;
      }
      runExec(
        db,
        `INSERT INTO exam_marks (exam_id, student_id, subject, total_marks, obtained_marks, remarks, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(exam_id, student_id, subject) DO UPDATE SET
           total_marks = excluded.total_marks,
           obtained_marks = excluded.obtained_marks,
           remarks = excluded.remarks,
           updated_at = excluded.updated_at`,
        [examId, e.studentId, e.subject, Number(e.totalMarks), Number(e.obtainedMarks), e.remarks || '', now],
      );
    }
    persistDb();
    await logAudit(req.authUser, 'SAVE', 'exam_marks', examId, `Saved ${entries.length} mark entries`);
    res.json({ok: true, count: entries.length});
  });

  // Certificates
  app.post('/api/certificates', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const {studentId, certType, issueDate, details = ''} = req.body as {
      studentId: number;
      certType: string;
      issueDate: string;
      details?: string;
    };
    if (!studentId || !certType) {
      res.status(400).json({error: 'Student and Certificate Type are required.'});
      return;
    }
    const countRow = queryOne<{maxId: number}>(db, 'SELECT COALESCE(MAX(id), 0) as maxId FROM certificates');
    const certNo = `CERT-2026-${String(Number(countRow?.maxId ?? 0) + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();
    runExec(
      db,
      `INSERT INTO certificates (cert_no, student_id, cert_type, issue_date, details, issued_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [certNo, studentId, certType, issueDate || now.slice(0, 10), details, req.authUser?.fullName || 'Principal', now],
    );
    persistDb();
    await logAudit(req.authUser, 'ISSUE', 'certificates', certNo, `Issued ${certType} for student #${studentId}`);
    res.status(201).json({ok: true, certNo});
  });

  app.put('/api/certificates/:id', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = queryOne<Record<string, unknown>>(db, 'SELECT * FROM certificates WHERE id = ?', [id]);
    if (!existing) {
      res.status(404).json({error: 'Certificate record not found.'});
      return;
    }
    const b = req.body as Record<string, unknown>;
    const studentId = Number(b.studentId ?? existing.student_id);
    const certType = String(b.certType ?? existing.cert_type);
    const issueDate = String(b.issueDate ?? existing.issue_date);
    const details = String(b.details ?? existing.details ?? '');
    runExec(
      db,
      'UPDATE certificates SET student_id = ?, cert_type = ?, issue_date = ?, details = ? WHERE id = ?',
      [studentId, certType, issueDate, details, id],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'certificates', String(existing.cert_no), `Updated ${certType}`);
    res.json({ok: true});
  });

  app.delete('/api/certificates/:id', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    runExec(db, 'DELETE FROM certificates WHERE id = ?', [id]);
    persistDb();
    res.json({ok: true});
  });

  // Timetable
  app.post('/api/timetable', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const b = req.body as Record<string, unknown>;
    runExec(
      db,
      `INSERT INTO timetable (class_name, section, day_of_week, period_no, start_time, end_time, subject, teacher_id, room)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(b.className || ''),
        String(b.section || 'A'),
        String(b.dayOfWeek || 'Monday'),
        Number(b.periodNo || 1),
        String(b.startTime || '08:00'),
        String(b.endTime || '08:45'),
        String(b.subject || ''),
        b.teacherId ? Number(b.teacherId) : null,
        String(b.room || ''),
      ],
    );
    persistDb();
    res.status(201).json({ok: true});
  });

  app.put('/api/timetable/:id', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    runExec(
      db,
      `UPDATE timetable SET
        class_name = ?, section = ?, day_of_week = ?, period_no = ?, start_time = ?,
        end_time = ?, subject = ?, teacher_id = ?, room = ?
       WHERE id = ?`,
      [
        String(b.className || ''),
        String(b.section || 'A'),
        String(b.dayOfWeek || 'Monday'),
        Number(b.periodNo || 1),
        String(b.startTime || '08:00'),
        String(b.endTime || '08:45'),
        String(b.subject || ''),
        b.teacherId ? Number(b.teacherId) : null,
        String(b.room || ''),
        id,
      ],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'timetable', id, `Updated timetable period #${id}`);
    res.json({ok: true});
  });

  app.delete('/api/timetable/:id', requireAuth, requireRole('admin', 'teacher'), (_req, res) => {
    runExec(db, 'DELETE FROM timetable WHERE id = ?', [Number(_req.params.id)]);
    persistDb();
    res.json({ok: true});
  });

  // Homework & Student Notices
  app.post('/api/homework', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const b = req.body as Record<string, unknown>;
    const itemType = b.itemType === 'notice' ? 'notice' : 'homework';
    const className = String(b.className || (itemType === 'notice' ? 'All Classes' : '')).trim();
    const section = String(b.section || (itemType === 'notice' ? 'All' : 'A')).trim();
    const subject = String(b.subject || (itemType === 'notice' ? 'General Notice' : '')).trim();
    const title = String(b.title || '').trim();
    const description = String(b.description || '').trim();
    const dueDate = String(b.dueDate || new Date().toISOString().slice(0, 10)).trim();

    if (!className || !subject || !title) {
      res.status(400).json({error: 'Class, Subject/Category, and Title are required.'});
      return;
    }
    const now = new Date().toISOString();
    runExec(
      db,
      `INSERT INTO homework (item_type, class_name, section, subject, title, description, due_date, assigned_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        itemType,
        className,
        section,
        subject,
        title,
        description,
        dueDate,
        req.authUser?.fullName || 'Teacher',
        now,
      ],
    );
    persistDb();
    await logAudit(req.authUser, 'CREATE', 'homework', title, `Created ${itemType}: ${title}`);
    res.status(201).json({ok: true});
  });

  app.put('/api/homework/:id', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: 'Invalid record ID.'});
      return;
    }
    const b = req.body as Record<string, unknown>;
    const itemType = b.itemType === 'notice' ? 'notice' : 'homework';
    const className = String(b.className || '').trim();
    const section = String(b.section || (itemType === 'notice' ? 'All' : 'A')).trim();
    const subject = String(b.subject || (itemType === 'notice' ? 'General Notice' : '')).trim();
    const title = String(b.title || '').trim();
    const description = String(b.description || '').trim();
    const dueDate = String(b.dueDate || '').trim();

    if (!className || !subject || !title) {
      res.status(400).json({error: 'Class, Subject/Category, and Title are required.'});
      return;
    }
    runExec(
      db,
      `UPDATE homework SET item_type = ?, class_name = ?, section = ?, subject = ?, title = ?, description = ?, due_date = ? WHERE id = ?`,
      [itemType, className, section, subject, title, description, dueDate, id],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'homework', id, `Updated ${itemType} ${title}`);
    res.json({ok: true});
  });

  app.delete('/api/homework/:id', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: 'Invalid record ID.'});
      return;
    }
    runExec(db, 'DELETE FROM homework WHERE id = ?', [id]);
    persistDb();
    res.json({ok: true});
  });

  // SMS & Notifications
  app.post('/api/sms', requireAuth, requireRole('admin', 'teacher', 'accountant'), async (req: AuthedRequest, res) => {
    const {recipients} = req.body as {
      recipients?: Array<{name: string; phone: string; message: string; channel: 'SMS' | 'WhatsApp'; studentId?: number | null}>;
    };
    if (!Array.isArray(recipients) || recipients.length === 0) {
      res.status(400).json({error: 'At least one recipient is required.'});
      return;
    }

    const settingsRow = queryOne<Record<string, unknown>>(db, 'SELECT sms_gateway_url, sms_gateway_api_key FROM school_settings WHERE id = 1');
    const gatewayUrl = String(settingsRow?.sms_gateway_url || '').trim();
    const apiKey = String(settingsRow?.sms_gateway_api_key || '').trim();
    const hasGateway = Boolean(gatewayUrl && isAllowedExternalUrl(gatewayUrl));
    const now = new Date().toISOString();
    let sentViaGateway = 0;

    for (const r of recipients) {
      let status = r.channel === 'WhatsApp' ? 'Prepared for WhatsApp' : 'Prepared for Device SMS';
      if (hasGateway && r.channel === 'SMS') {
        try {
          const resp = await fetch(gatewayUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(apiKey ? {Authorization: `Bearer ${apiKey}`} : {}),
            },
            body: JSON.stringify({to: r.phone, message: r.message}),
          });
          status = resp.ok ? 'Sent via Gateway' : `Gateway Error (${resp.status})`;
          if (resp.ok) sentViaGateway += 1;
        } catch {
          status = 'Gateway Unreachable — Prepared';
        }
      }
      runExec(
        db,
        `INSERT INTO sms_logs (recipient_name, recipient_phone, channel, message, status, student_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [r.name, r.phone, r.channel, r.message, status, r.studentId ?? null, now],
      );
      if (r.studentId) {
        runExec(db, 'UPDATE attendance SET sms_sent = 1 WHERE student_id = ? AND date = ?', [
          r.studentId,
          now.slice(0, 10),
        ]);
      }
    }
    persistDb();
    res.json({ok: true, count: recipients.length, hasGateway, sentViaGateway});
  });

  // Ledger Entries
  app.post('/api/ledger', requireAuth, requireRole('admin', 'accountant'), async (req: AuthedRequest, res) => {
    const b = req.body as Record<string, unknown>;
    if (!b.category || !b.description || Number(b.amount) <= 0) {
      res.status(400).json({error: 'Category, description, and positive amount are required.'});
      return;
    }
    const now = new Date().toISOString();
    runExec(
      db,
      `INSERT INTO ledger_entries (entry_date, entry_type, category, description, amount, reference_no, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(b.entryDate || now.slice(0, 10)),
        b.entryType === 'Expense' ? 'Expense' : 'Income',
        String(b.category),
        String(b.description),
        Number(b.amount),
        String(b.referenceNo || ''),
        req.authUser?.fullName || 'Admin',
        now,
      ],
    );
    persistDb();
    await logAudit(req.authUser, 'CREATE', 'ledger_entries', String(b.category), `${b.entryType}: PKR ${b.amount}`);
    res.status(201).json({ok: true});
  });

  app.put('/api/ledger/:id', requireAuth, requireRole('admin', 'accountant'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    if (!b.category || !b.description || Number(b.amount) <= 0) {
      res.status(400).json({error: 'Category, description, and positive amount are required.'});
      return;
    }
    runExec(
      db,
      `UPDATE ledger_entries SET entry_date = ?, entry_type = ?, category = ?, description = ?, amount = ?, reference_no = ? WHERE id = ?`,
      [
        String(b.entryDate || new Date().toISOString().slice(0, 10)),
        b.entryType === 'Expense' ? 'Expense' : 'Income',
        String(b.category),
        String(b.description),
        Number(b.amount),
        String(b.referenceNo || ''),
        id,
      ],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'ledger_entries', id, `Updated ledger entry #${id}`);
    res.json({ok: true});
  });

  app.delete('/api/ledger/:id', requireAuth, requireRole('admin'), (req, res) => {
    runExec(db, 'DELETE FROM ledger_entries WHERE id = ?', [Number(req.params.id)]);
    persistDb();
    res.json({ok: true});
  });

  // School Calendar Events
  app.post('/api/calendar', requireAuth, requireRole('admin', 'teacher'), (req, res) => {
    const b = req.body as Record<string, unknown>;
    if (!b.title || !b.eventDate) {
      res.status(400).json({error: 'Event title and date are required.'});
      return;
    }
    const now = new Date().toISOString();
    runExec(
      db,
      `INSERT INTO calendar_events (title, event_date, end_date, category, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [String(b.title), String(b.eventDate), String(b.endDate || b.eventDate), String(b.category || 'Academic'), String(b.description || ''), now],
    );
    persistDb();
    res.status(201).json({ok: true});
  });

  app.put('/api/calendar/:id', requireAuth, requireRole('admin', 'teacher'), async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    if (!b.title || !b.eventDate) {
      res.status(400).json({error: 'Event title and date are required.'});
      return;
    }
    runExec(
      db,
      `UPDATE calendar_events SET title = ?, event_date = ?, end_date = ?, category = ?, description = ? WHERE id = ?`,
      [String(b.title), String(b.eventDate), String(b.endDate || b.eventDate), String(b.category || 'Academic'), String(b.description || ''), id],
    );
    persistDb();
    await logAudit(req.authUser, 'UPDATE', 'calendar_events', id, `Updated event ${String(b.title)}`);
    res.json({ok: true});
  });

  app.delete('/api/calendar/:id', requireAuth, requireRole('admin'), (req, res) => {
    runExec(db, 'DELETE FROM calendar_events WHERE id = ?', [Number(req.params.id)]);
    persistDb();
    res.json({ok: true});
  });

  // Live QR & Document Verification Lookup
  app.get('/api/verify/:code', requireAuth, (req: AuthedRequest, res) => {
    const raw = String(req.params.code || '').trim();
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
    const student = queryOne<Record<string, unknown>>(
      db,
      'SELECT id, student_uid, admission_no, roll_number, name, father_name, class_name, section, status, photo_data_url FROM students WHERE UPPER(student_uid) = ? OR UPPER(admission_no) = ?',
      [upper, upper],
    );
    if (student) {
      res.json({
        verified: true,
        recordType: 'Student Identity Card',
        code: String(student.student_uid),
        title: String(student.name),
        subtitle: `S/D of ${student.father_name} · ${student.class_name} (${student.section}) · Roll ${student.roll_number}`,
        status: String(student.status),
        photoDataUrl: String(student.photo_data_url || ''),
        details: `Admission #: ${student.admission_no}`,
      });
      return;
    }

    const cert = queryOne<Record<string, unknown>>(
      db,
      `SELECT c.*, s.name as student_name, s.father_name, s.class_name, s.section, s.student_uid
       FROM certificates c LEFT JOIN students s ON s.id = c.student_id
       WHERE UPPER(c.cert_no) = ?`,
      [upper],
    );
    if (cert) {
      res.json({
        verified: true,
        recordType: String(cert.cert_type),
        code: String(cert.cert_no),
        title: String(cert.student_name || `Student #${cert.student_id}`),
        subtitle: `S/D of ${cert.father_name || '-'} · ${cert.class_name || ''} (${cert.section || ''})`,
        status: `Issued ${cert.issue_date}`,
        details: String(cert.details || `Issued by ${cert.issued_by}`),
      });
      return;
    }

    const staffMember = queryOne<Record<string, unknown>>(
      db,
      'SELECT staff_uid, name, designation, qualification, mobile, status, photo_data_url FROM staff WHERE UPPER(staff_uid) = ?',
      [upper],
    );
    if (staffMember) {
      res.json({
        verified: true,
        recordType: 'Faculty & Staff ID Card',
        code: String(staffMember.staff_uid),
        title: String(staffMember.name),
        subtitle: `${staffMember.designation} (${staffMember.qualification || 'Staff'})`,
        status: String(staffMember.status),
        photoDataUrl: String(staffMember.photo_data_url || ''),
        details: `Contact: ${staffMember.mobile}`,
      });
      return;
    }

    const receipt = queryOne<Record<string, unknown>>(
      db,
      `SELECT p.*, s.name as student_name, s.class_name
       FROM fee_payments p LEFT JOIN students s ON s.id = p.student_id
       WHERE UPPER(p.receipt_no) = ?`,
      [upper],
    );
    if (receipt) {
      res.json({
        verified: true,
        recordType: 'Official Fee Receipt',
        code: String(receipt.receipt_no),
        title: String(receipt.student_name || `Student #${receipt.student_id}`),
        subtitle: `Month ${receipt.month_key} · Paid PKR ${Number(receipt.amount_received).toLocaleString()}`,
        status: `Paid on ${receipt.payment_date}`,
        details: `Method: ${receipt.payment_method} · Received by ${receipt.received_by}`,
      });
      return;
    }

    const challan = queryOne<Record<string, unknown>>(
      db,
      `SELECT c.*, s.name as student_name, s.class_name
       FROM fee_challans c LEFT JOIN students s ON s.id = c.student_id
       WHERE UPPER(c.challan_no) = ?`,
      [upper],
    );
    if (challan) {
      res.json({
        verified: true,
        recordType: 'Monthly Fee Challan',
        code: String(challan.challan_no),
        title: String(challan.student_name || `Student #${challan.student_id}`),
        subtitle: `Month ${challan.month_key} · Total PKR ${Number(challan.total_amount).toLocaleString()}`,
        status: String(challan.status),
        details: `Balance Due: PKR ${Number(challan.balance_amount).toLocaleString()} · Due: ${challan.due_date}`,
      });
      return;
    }

    res.status(404).json({verified: false, error: `No authentic record matched code "${code}".`});
  });

  // Backup & Restore
  app.get('/api/backup/export', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const data = exportFullBackup(db);
    await logAudit(req.authUser, 'EXPORT', 'backup', 'json', 'Exported full JSON database backup');
    res.setHeader('Content-Disposition', `attachment; filename="pakflag-erp-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(data);
  });

  app.get('/api/backup/sqlite', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const buf = getSqliteFileBuffer();
    await logAudit(req.authUser, 'EXPORT', 'backup', 'sqlite', 'Downloaded raw SQLite database file');
    res.setHeader('Content-Type', 'application/x-sqlite3');
    res.setHeader('Content-Disposition', `attachment; filename="pakflag_erp_${new Date().toISOString().slice(0, 10)}.sqlite"`);
    res.send(buf);
  });

  app.get('/api/backup/daily', requireAuth, requireRole('admin'), (_req, res) => {
    res.json({backups: listDailyBackups()});
  });

  app.post('/api/backup/daily', requireAuth, requireRole('admin'), (_req, res) => {
    const filePath = ensureDailyBackup(true);
    res.json({ok: true, fileName: path.basename(filePath), backups: listDailyBackups()});
  });

  app.get('/api/backup/daily/:fileName', requireAuth, requireRole('admin'), (req, res) => {
    try {
      const content = getDailyBackupContent(req.params.fileName);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(req.params.fileName)}"`);
      res.send(content);
    } catch (err) {
      res.status(404).json({error: (err as Error).message});
    }
  });

  app.get('/api/backup/source-zip', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    try {
      const rootDir = process.cwd();
      const zip = new JSZip();
      const allowedFiles = [
        '.env.example',
        '.gitignore',
        'USER_MANUAL_AND_DEPLOYMENT.md',
        'capacitor.config.json',
        'index.html',
        'metadata.json',
        'package.json',
        'server.ts',
        'tsconfig.json',
        'vite.config.ts',
      ];
      const allowedDirs = ['src', 'server', 'public', 'electron'];

      for (const rel of allowedFiles) {
        const full = path.join(rootDir, rel);
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          zip.file(rel, fs.readFileSync(full));
        }
      }

      const addDir = (dirRel: string) => {
        const dirAbs = path.join(rootDir, dirRel);
        if (!fs.existsSync(dirAbs)) return;
        for (const entry of fs.readdirSync(dirAbs, {withFileTypes: true})) {
          const nextRel = path.join(dirRel, entry.name);
          if (entry.isDirectory()) {
            addDir(nextRel);
          } else if (entry.isFile()) {
            zip.file(nextRel.replace(/\\/g, '/'), fs.readFileSync(path.join(rootDir, nextRel)));
          }
        }
      };
      for (const d of allowedDirs) addDir(d);

      const buf = await zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'});
      await logAudit(req.authUser, 'EXPORT', 'source_package', 'zip', 'Downloaded clean application source & packaging ZIP');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="pak-flag-school-erp-app-${new Date().toISOString().slice(0, 10)}.zip"`,
      );
      res.send(buf);
    } catch (err) {
      res.status(500).json({error: (err as Error).message});
    }
  });

  app.post('/api/backup/restore', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    try {
      const backup = req.body as FullBackupData;
      restoreFullBackup(db, backup);
      await logAudit(req.authUser, 'RESTORE', 'backup', backup.exportedAt || 'manual', `Restored ${backup.students?.length || 0} student records`);
      res.json({ok: true, restoredStudents: backup.students.length});
    } catch (err) {
      res.status(400).json({error: (err as Error).message});
    }
  });

  app.post('/api/backup/verify', requireAuth, requireRole('admin'), (req, res) => {
    try {
      const body = req.body as {envelope?: EncryptedBackupEnvelope; passphrase?: string} | FullBackupData;
      if ('envelope' in body && body.envelope) {
        const decrypted = decryptAndVerifyBackupEnvelope(body.envelope, String(body.passphrase || ''));
        res.json({...verifyBackupPayload(decrypted), encrypted: true});
        return;
      }
      if ('format' in (body as unknown as EncryptedBackupEnvelope)) {
        res.status(400).json({valid: false, encrypted: true, error: 'This is an encrypted backup. Enter passphrase to verify.'});
        return;
      }
      res.json({...verifyBackupPayload(body as FullBackupData), encrypted: false});
    } catch (err) {
      res.status(400).json({valid: false, error: (err as Error).message});
    }
  });

  app.post('/api/backup/export-encrypted', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    try {
      const {passphrase} = req.body as {passphrase?: string};
      const envelope = createEncryptedBackupEnvelope(db, String(passphrase || ''));
      await logAudit(req.authUser, 'EXPORT', 'backup_encrypted', 'aes-256-gcm', 'Exported encrypted school backup');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="pakflag-erp-encrypted-${new Date().toISOString().slice(0, 10)}.json"`,
      );
      res.json(envelope);
    } catch (err) {
      res.status(400).json({error: (err as Error).message});
    }
  });

  app.post('/api/backup/restore-encrypted', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    try {
      const {envelope, passphrase} = req.body as {envelope?: EncryptedBackupEnvelope; passphrase?: string};
      if (!envelope) {
        res.status(400).json({error: 'Encrypted backup payload is required.'});
        return;
      }
      const decrypted = decryptAndVerifyBackupEnvelope(envelope, String(passphrase || ''));
      restoreFullBackup(db, decrypted);
      await logAudit(
        req.authUser,
        'RESTORE',
        'backup_encrypted',
        decrypted.exportedAt || 'encrypted',
        `Decrypted & restored ${decrypted.students.length} students`,
      );
      res.json({ok: true, restoredStudents: decrypted.students.length});
    } catch (err) {
      res.status(400).json({error: (err as Error).message});
    }
  });

  app.post('/api/backup/restore-sqlite', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    try {
      const {fileBase64} = req.body as {fileBase64?: string};
      if (!fileBase64) {
        res.status(400).json({error: 'SQLite file data (base64) is required.'});
        return;
      }
      const clean = fileBase64.includes(',') ? fileBase64.split(',').pop() || '' : fileBase64;
      const buf = Buffer.from(clean, 'base64');
      const result = await restoreRawSqliteBuffer(buf);
      db = await getDb();
      await logAudit(req.authUser, 'RESTORE', 'sqlite', 'raw_file', `Restored SQLite database (${result.restoredStudents} students)`);
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({error: (err as Error).message});
    }
  });

  app.get('/api/backup/photos-zip', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    try {
      const buf = await exportPhotosZipBuffer(db);
      await logAudit(req.authUser, 'EXPORT', 'photos_zip', 'zip', 'Exported student/staff photos & school logo ZIP');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="pakflag-photos-logo-${new Date().toISOString().slice(0, 10)}.zip"`,
      );
      res.send(buf);
    } catch (err) {
      res.status(500).json({error: (err as Error).message});
    }
  });

  app.post('/api/backup/import-photos', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    try {
      const {fileBase64} = req.body as {fileBase64?: string};
      if (!fileBase64) {
        res.status(400).json({error: 'ZIP file payload is required.'});
        return;
      }
      const clean = fileBase64.includes(',') ? fileBase64.split(',').pop() || '' : fileBase64;
      const buf = Buffer.from(clean, 'base64');
      const result = await importPhotosZipBuffer(db, buf);
      await logAudit(
        req.authUser,
        'IMPORT',
        'photos_zip',
        'zip',
        `Imported ${result.studentsUpdated} student photos, ${result.staffUpdated} staff photos, logo=${result.logoUpdated}`,
      );
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({error: (err as Error).message});
    }
  });

  // Cloud Sync Status & Optional Remote Sync Endpoint
  app.get('/api/sync/status', requireAuth, (_req, res) => {
    const settings = getSettingsFromDb(db);
    const stCnt = queryOne<{cnt: number}>(db, 'SELECT COUNT(*) as cnt FROM students');
    const lastAudit = queryOne<{created_at: string}>(db, 'SELECT created_at FROM audit_logs ORDER BY id DESC LIMIT 1');
    res.json({
      serverTime: new Date().toISOString(),
      settingsUpdatedAt: settings.updatedAt,
      studentCount: Number(stCnt?.cnt ?? 0),
      lastAuditAt: lastAudit?.created_at || null,
      cloudSyncConfigured: Boolean(settings.cloudSyncUrl),
    });
  });

  app.post('/api/sync/remote', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
    const row = queryOne<{cloud_sync_url: string; cloud_sync_key: string}>(
      db,
      'SELECT cloud_sync_url, cloud_sync_key FROM school_settings WHERE id = 1',
    );
    const syncUrl = String(row?.cloud_sync_url || '').trim();
    const syncKey = String(row?.cloud_sync_key || '').trim();
    if (!syncUrl || !isAllowedExternalUrl(syncUrl)) {
      res.status(400).json({error: 'Configure a valid public Cloud Sync URL in School Settings first.'});
      return;
    }
    try {
      const payload = exportFullBackup(db);
      const resp = await fetch(syncUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(syncKey ? {Authorization: `Bearer ${syncKey}`} : {}),
        },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        res.status(502).json({error: `Remote cloud endpoint returned HTTP ${resp.status}.`});
        return;
      }
      await logAudit(req.authUser, 'SYNC', 'remote_cloud', syncUrl, 'Pushed verified database snapshot to remote sync endpoint');
      res.json({ok: true, syncedAt: new Date().toISOString(), studentCount: payload.students.length});
    } catch (err) {
      res.status(502).json({error: `Remote sync failed: ${(err as Error).message}`});
    }
  });

  // Vite dev middleware or production static files
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PAK FLAG SCHOOL ERP running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PAK FLAG SCHOOL ERP server:', err);
  process.exit(1);
});
