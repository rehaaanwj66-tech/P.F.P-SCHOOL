import React, {useEffect, useState} from 'react';
import JSZip from 'jszip';
import {
  CheckSquare,
  Cloud,
  Database,
  Download,
  Edit3,
  FileArchive,
  HardDriveDownload,
  History,
  Images,
  KeyRound,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {sendPasswordResetEmail} from 'firebase/auth';
import {apiRequest} from '../../lib/api';
import {
  applyDynamicAppIcon,
  clearCachedDynamicAppIcon,
  generateCustomAppIconPng,
} from '../../lib/dynamicAppIcon';
import {auth} from '../../lib/firebase';
import {
  fetchAppControlStatus,
  generateFirestorePhotosZipBlob,
  updateAppControlStatus,
} from '../../lib/firestoreErp';
import {
  getSavedThemePreferences,
  resolveDynamicPalette,
  saveAndApplyThemePreferences,
  subscribeThemePreferences,
  THEME_PALETTES,
  type ErpThemePreferences,
  type PalettePresetId,
  type SurfaceThemeMode,
} from '../../lib/themeEngine';
import type {
  AuditLog,
  FullBackupData,
  GradingRule,
  SchoolSettings,
  StaffMember,
  Student,
  SubjectConfig,
  UserAccountRow,
  UserRole,
} from '../../types/erp';
import {ConfirmModal, SchoolLogoImg, readFileAsDataUrl} from '../common/UIPrimitives';

interface Props {
  activeView: 'backup-restore' | 'school-settings';
  settings: SchoolSettings;
  students: Student[];
  staff: StaffMember[];
  auditLogs: AuditLog[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

const QA_CHECKLIST_ITEMS = [
  {id: 'T1', label: '1. Permanent Cloud Firestore storage: add student & confirm persistence across devices/restarts'},
  {id: 'T2', label: '2. Explicit error state shown when network/Firestore unreachable (never silent empty DB)'},
  {id: 'T3', label: '3. Offline IndexedDB mutation queue & Cloud Firestore local persistence'},
  {id: 'T4', label: '4. Temporary Demo Sandbox isolated in-memory without touching Cloud Firestore'},
  {id: 'T5', label: '5. Class Capacity limits (50/100/150/200/Custom) & Disable Class enforcement'},
  {id: 'T6', label: '6. Editable Subject Catalog preserving Translation of Holy Quran'},
  {id: 'T7', label: '7. Student CR80 ID Card Designer + Front/Back QR & Photo PDF'},
  {id: 'T8', label: '8. Staff Directory Father Name & Address + Staff CR80 ID Cards'},
  {id: 'T9', label: '9. Role-Based Access Control (Admin/Teacher/Accountant/Attendance Operator/Parent)'},
  {id: 'T10', label: '10. User Edit & Firebase Password Reset via Admin RBAC panel'},
  {id: 'T11', label: '11. Daily Attendance: Mark All Present / Mark All Absent & duplicate block'},
  {id: 'T12', label: '12. Attendance Monthly 1–31 Matrix & Annual Report (PDF & Excel)'},
  {id: 'T13', label: '13. Camera/USB QR Attendance Scanner with Late Threshold detection'},
  {id: 'T14', label: '14. Absentee Parent SMS & WhatsApp bilingual Urdu/English alerts'},
  {id: 'T15', label: '15. Monthly Fee Generation with Late Payment Charges & Multi-Class filter'},
  {id: 'T16', label: '16. 2-Copy A4 Portrait / 1,2,4-per-page / 3-Copy Landscape Fee Challans'},
  {id: 'T17', label: '17. Fee Collection idempotency lock & Batch Payment Receipts (1/2/4-per-page)'},
  {id: 'T18', label: '18. Exam Date Sheet Day column, row reordering & Print Notes'},
  {id: 'T19', label: '19. Roll Number Slips bulk A4 PDF & missing-marks warning guard'},
  {id: 'T20', label: '20. Result Card (DMC) Designer, Strengths/Improvements & Urdu rendering'},
  {id: 'T21', label: '21. Dashboard live Boys/Girls, Late arrivals, Recent Admissions & SVG Graphs'},
  {id: 'T22', label: '22. Verified JSON Backup Export, Checksum Verify & Pre-Restore snapshot'},
  {id: 'T23', label: '23. AES-256-GCM Encrypted Backup Export & Passphrase Restore'},
  {id: 'T24', label: '24. Remote App Lock & Trial Expiry Control via appControl/status'},
  {id: 'T25', label: '25. Student/Staff Photos & School Logo ZIP Export and Import'},
];

const readFileAsBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] || '' : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });

export const SystemAdminModule: React.FC<Props> = ({
  activeView,
  settings,
  students,
  staff,
  auditLogs,
  onRefresh,
  onToast,
}) => {
  // Backup & Restore state
  const [dailyBackups, setDailyBackups] = useState<
    Array<{fileName: string; sizeBytes: number; modifiedAt: string}>
  >([]);
  const [pendingRestore, setPendingRestore] = useState<FullBackupData | null>(null);
  const [qaChecked, setQaChecked] = useState<Record<string, boolean>>({});
  const [encPassphrase, setEncPassphrase] = useState('');
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    checksumMatch: boolean | null;
    encrypted?: boolean;
    exportedAt?: string;
    schoolName?: string;
    error?: string;
    counts?: Record<string, number> | null;
  } | null>(null);
  const [busyBackupAction, setBusyBackupAction] = useState(false);

  // Settings form state
  const [formSettings, setFormSettings] = useState<SchoolSettings>(() => ({...settings}));
  const [classesInput, setClassesInput] = useState(() => settings.classes.join(', '));
  const [sectionsInput, setSectionsInput] = useState(() => settings.sections.join(', '));
  const [subjectsList, setSubjectsList] = useState<string[]>(() => settings.subjects);
  const [newSubjectText, setNewSubjectText] = useState('');
  const [smsApiKeyInput, setSmsApiKeyInput] = useState('');
  const [cloudSyncKeyInput, setCloudSyncKeyInput] = useState('');
  const [pushingSync, setPushingSync] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // User Accounts (RBAC)
  const [users, setUsers] = useState<UserAccountRow[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('teacher');
  const [newPassword, setNewPassword] = useState('');
  const [newLinkedStudentId, setNewLinkedStudentId] = useState<number | ''>('');
  const [newLinkedStaffId, setNewLinkedStaffId] = useState<number | ''>('');

  // Edit / Password Reset User Modal
  const [editingUser, setEditingUser] = useState<UserAccountRow | null>(null);
  const [editUserForm, setEditUserForm] = useState<{
    fullName: string;
    role: UserRole;
    active: boolean;
    password: string;
  }>({fullName: '', role: 'teacher', active: true, password: ''});
  const [savingUserEdit, setSavingUserEdit] = useState(false);

  const [appControlForm, setAppControlForm] = useState<{
    isLocked: boolean;
    trialExpiresAt: string;
    reason: string;
  }>({isLocked: false, trialExpiresAt: '', reason: ''});
  const [savingAppControl, setSavingAppControl] = useState(false);
  const [themePrefs, setThemePrefs] = useState<ErpThemePreferences>(() => getSavedThemePreferences());

  useEffect(() => {
    return subscribeThemePreferences(setThemePrefs);
  }, []);

  useEffect(() => {
    setFormSettings({...settings});
    setClassesInput(settings.classes.join(', '));
    setSectionsInput(settings.sections.join(', '));
    setSubjectsList(settings.subjects);
  }, [settings]);

  useEffect(() => {
    if (activeView === 'backup-restore') {
      apiRequest<{backups: typeof dailyBackups}>('/api/backup/daily')
        .then((r) => setDailyBackups(r.backups))
        .catch(() => {});
    } else if (activeView === 'school-settings') {
      apiRequest<{users: UserAccountRow[]}>('/api/users')
        .then((r) => setUsers(r.users))
        .catch(() => {});
      fetchAppControlStatus()
        .then((status) => {
          setAppControlForm({
            isLocked: status.isLocked,
            trialExpiresAt: status.trialExpiresAt ? status.trialExpiresAt.slice(0, 10) : '',
            reason: status.reason || '',
          });
        })
        .catch(() => {});
    }
  }, [activeView]);

  const downloadAuthenticatedFile = async (url: string, fallbackName: string) => {
    try {
      let blob: Blob;
      if (url === '/api/backup/export' || url.startsWith('/api/backup/daily/')) {
        const data = await apiRequest<FullBackupData>('/api/backup/export');
        blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'});
      } else if (url === '/api/backup/photos-zip') {
        blob = await generateFirestorePhotosZipBlob({
          id: 1,
          username: auth.currentUser?.email || 'admin',
          fullName: settings.principalName,
          email: auth.currentUser?.email || '',
          role: 'admin',
        });
      } else {
        throw new Error('Unsupported download format.');
      }
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 12000);
      onToast('success', `Downloaded ${fallbackName}`);
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleUploadBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as FullBackupData;
      if (!parsed.settings || !Array.isArray(parsed.students)) {
        throw new Error('Invalid backup file format.');
      }
      setPendingRestore(parsed);
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      e.target.value = '';
    }
  };

  const confirmRestore = async () => {
    if (!pendingRestore) return;
    try {
      const res = await apiRequest<{restoredStudents: number}>('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify(pendingRestore),
      });
      onToast('success', `Backup restored! Loaded ${res.restoredStudents} students and all records.`);
      setPendingRestore(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleDownloadDocumentationZip = async () => {
    try {
      const zip = new JSZip();
      const backup = await apiRequest<FullBackupData>('/api/backup/export');
      zip.file('database_backup.json', JSON.stringify(backup, null, 2));
      zip.file(
        'README_SETUP_AND_BUILDS.md',
        `# PAK FLAG SCHOOL ERP — Setup, Android APK & Windows EXE Guide

## 1. School Identity
- School: ${settings.schoolName}
- Principal: ${settings.principalName}
- Campus Phone: ${settings.campusPhone}
- Session: ${settings.academicSession}

## 2. Cloud Database & Auth Setup (Firebase Auth + Cloud Firestore)
\`\`\`bash
npm install
npm run build
npm start
\`\`\`
- All school records persist permanently in Cloud Firestore (\`pak-flag-public-school\`) with offline browser cache.
- Automatic snapshots and full JSON / AES-256-GCM encrypted backups can be exported anytime.

## 3. Android APK Build (Capacitor)
\`\`\`bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npm run build
npx cap add android
npx cap sync android
npx cap open android
\`\`\`
Inside Android Studio: Build -> Build Bundle(s) / APK(s) -> Build APK(s).

## 4. Windows Desktop EXE Build (Electron)
\`\`\`bash
npm install -D electron electron-builder
npm run build
npx electron electron/main.cjs
\`\`\`
Package installer with \`electron-builder --win\`.

## 5. User Manual Summary
- Sign in using Firebase Email/Password credentials (Principal/Admin, Teacher, Accountant, or Parent).
- Admit students once in New Admission; they sync across Attendance, Fee Challans, Result Cards, Roll Number Slips, and ID Cards.
- Upload your custom school logo once in School Settings -> Branding; every PDF document updates automatically.
- Use Backup & Restore to export full JSON or AES-256-GCM encrypted backups anytime.
`,
      );
      const blob = await zip.generateAsync({type: 'blob'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `PAK_FLAG_ERP_Package_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('success', 'Downloaded ERP Backup & Setup Documentation ZIP.');
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleExportEncryptedBackup = async () => {
    if (encPassphrase.length < 4) {
      onToast('error', 'Enter an encryption passphrase of at least 4 characters.');
      return;
    }
    setBusyBackupAction(true);
    try {
      const envelope = await apiRequest<Record<string, unknown>>('/api/backup/export-encrypted', {
        method: 'POST',
        body: JSON.stringify({passphrase: encPassphrase}),
      });
      const blob = new Blob([JSON.stringify(envelope, null, 2)], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pakflag-erp-encrypted-${new Date().toISOString().slice(0, 10)}.enc.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('success', 'Exported AES-256-GCM encrypted school backup.');
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setBusyBackupAction(false);
    }
  };

  const handleRestoreEncryptedBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (encPassphrase.length < 4) {
        throw new Error('Enter the decryption passphrase first before selecting the encrypted file.');
      }
      setBusyBackupAction(true);
      const envelope = JSON.parse(await file.text());
      const res = await apiRequest<{restoredStudents: number}>('/api/backup/restore-encrypted', {
        method: 'POST',
        body: JSON.stringify({envelope, passphrase: encPassphrase}),
      });
      onToast('success', `Decrypted & restored ${res.restoredStudents} students and all records.`);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setBusyBackupAction(false);
      e.target.value = '';
    }
  };

  const handleVerifyBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyBackupAction(true);
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
      const payload =
        parsed && typeof parsed === 'object' && 'format' in parsed
          ? {envelope: parsed, passphrase: encPassphrase}
          : parsed;
      const res = await apiRequest<{
        valid: boolean;
        checksumMatch: boolean | null;
        encrypted?: boolean;
        exportedAt?: string;
        schoolName?: string;
        error?: string;
        counts?: Record<string, number> | null;
      }>('/api/backup/verify', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setVerifyResult(res);
      onToast(res.valid ? 'success' : 'error', res.valid ? 'Backup verified successfully.' : res.error || 'Verification failed.');
    } catch (err) {
      const msg = (err as Error).message;
      setVerifyResult({valid: false, checksumMatch: false, error: msg});
      onToast('error', msg);
    } finally {
      setBusyBackupAction(false);
      e.target.value = '';
    }
  };


  const handleImportPhotosZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyBackupAction(true);
    try {
      const fileBase64 = await readFileAsBase64(file);
      const res = await apiRequest<{studentsUpdated: number; staffUpdated: number; logoUpdated: boolean}>(
        '/api/backup/import-photos',
        {
          method: 'POST',
          body: JSON.stringify({fileBase64}),
        },
      );
      onToast(
        'success',
        `Imported ${res.studentsUpdated} student photos, ${res.staffUpdated} staff photos${res.logoUpdated ? ', and school logo' : ''}.`,
      );
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setBusyBackupAction(false);
      e.target.value = '';
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const parsedClasses = classesInput.split(',').map((x) => x.trim()).filter(Boolean);
      const cleanSubjects = subjectsList.map((x) => x.trim()).filter(Boolean);
      const nextSubjectConfigs: Record<string, SubjectConfig> = {};
      for (const sub of cleanSubjects) {
        const existing = formSettings.subjectConfigs?.[sub];
        nextSubjectConfigs[sub] = existing || {
          code: sub.slice(0, 4).toUpperCase().replace(/[^A-Z0-9]/g, 'S'),
          totalMarks: 100,
          passMarks: 33,
          enabled: true,
          assignedClasses: parsedClasses,
        };
      }
      const payload = {
        ...formSettings,
        classes: parsedClasses,
        sections: sectionsInput.split(',').map((x) => x.trim()).filter(Boolean),
        subjects: cleanSubjects,
        subjectConfigs: nextSubjectConfigs,
        ...(smsApiKeyInput.trim() ? {smsGatewayApiKey: smsApiKeyInput.trim()} : {}),
        ...(cloudSyncKeyInput.trim() ? {cloudSyncKey: cloudSyncKeyInput.trim()} : {}),
      };
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setSmsApiKeyInput('');
      setCloudSyncKeyInput('');
      if (!payload.logoDataUrl || payload.logoDataUrl === '/school-logo.png') {
        clearCachedDynamicAppIcon();
      } else {
        await applyDynamicAppIcon(payload.logoDataUrl, payload.schoolName, {forceSync: true});
      }
      onToast(
        'success',
        'Saved School Settings & synced App Icon! Re-install Home Screen shortcut if Android cached the old icon.',
      );
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingSettings(false);
    }
  };

  const addSubjectTag = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    if (subjectsList.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      onToast('info', `"${clean}" is already in the subjects list.`);
      return;
    }
    setSubjectsList((prev) => [...prev, clean]);
    setFormSettings((prev) => ({
      ...prev,
      subjectConfigs: {
        ...(prev.subjectConfigs || {}),
        [clean]: {
          code: clean.slice(0, 4).toUpperCase().replace(/[^A-Z0-9]/g, 'S'),
          totalMarks: 100,
          passMarks: 33,
          enabled: true,
          assignedClasses: classesInput.split(',').map((x) => x.trim()).filter(Boolean),
        },
      },
    }));
    setNewSubjectText('');
  };

  const updateSubjectConfig = (subject: string, patch: Partial<SubjectConfig>) => {
    setFormSettings((prev) => {
      const current = prev.subjectConfigs?.[subject] || {
        code: subject.slice(0, 4).toUpperCase().replace(/[^A-Z0-9]/g, 'S'),
        totalMarks: 100,
        passMarks: 33,
        enabled: true,
        assignedClasses: classesInput.split(',').map((x) => x.trim()).filter(Boolean),
      };
      return {
        ...prev,
        subjectConfigs: {
          ...(prev.subjectConfigs || {}),
          [subject]: {...current, ...patch},
        },
      };
    });
  };

  const updateClassFee = (
    cls: string,
    field: 'monthlyFee' | 'admissionFee' | 'examFee' | 'annualFee',
    value: number,
  ) => {
    setFormSettings((prev) => {
      const current = prev.feeStructure[cls] || {
        monthlyFee: 2500,
        admissionFee: 3000,
        examFee: 1000,
        annualFee: 2000,
      };
      return {
        ...prev,
        feeStructure: {
          ...prev.feeStructure,
          [cls]: {...current, [field]: Math.max(0, value)},
        },
      };
    });
  };

  const updateGradingRule = (idx: number, patch: Partial<GradingRule>) => {
    setFormSettings((prev) => {
      const copy = [...prev.gradingRules];
      copy[idx] = {...copy[idx], ...patch};
      return {...prev, gradingRules: copy};
    });
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          email: newUsername,
          username: newUsername,
          fullName: newFullName,
          role: newRole,
          password: newPassword,
          linkedStudentId: newRole === 'parent' && newLinkedStudentId ? Number(newLinkedStudentId) : null,
          linkedStaffId: newRole === 'teacher' && newLinkedStaffId ? Number(newLinkedStaffId) : null,
        }),
      });
      onToast('success', `Created Firebase Auth ${newRole} login for "${newUsername}". Verification email sent.`);
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      const r = await apiRequest<{users: UserAccountRow[]}>('/api/users');
      setUsers(r.users);
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUserEdit(true);
    try {
      await apiRequest(`/api/users/${editingUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName: editUserForm.fullName,
          role: editUserForm.role,
          active: editUserForm.active,
        }),
      });
      onToast('success', `Updated user account "${editingUser.username}".`);
      setEditingUser(null);
      const r = await apiRequest<{users: UserAccountRow[]}>('/api/users');
      setUsers(r.users);
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingUserEdit(false);
    }
  };

  if (activeView === 'backup-restore') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              Backup, Restore &amp; Cloud Data Safety
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Permanent Cloud Firestore storage with full SHA-256 verified JSON backups, AES-256-GCM encryption, and instant restore.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadDocumentationZip}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
            >
              <FileArchive className="w-4 h-4 text-amber-400" /> Download Backup + Guide ZIP
            </button>
          </div>
        </div>

        {/* Manual Export & Restore Actions */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm">
              <Download className="w-4 h-4 text-emerald-600" /> Full JSON Backup
            </div>
            <p className="text-xs text-slate-500">
              Export all students, fees, attendance, exams, staff, and settings with SHA-256 checksum.
            </p>
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedFile(
                  '/api/backup/export',
                  `pakflag-erp-backup-${new Date().toISOString().slice(0, 10)}.json`,
                )
              }
              className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              Download JSON Backup
            </button>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm">
              <HardDriveDownload className="w-4 h-4 text-[#0B1F3A] dark:text-amber-300" /> Cloud Firestore Sync
            </div>
            <p className="text-xs text-slate-500">
              All records are stored live in Cloud Firestore (pak-flag-public-school) and cached locally for offline use.
            </p>
            <button
              type="button"
              onClick={() => onRefresh()}
              className="w-full rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
            >
              Refresh Cloud Data Now
            </button>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm">
              <Upload className="w-4 h-4 text-amber-600" /> Restore From JSON Backup
            </div>
            <p className="text-xs text-slate-500">
              Upload a `.json` backup file (auto-creates a pre-restore safety snapshot first).
            </p>
            <label className="block text-center w-full rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer">
              Select Backup JSON File
              <input type="file" accept=".json" onChange={handleUploadBackupFile} className="hidden" />
            </label>
          </div>
        </div>

        {/* Encrypted Backup, Raw SQLite Restore, Verify Integrity & Photos ZIP */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm text-[#0B1F3A] dark:text-amber-300">
              <Lock className="w-4 h-4 text-amber-600" /> Encrypted AES-256-GCM Backup &amp; Restore
            </div>
            <p className="text-xs text-slate-500">
              Protect off-site backups with a strong passphrase (min 4 characters). Required to decrypt or verify encrypted files.
            </p>
            <input
              type="password"
              value={encPassphrase}
              onChange={(e) => setEncPassphrase(e.target.value)}
              placeholder="Enter encryption / decryption passphrase..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyBackupAction}
                onClick={handleExportEncryptedBackup}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-amber-400" /> Export Encrypted (.enc.json)
              </button>
              <label className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-600 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Restore Encrypted
                <input type="file" accept=".json" onChange={handleRestoreEncryptedBackup} className="hidden" />
              </label>
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm text-[#0B1F3A] dark:text-amber-300">
              <Images className="w-4 h-4 text-emerald-600" /> Student Photos &amp; School Logo ZIP
            </div>
            <p className="text-xs text-slate-500">
              Export or bulk-import student/staff portraits and your school crest separately via ZIP archive.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    '/api/backup/photos-zip',
                    `pakflag-photos-logo-${new Date().toISOString().slice(0, 10)}.zip`,
                  )
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export Photos ZIP
              </button>
              <label className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-600 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Import Photos ZIP
                <input type="file" accept=".zip" onChange={handleImportPhotosZip} className="hidden" />
              </label>
            </div>
          </div>
        </div>

        {/* Backup Verification Tool */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" /> Verify Backup Checksum &amp; Integrity (Read-Only)
              </h3>
              <p className="text-xs text-slate-500">
                Inspect a `.json` or `.enc.json` backup without modifying live data.
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-400" /> Verify Backup File
              <input type="file" accept=".json" onChange={handleVerifyBackupFile} className="hidden" />
            </label>
          </div>
          {verifyResult && (
            <div
              className={`rounded-lg border p-3 text-xs space-y-1 ${
                verifyResult.valid
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'
              }`}
            >
              <div className="font-bold">
                {verifyResult.valid ? 'VALID BACKUP' : 'VERIFICATION FAILED'}
                {verifyResult.encrypted ? ' (AES-256-GCM Encrypted)' : ''} · Checksum:{' '}
                {verifyResult.checksumMatch === true
                  ? 'SHA-256 Matched'
                  : verifyResult.checksumMatch === false
                    ? 'Mismatch'
                    : 'Legacy (No checksum)'}
              </div>
              {verifyResult.error && <div>{verifyResult.error}</div>}
              {verifyResult.counts && (
                <div className="font-mono text-[11px] flex flex-wrap gap-x-4 gap-y-1">
                  <span>School: {verifyResult.schoolName}</span>
                  <span>Exported: {verifyResult.exportedAt}</span>
                  {Object.entries(verifyResult.counts).map(([k, v]) => (
                    <span key={k}>
                      {k}: <strong>{v}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Automatic Daily Backups */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Database className="w-4 h-4 text-amber-600" /> Automatic Daily Server Backups
            </h3>
            <button
              type="button"
              onClick={async () => {
                const res = await apiRequest<{backups: typeof dailyBackups}>('/api/backup/daily', {
                  method: 'POST',
                });
                setDailyBackups(res.backups);
                onToast('success', 'Created fresh daily backup snapshot.');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Create Snapshot Now
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {dailyBackups.map((b) => (
              <div key={b.fileName} className="py-2.5 flex items-center justify-between">
                <div>
                  <span className="font-mono font-semibold">{b.fileName}</span>
                  <span className="ml-3 text-slate-500">
                    {(b.sizeBytes / 1024).toFixed(1)} KB · {new Date(b.modifiedAt).toLocaleString()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => downloadAuthenticatedFile(`/api/backup/daily/${b.fileName}`, b.fileName)}
                  className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
                >
                  Download
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Acceptance Testing Checklist (Tests 1-25) */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-emerald-600" />
            QA Acceptance Testing Checklist (25 Checks)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            {QA_CHECKLIST_ITEMS.map((item) => (
              <label
                key={item.id}
                className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-100 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <input
                  type="checkbox"
                  checked={Boolean(qaChecked[item.id])}
                  onChange={(e) => setQaChecked((p) => ({...p, [item.id]: e.target.checked}))}
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Audit Log */}
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <History className="w-4 h-4 text-slate-500" /> Audit History Log ({auditLogs.length})
          </h3>
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {auditLogs.map((a) => (
              <div key={a.id} className="py-2 flex justify-between gap-2">
                <div>
                  <span className="font-semibold">{a.actorName}</span> ({a.actorRole}) ·{' '}
                  <span className="font-mono text-amber-700 dark:text-amber-400">{a.action}</span>{' '}
                  {a.entityType} [{a.entityId}] — {a.details}
                </div>
                <span className="font-mono text-slate-400 shrink-0">
                  {new Date(a.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>

        <ConfirmModal
          open={Boolean(pendingRestore)}
          title="Confirm Database Restore"
          message={`Restoring this backup will replace current live school records with ${pendingRestore?.students.length || 0} student records exported on ${pendingRestore?.exportedAt}. Continue?`}
          confirmLabel="Restore Backup Now"
          danger={false}
          onConfirm={confirmRestore}
          onCancel={() => setPendingRestore(null)}
        />
      </div>
    );
  }

  // SCHOOL SETTINGS
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            School Settings &amp; Customization
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            All changes save permanently to Cloud Firestore and automatically update every ID card, slip, challan, and result card.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSaveSettings}
        className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-6"
      >
        {/* Logo & Core Identity */}
        <div className="flex flex-col sm:flex-row gap-6 items-start pb-6 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-col items-center gap-2.5 sm:w-56 shrink-0">
            <div className="flex items-center gap-3">
              <div className="text-center">
                <SchoolLogoImg settings={formSettings} className="w-20 h-20 border border-slate-200 dark:border-slate-700 p-1 shadow-xs" />
                <span className="block text-[10px] text-slate-500 mt-1">Document Logo</span>
              </div>
              <div className="text-center">
                <div className="w-16 h-16 rounded-2xl bg-white border-2 border-slate-200 dark:border-slate-700 shadow-md p-1.5 flex items-center justify-center overflow-hidden">
                  <img
                    src={formSettings.logoDataUrl || '/school-logo.png'}
                    alt="App Icon Preview"
                    className="w-full h-full object-contain"
                  />
                </div>
                <span className="block text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                  Live App Icon
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <label className="cursor-pointer rounded-lg erp-accent-bg px-3 py-1.5 text-xs font-semibold text-white">
                Change School Logo
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const dataUrl = await readFileAsDataUrl(f);
                      setFormSettings((p) => ({...p, logoDataUrl: dataUrl}));
                      void applyDynamicAppIcon(dataUrl, formSettings.schoolName, {forceSync: true});
                      onToast(
                        'info',
                        'Logo applied & synced as live App Icon — click Save All School Settings below to save to cloud.',
                      );
                    }
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const pngUrl = await generateCustomAppIconPng(formSettings.logoDataUrl, 512);
                    const a = document.createElement('a');
                    a.href = pngUrl;
                    a.download = 'pakflag-app-icon-512.png';
                    a.click();
                    onToast('success', 'Downloaded 512x512 App Icon PNG.');
                  } catch (err) {
                    onToast('error', (err as Error).message);
                  }
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" />
                512px PNG
              </button>
              {formSettings.logoDataUrl && formSettings.logoDataUrl !== '/school-logo.png' && (
                <button
                  type="button"
                  onClick={() => {
                    setFormSettings((p) => ({...p, logoDataUrl: '/school-logo.png'}));
                    clearCachedDynamicAppIcon();
                    onToast('info', 'Logo reset to default — click Save All School Settings to confirm.');
                  }}
                  className="rounded-lg border border-red-200 dark:border-red-900 px-2.5 py-1.5 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
            <p className="text-[10px] text-center text-slate-500 leading-snug">
              Synced to server manifest. If Android already has the old Home Screen icon, uninstall the old shortcut and tap Install App again.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 flex-1 w-full">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">School Name</label>
              <input
                type="text"
                value={formSettings.schoolName}
                onChange={(e) => setFormSettings((p) => ({...p, schoolName: e.target.value}))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Principal Name</label>
              <input
                type="text"
                value={formSettings.principalName}
                onChange={(e) => setFormSettings((p) => ({...p, principalName: e.target.value}))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Campus Phone</label>
              <input
                type="text"
                value={formSettings.campusPhone}
                onChange={(e) => setFormSettings((p) => ({...p, campusPhone: e.target.value}))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Academic Session</label>
              <input
                type="text"
                value={formSettings.academicSession}
                onChange={(e) => setFormSettings((p) => ({...p, academicSession: e.target.value}))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Language &amp; Theme</label>
              <div className="flex gap-2">
                <select
                  value={formSettings.language}
                  onChange={(e) =>
                    setFormSettings((p) => ({...p, language: e.target.value as 'en' | 'ur'}))
                  }
                  className="w-1/2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-xs"
                >
                  <option value="en">English</option>
                  <option value="ur">Urdu (اردو)</option>
                </select>
                <select
                  value={formSettings.theme}
                  onChange={(e) =>
                    setFormSettings((p) => ({...p, theme: e.target.value as 'light' | 'dark'}))
                  }
                  className="w-1/2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-xs"
                >
                  <option value="light">Light Navy</option>
                  <option value="dark">Dark Slate</option>
                </select>
              </div>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold mb-1">Campus Address</label>
              <input
                type="text"
                value={formSettings.address}
                onChange={(e) => setFormSettings((p) => ({...p, address: e.target.value}))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Auto / Dynamic Color Theme System */}
        <div className="rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-amber-600" />
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Auto &amp; Dynamic ERP Color Theme
                </h4>
                <p className="text-[11px] text-slate-500">
                  Active: {themePrefs.paletteId === 'auto-dynamic' ? `Auto Dynamic (${resolveDynamicPalette(themePrefs.paletteId).name})` : resolveDynamicPalette(themePrefs.paletteId).name}
                </p>
              </div>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs font-semibold">
              {(['auto', 'light', 'dark'] as SurfaceThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    saveAndApplyThemePreferences({...themePrefs, surfaceMode: mode});
                    if (mode === 'light' || mode === 'dark') {
                      setFormSettings((p) => ({...p, theme: mode}));
                    }
                  }}
                  className={`px-3 py-1 rounded-md capitalize cursor-pointer ${
                    themePrefs.surfaceMode === mode
                      ? 'erp-chrome-bg text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                saveAndApplyThemePreferences({...themePrefs, paletteId: 'auto-dynamic'})
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                themePrefs.paletteId === 'auto-dynamic'
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              Auto Dynamic Adapt
            </button>
            {THEME_PALETTES.map((pal) => (
              <button
                key={pal.id}
                type="button"
                onClick={() =>
                  saveAndApplyThemePreferences({
                    ...themePrefs,
                    paletteId: pal.id as PalettePresetId,
                  })
                }
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  themePrefs.paletteId === pal.id
                    ? 'border-slate-900 dark:border-amber-400 bg-white dark:bg-slate-800 shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70'
                }`}
              >
                <span className="inline-flex">
                  <span
                    className="w-3 h-3 rounded-l"
                    style={{backgroundColor: pal.badgeSwatch[0]}}
                  />
                  <span
                    className="w-2 h-3 rounded-r"
                    style={{backgroundColor: pal.badgeSwatch[1]}}
                  />
                </span>
                <span>{pal.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Classes, Sections, Timings & Interactive Subjects Manager */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Classes (comma-separated)</label>
              <textarea
                rows={2}
                value={classesInput}
                onChange={(e) => setClassesInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Sections (comma-separated)</label>
              <input
                type="text"
                value={sectionsInput}
                onChange={(e) => setSectionsInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-semibold">School Start</label>
                <input
                  type="time"
                  value={formSettings.schoolStartTime}
                  onChange={(e) => setFormSettings((p) => ({...p, schoolStartTime: e.target.value}))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold">Late After</label>
                <input
                  type="time"
                  value={formSettings.lateAfterTime}
                  onChange={(e) => setFormSettings((p) => ({...p, lateAfterTime: e.target.value}))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold">Pass %</label>
                <input
                  type="number"
                  value={formSettings.passingPercentage}
                  onChange={(e) =>
                    setFormSettings((p) => ({...p, passingPercentage: Number(e.target.value)}))
                  }
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          {/* Interactive Subjects Tag Manager */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold">
                School Subjects ({subjectsList.length})
              </label>
              {!subjectsList.some((s) => s.toLowerCase().includes('quran')) && (
                <button
                  type="button"
                  onClick={() => addSubjectTag('Translation of Holy Quran')}
                  className="rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  + Add Translation of Holy Quran
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newSubjectText}
                onChange={(e) => setNewSubjectText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addSubjectTag(newSubjectText);
                  }
                }}
                placeholder="Type subject name (e.g., Translation of Holy Quran)..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => addSubjectTag(newSubjectText)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 min-h-[78px]">
              {subjectsList.map((sub) => (
                <span
                  key={sub}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium"
                >
                  {sub}
                  <button
                    type="button"
                    aria-label={`Remove ${sub}`}
                    onClick={() => setSubjectsList((prev) => prev.filter((x) => x !== sub))}
                    className="text-red-500 hover:text-red-700 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Structured Subject Catalog */}
        <div className="space-y-3 pb-6 border-b border-slate-100 dark:border-slate-800">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            Structured Subject Catalog (Codes, Default Marks, Pass Marks &amp; Enable/Disable)
          </h4>
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-left font-semibold border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 px-3">Subject</th>
                  <th className="py-2 px-3">Code</th>
                  <th className="py-2 px-3">Total Marks</th>
                  <th className="py-2 px-3">Pass Marks</th>
                  <th className="py-2 px-3">Assigned Classes (comma-separated)</th>
                  <th className="py-2 px-3 text-center">Enabled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {subjectsList.map((sub) => {
                  const cfg = formSettings.subjectConfigs?.[sub] || {
                    code: sub.slice(0, 4).toUpperCase().replace(/[^A-Z0-9]/g, 'S'),
                    totalMarks: 100,
                    passMarks: 33,
                    enabled: true,
                    assignedClasses: classesInput.split(',').map((x) => x.trim()).filter(Boolean),
                  };
                  return (
                    <tr key={sub}>
                      <td className="py-1.5 px-3 font-semibold">{sub}</td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={cfg.code}
                          onChange={(e) => updateSubjectConfig(sub, {code: e.target.value})}
                          className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          min={1}
                          value={cfg.totalMarks}
                          onChange={(e) => updateSubjectConfig(sub, {totalMarks: Math.max(1, Number(e.target.value))})}
                          className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          min={0}
                          value={cfg.passMarks}
                          onChange={(e) => updateSubjectConfig(sub, {passMarks: Math.max(0, Number(e.target.value))})}
                          className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={cfg.assignedClasses.join(', ')}
                          onChange={(e) =>
                            updateSubjectConfig(sub, {
                              assignedClasses: e.target.value.split(',').map((x) => x.trim()).filter(Boolean),
                            })
                          }
                          className="w-full min-w-[200px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="py-1.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={cfg.enabled}
                          onChange={(e) => updateSubjectConfig(sub, {enabled: e.target.checked})}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Class Capacity & Enable/Disable + Fee Structure Editor */}
        <div className="space-y-3 pb-6 border-b border-slate-100 dark:border-slate-800">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            Class Capacity, Active Status &amp; Fee Structure (PKR)
          </h4>
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-left font-semibold border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 px-3">Class</th>
                  <th className="py-2 px-3">Active?</th>
                  <th className="py-2 px-3">Capacity (50–200+)</th>
                  <th className="py-2 px-3">Monthly Fee</th>
                  <th className="py-2 px-3">Admission Fee</th>
                  <th className="py-2 px-3">Exam Fee</th>
                  <th className="py-2 px-3">Annual Fee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                {classesInput
                  .split(',')
                  .map((c) => c.trim())
                  .filter(Boolean)
                  .map((cls) => {
                    const row = formSettings.feeStructure[cls] || {
                      monthlyFee: 2500,
                      admissionFee: 3000,
                      examFee: 1000,
                      annualFee: 2000,
                    };
                    const cap = formSettings.classCapacities?.[cls] ?? 100;
                    const isDisabled = Boolean(formSettings.disabledClasses?.includes(cls));
                    const isPresetCap = [50, 100, 150, 200].includes(cap);
                    return (
                      <tr key={cls} className={isDisabled ? 'opacity-60 bg-slate-50/70 dark:bg-slate-900/40' : ''}>
                        <td className="py-1.5 px-3 font-sans font-semibold">{cls}</td>
                        <td className="py-1.5 px-3">
                          <input
                            type="checkbox"
                            checked={!isDisabled}
                            onChange={(e) =>
                              setFormSettings((prev) => {
                                const current = prev.disabledClasses || [];
                                return {
                                  ...prev,
                                  disabledClasses: e.target.checked
                                    ? current.filter((x) => x !== cls)
                                    : Array.from(new Set([...current, cls])),
                                };
                              })
                            }
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="flex items-center gap-1">
                            <select
                              value={isPresetCap ? String(cap) : 'custom'}
                              onChange={(e) => {
                                if (e.target.value !== 'custom') {
                                  const nextCap = Number(e.target.value);
                                  setFormSettings((prev) => ({
                                    ...prev,
                                    classCapacities: {...(prev.classCapacities || {}), [cls]: nextCap},
                                  }));
                                }
                              }}
                              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 text-xs"
                            >
                              <option value="50">50</option>
                              <option value="100">100</option>
                              <option value="150">150</option>
                              <option value="200">200</option>
                              <option value="custom">Custom</option>
                            </select>
                            <input
                              type="number"
                              min={1}
                              value={cap}
                              onChange={(e) =>
                                setFormSettings((prev) => ({
                                  ...prev,
                                  classCapacities: {
                                    ...(prev.classCapacities || {}),
                                    [cls]: Math.max(1, Number(e.target.value)),
                                  },
                                }))
                              }
                              className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 text-xs"
                            />
                          </div>
                        </td>
                        {(['monthlyFee', 'admissionFee', 'examFee', 'annualFee'] as const).map((field) => (
                          <td key={field} className="py-1.5 px-2">
                            <input
                              type="number"
                              min={0}
                              value={row[field]}
                              onChange={(e) => updateClassFee(cls, field, Number(e.target.value))}
                              className="w-24 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Editable Grading Rules */}
        <div className="space-y-3 pb-6 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              Editable Examination Grading Rules
            </h4>
            <button
              type="button"
              onClick={() =>
                setFormSettings((prev) => ({
                  ...prev,
                  gradingRules: [
                    ...prev.gradingRules,
                    {grade: 'New', minPercentage: 0, remarks: 'Custom Remark', pass: true},
                  ],
                }))
              }
              className="inline-flex items-center gap-1 rounded-md bg-[#0B1F3A] px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Rule
            </button>
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-left font-semibold border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 px-3">Grade</th>
                  <th className="py-2 px-3">Min %</th>
                  <th className="py-2 px-3">Remarks</th>
                  <th className="py-2 px-3">Pass?</th>
                  <th className="py-2 px-3 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {formSettings.gradingRules.map((rule, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 px-2">
                      <input
                        type="text"
                        value={rule.grade}
                        onChange={(e) => updateGradingRule(idx, {grade: e.target.value})}
                        className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-mono font-bold"
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={rule.minPercentage}
                        onChange={(e) => updateGradingRule(idx, {minPercentage: Number(e.target.value)})}
                        className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-mono"
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        type="text"
                        value={rule.remarks}
                        onChange={(e) => updateGradingRule(idx, {remarks: e.target.value})}
                        className="w-full min-w-[160px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                      />
                    </td>
                    <td className="py-1.5 px-3">
                      <input
                        type="checkbox"
                        checked={rule.pass}
                        onChange={(e) => updateGradingRule(idx, {pass: e.target.checked})}
                      />
                    </td>
                    <td className="py-1.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setFormSettings((prev) => ({
                            ...prev,
                            gradingRules: prev.gradingRules.filter((_, i) => i !== idx),
                          }))
                        }
                        className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* All Document Templates & SMS Gateway */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Result Card / DMC Header</label>
            <input
              type="text"
              value={formSettings.templates.resultCardHeader}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  templates: {...p.templates, resultCardHeader: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Result Card / DMC Footer</label>
            <input
              type="text"
              value={formSettings.templates.resultCardFooter}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  templates: {...p.templates, resultCardFooter: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Fee Receipt Footer</label>
            <input
              type="text"
              value={formSettings.templates.feeReceiptFooter}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  templates: {...p.templates, feeReceiptFooter: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Certificate Footer</label>
            <input
              type="text"
              value={formSettings.templates.certificateFooter}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  templates: {...p.templates, certificateFooter: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Roll Number Slip Instructions</label>
            <textarea
              rows={2}
              value={formSettings.templates.rollSlipInstructions}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  templates: {...p.templates, rollSlipInstructions: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">ID Card Back Instructions</label>
            <textarea
              rows={2}
              value={formSettings.templates.idCardBackInstructions}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  templates: {...p.templates, idCardBackInstructions: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={formSettings.templates.showWatermark}
                onChange={(e) =>
                  setFormSettings((p) => ({
                    ...p,
                    templates: {...p.templates, showWatermark: e.target.checked},
                  }))
                }
              />
              Show Official School Crest Watermark on ID Cards &amp; Result Cards (DMCs)
            </label>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Absentee SMS Template (English)</label>
            <textarea
              rows={2}
              value={formSettings.smsTemplates.absentEn}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  smsTemplates: {...p.smsTemplates, absentEn: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Absentee SMS Template (Urdu)</label>
            <textarea
              rows={2}
              value={formSettings.smsTemplates.absentUr}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  smsTemplates: {...p.smsTemplates, absentUr: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-urdu"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Fee Reminder Template (English)</label>
            <textarea
              rows={2}
              value={formSettings.smsTemplates.feeReminderEn}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  smsTemplates: {...p.smsTemplates, feeReminderEn: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Fee Reminder Template (Urdu)</label>
            <textarea
              rows={2}
              value={formSettings.smsTemplates.feeReminderUr}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  smsTemplates: {...p.smsTemplates, feeReminderUr: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-urdu"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">Result Published SMS Template</label>
            <input
              type="text"
              value={formSettings.smsTemplates.resultPublishedEn}
              onChange={(e) =>
                setFormSettings((p) => ({
                  ...p,
                  smsTemplates: {...p.smsTemplates, resultPublishedEn: e.target.value},
                }))
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">SMS Gateway Webhook URL (Optional)</label>
            <input
              type="url"
              placeholder="https://api.yoursmsgateway.com/send"
              value={formSettings.smsGatewayUrl}
              onChange={(e) => setFormSettings((p) => ({...p, smsGatewayUrl: e.target.value}))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">
              SMS Gateway Bearer Token {formSettings.smsGatewayApiKeySet ? '(Configured)' : '(Optional)'}
            </label>
            <input
              type="password"
              placeholder="Leave blank to keep existing"
              value={smsApiKeyInput}
              onChange={(e) => setSmsApiKeyInput(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Default Late Payment Fine per Day (PKR)</label>
            <input
              type="number"
              min={0}
              value={formSettings.lateFeePerDay ?? 0}
              onChange={(e) => setFormSettings((p) => ({...p, lateFeePerDay: Math.max(0, Number(e.target.value))}))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={formSettings.autoGenerateMonthlyFees !== false}
                onChange={(e) => setFormSettings((p) => ({...p, autoGenerateMonthlyFees: e.target.checked}))}
              />
              Enable Automatic Monthly Fee Challan Preparation
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Cloud Sync Webhook URL (Optional)</label>
            <input
              type="url"
              placeholder="https://your-cloud-sync-endpoint.com/sync"
              value={formSettings.cloudSyncUrl || ''}
              onChange={(e) => setFormSettings((p) => ({...p, cloudSyncUrl: e.target.value}))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">
              Cloud Sync Bearer Key {formSettings.cloudSyncKeySet ? '(Configured)' : '(Optional)'}
            </label>
            <div className="flex gap-2">
              <input
                type="password"
                placeholder={formSettings.cloudSyncKeySet ? 'Configured (leave blank to keep)' : 'Optional Bearer token'}
                value={cloudSyncKeyInput}
                onChange={(e) => setCloudSyncKeyInput(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
              {formSettings.cloudSyncUrl && (
                <button
                  type="button"
                  disabled={pushingSync}
                  onClick={async () => {
                    setPushingSync(true);
                    try {
                      await apiRequest('/api/sync/remote', {method: 'POST'});
                      onToast('success', 'Pushed full school snapshot to Cloud Sync endpoint.');
                    } catch (err) {
                      onToast('error', (err as Error).message);
                    } finally {
                      setPushingSync(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F3A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer disabled:opacity-50"
                >
                  <Cloud className="w-3.5 h-3.5 text-amber-400" /> {pushingSync ? 'Syncing...' : 'Push Sync'}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60 cursor-pointer"
          >
            <Save className="w-4 h-4" /> {savingSettings ? 'Saving Settings...' : 'Save All Settings'}
          </button>
        </div>
      </form>

      {/* Role-Based User Accounts */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <h3 className="text-base font-bold flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#0B1F3A] dark:text-amber-400" /> Role-Based User Accounts (Firebase Auth + RBAC)
        </h3>
        <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end">
          <div>
            <label className="block text-[11px] font-semibold mb-1">Email (Login)</label>
            <input
              type="email"
              required
              placeholder="teacher@school.pk"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Full Name</label>
            <input
              type="text"
              required
              value={newFullName}
              onChange={(e) => setNewFullName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Role</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            >
              <option value="teacher">Teacher</option>
              <option value="accountant">Accountant</option>
              <option value="attendance_operator">Attendance Operator</option>
              <option value="parent">Parent</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          {newRole === 'parent' ? (
            <div>
              <label className="block text-[11px] font-semibold mb-1">Link Student</label>
              <select
                value={newLinkedStudentId}
                onChange={(e) => setNewLinkedStudentId(e.target.value ? Number(e.target.value) : '')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                <option value="">Select Student</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          ) : newRole === 'teacher' ? (
            <div>
              <label className="block text-[11px] font-semibold mb-1">Link Staff</label>
              <select
                value={newLinkedStaffId}
                onChange={(e) => setNewLinkedStaffId(e.target.value ? Number(e.target.value) : '')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                <option value="">Optional</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          ) : (
            <div />
          )}
          <div>
            <label className="block text-[11px] font-semibold mb-1">Password (min 6)</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[#0B1F3A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 inline mr-1" /> Add User
          </button>
        </form>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {users.map((u) => (
            <div key={u.id} className="py-2 flex items-center justify-between gap-2">
              <div>
                <strong>{u.fullName}</strong> (<span className="font-mono">{u.email || u.username}</span>) · Role:{' '}
                <strong className="uppercase">{u.role}</strong> ·{' '}
                <span className={u.active ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-red-600 font-semibold'}>
                  {u.active ? 'Active' : 'Inactive'}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Edit / Reset Password"
                  onClick={() => {
                    setEditingUser(u);
                    setEditUserForm({
                      fullName: u.fullName,
                      role: u.role,
                      active: Boolean(u.active),
                      password: '',
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" /> <KeyRound className="w-3 h-3" /> Edit / Reset
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiRequest(`/api/users/${u.id}`, {method: 'DELETE'});
                      setUsers((prev) => prev.filter((x) => x.id !== u.id));
                      onToast('info', `Removed user ${u.username}.`);
                    } catch (err) {
                      onToast('error', (err as Error).message);
                    }
                  }}
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Remote Lock & Trial Control (Firestore appControl/status) */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-600" /> Remote App Lock &amp; Trial Control (appControl/status)
          </h3>
        </div>
        <p className="text-xs text-slate-500">
          Reads and updates Firestore document <span className="font-mono">appControl/status</span>. If locked or past trial expiry, users see the &ldquo;Trial Ended / App Locked — Contact Admin&rdquo; screen.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-semibold mb-1">Trial Expiry Date (Optional)</label>
            <input
              type="date"
              value={appControlForm.trialExpiresAt}
              onChange={(e) => setAppControlForm((p) => ({...p, trialExpiresAt: e.target.value}))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold mb-1">Lock Notice Message (Optional)</label>
            <input
              type="text"
              placeholder="Contact Principal Rehan Khan (+92 308 2036600)"
              value={appControlForm.reason}
              onChange={(e) => setAppControlForm((p) => ({...p, reason: e.target.value}))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={appControlForm.isLocked}
                onChange={(e) => setAppControlForm((p) => ({...p, isLocked: e.target.checked}))}
              />
              App Locked
            </label>
            <button
              type="button"
              disabled={savingAppControl}
              onClick={async () => {
                setSavingAppControl(true);
                try {
                  await updateAppControlStatus({
                    isLocked: appControlForm.isLocked,
                    trialExpiresAt: appControlForm.trialExpiresAt || null,
                    reason: appControlForm.reason,
                  });
                  onToast('success', 'Updated appControl/status in Cloud Firestore.');
                } catch (err) {
                  onToast('error', (err as Error).message);
                } finally {
                  setSavingAppControl(false);
                }
              }}
              className="rounded-lg bg-[#0B1F3A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#13315C] disabled:opacity-50 cursor-pointer"
            >
              {savingAppControl ? 'Saving...' : 'Save Lock Status'}
            </button>
          </div>
        </div>
      </div>

      {/* Edit User & Password Reset Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveUserEdit}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Edit User &amp; Reset Password — {editingUser.email || editingUser.username}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editUserForm.fullName}
                  onChange={(e) => setEditUserForm({...editUserForm, fullName: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Role</label>
                <select
                  value={editUserForm.role}
                  onChange={(e) => setEditUserForm({...editUserForm, role: e.target.value as UserRole})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="teacher">Teacher</option>
                  <option value="accountant">Accountant</option>
                  <option value="attendance_operator">Attendance Operator</option>
                  <option value="parent">Parent</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              {editingUser.email && (
                <div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await sendPasswordResetEmail(auth, editingUser.email);
                        onToast('success', `Sent Firebase password reset link to ${editingUser.email}.`);
                      } catch (err) {
                        onToast('error', (err as Error).message);
                      }
                    }}
                    className="w-full rounded-lg border border-amber-600 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                  >
                    Send Password Reset Email to {editingUser.email}
                  </button>
                </div>
              )}
              <label className="inline-flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={editUserForm.active}
                  onChange={(e) => setEditUserForm({...editUserForm, active: e.target.checked})}
                />
                Account Active
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingUserEdit}
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60 cursor-pointer"
              >
                {savingUserEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Installation & Packaging Guide */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3 text-xs leading-relaxed">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Installation Guide — PWA, Android APK &amp; Windows EXE
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50 space-y-1.5">
            <div className="font-bold text-sm">1. Installable PWA (Web/Mobile)</div>
            <p className="text-slate-600 dark:text-slate-300">
              Click the <strong>Install App</strong> button in the header (or Safari Share &rarr; Add to Home Screen on iOS). Works offline via Service Worker &amp; IndexedDB.
            </p>
          </div>
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50 space-y-1.5">
            <div className="font-bold text-sm">2. Android APK (Capacitor)</div>
            <p className="text-slate-600 dark:text-slate-300 font-mono text-[11px]">
              npm install @capacitor/core @capacitor/cli @capacitor/android<br />
              npm run build &amp;&amp; npx cap add android &amp;&amp; npx cap sync android &amp;&amp; npx cap open android
            </p>
          </div>
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50 space-y-1.5">
            <div className="font-bold text-sm">3. Windows EXE (Electron)</div>
            <p className="text-slate-600 dark:text-slate-300 font-mono text-[11px]">
              npm install -D electron electron-builder<br />
              npm run build &amp;&amp; npx electron electron/main.cjs
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
