import React, {useEffect, useMemo, useState} from 'react';
import {
  Award,
  Camera,
  CreditCard,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  IdCard,
  Lock,
  Printer,
  ScanLine,
  Search,
  Share2,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import {apiRequest} from '../../lib/api';
import {exportToExcel, parseExcelFile} from '../../lib/excel';
import {formatPKR} from '../../lib/i18n';
import {
  estimateDataUrlKb,
  processStudentPassportPhoto,
  readRawFileAsDataUrl,
} from '../../lib/imageTools';
import {
  downloadBFormDocument,
  downloadIdCardsPdf,
  downloadRollNumberSlipsPdf,
  downloadStudentProfilePdf,
} from '../../lib/pdfEngine';
import type {
  AttendanceRecord,
  Exam,
  ExamMark,
  FeeChallan,
  FeePayment,
  NavModuleId,
  SchoolSettings,
  Student,
} from '../../types/erp';
import {
  ConfirmModal,
  PrintPreviewModal,
  SchoolLogoImg,
  StudentAvatar,
} from '../common/UIPrimitives';
import {BFormScannerModal} from '../modals/BFormScannerModal';
import {StudentPhotoStudioModal} from '../modals/StudentPhotoStudioModal';

interface Props {
  mode: 'list' | 'admission';
  settings: SchoolSettings;
  students: Student[];
  attendance: AttendanceRecord[];
  feeChallans: FeeChallan[];
  feePayments: FeePayment[];
  exams: Exam[];
  examMarks: ExamMark[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
  onNavigate: (module: NavModuleId) => void;
}

const emptyStudentForm = (settings: SchoolSettings): Partial<Student> => {
  const defaultClass = settings.classes[3] || settings.classes[0] || 'Class 1';
  const feeDef = settings.feeStructure[defaultClass] || {monthlyFee: 2500, admissionFee: 3500};
  return {
    name: '',
    fatherName: '',
    motherName: '',
    dob: '2014-01-01',
    gender: 'Male',
    photoDataUrl: '',
    bFormNumber: '',
    bFormDataUrl: '',
    className: defaultClass,
    section: settings.sections[0] || 'A',
    rollNumber: '',
    admissionNo: '',
    admissionDate: new Date().toISOString().slice(0, 10),
    fatherMobile: '',
    motherMobile: '',
    whatsappNumber: '',
    address: '',
    previousSchool: '',
    monthlyFee: feeDef.monthlyFee,
    admissionFee: feeDef.admissionFee,
    discount: 0,
    scholarship: 0,
    emergencyContact: '',
    status: 'Active',
  };
};

export const StudentsModule: React.FC<Props> = ({
  mode,
  settings,
  students,
  attendance,
  feeChallans,
  feePayments,
  exams,
  examMarks,
  onRefresh,
  onToast,
  onNavigate,
}) => {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('Active');
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [form, setForm] = useState<Partial<Student>>(() => emptyStudentForm(settings));
  const [genChallanOnSave, setGenChallanOnSave] = useState(true);
  const [saving, setSaving] = useState(false);

  const [viewingStudent, setViewingStudent] = useState<Student | null>(null);
  const [profileTab, setProfileTab] = useState<'info' | 'attendance' | 'fees' | 'results' | 'documents'>('info');
  const [printPreviewStudent, setPrintPreviewStudent] = useState<Student | null>(null);
  const [printPreviewBFormStudent, setPrintPreviewBFormStudent] = useState<Student | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [promoteTarget, setPromoteTarget] = useState<Student | null>(null);
  const [promoteClass, setPromoteClass] = useState('');
  const [promoteSection, setPromoteSection] = useState('A');

  // Photo Studio & B-Form Scanner Modals
  const [photoStudioOpen, setPhotoStudioOpen] = useState(false);
  const [photoStudioSeedUrl, setPhotoStudioSeedUrl] = useState('');
  const [photoStudioDefaultBlue, setPhotoStudioDefaultBlue] = useState(true);
  const [photoStudioTarget, setPhotoStudioTarget] = useState<'form' | 'profile'>('form');
  const [applyingQuickBlueBg, setApplyingQuickBlueBg] = useState(false);

  const [bFormScannerOpen, setBFormScannerOpen] = useState(false);
  const [bFormSeedUrl, setBFormSeedUrl] = useState('');
  const [bFormScannerTarget, setBFormScannerTarget] = useState<'form' | 'profile'>('form');
  const [profileBFormNo, setProfileBFormNo] = useState('');
  const [savingProfileDoc, setSavingProfileDoc] = useState(false);

  // Bulk Class Promotion Modal
  const [showBulkPromote, setShowBulkPromote] = useState(false);
  const [bulkSourceClass, setBulkSourceClass] = useState(settings.classes[0] || 'Class 1');
  const [bulkTargetClass, setBulkTargetClass] = useState(settings.classes[1] || settings.classes[0] || 'Class 2');
  const [bulkTargetSection, setBulkTargetSection] = useState(settings.sections[0] || 'A');
  const [bulkUpdateFee, setBulkUpdateFee] = useState(true);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<number[]>([]);
  const [bulkPromoting, setBulkPromoting] = useState(false);

  const isAdmissionForm = mode === 'admission' || editingStudent !== null;

  useEffect(() => {
    const onNewAdmission = () => {
      setEditingStudent(null);
      setForm(emptyStudentForm(settings));
      setViewingStudent(null);
    };
    const onSetSearch = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (typeof detail === 'string') {
        setEditingStudent(null);
        setViewingStudent(null);
        setStatusFilter('All');
        setClassFilter('All');
        setSearch(detail);
      }
    };
    window.addEventListener('pakflag:new-admission', onNewAdmission);
    window.addEventListener('pakflag:set-student-search', onSetSearch);
    return () => {
      window.removeEventListener('pakflag:new-admission', onNewAdmission);
      window.removeEventListener('pakflag:set-student-search', onSetSearch);
    };
  }, [settings]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (classFilter !== 'All' && s.className !== classFilter) return false;
      if (statusFilter !== 'All' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.fatherName.toLowerCase().includes(q) ||
        s.rollNumber.toLowerCase().includes(q) ||
        s.admissionNo.toLowerCase().includes(q) ||
        s.studentUid.toLowerCase().includes(q) ||
        s.fatherMobile.toLowerCase().includes(q)
      );
    });
  }, [students, search, classFilter, statusFilter]);

  const handleClassChangeInForm = (cls: string) => {
    const struct = settings.feeStructure[cls];
    setForm((prev) => ({
      ...prev,
      className: cls,
      monthlyFee: struct ? struct.monthlyFee : prev.monthlyFee,
      admissionFee: struct ? struct.admissionFee : prev.admissionFee,
    }));
  };

  const handlePhotoFileSelect = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'form' | 'profile' = 'form',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readRawFileAsDataUrl(file);
      if (!dataUrl.startsWith('data:image/')) {
        onToast('error', 'Please select a valid image file for student photograph.');
        return;
      }
      setPhotoStudioTarget(target);
      setPhotoStudioSeedUrl(dataUrl);
      setPhotoStudioDefaultBlue(true);
      setPhotoStudioOpen(true);
    } catch {
      onToast('error', 'Could not load student photograph.');
    }
  };

  const handleQuickBlueBackground = async () => {
    if (!form.photoDataUrl || !form.photoDataUrl.startsWith('data:image/')) {
      setPhotoStudioTarget('form');
      setPhotoStudioSeedUrl('');
      setPhotoStudioDefaultBlue(true);
      setPhotoStudioOpen(true);
      return;
    }
    setApplyingQuickBlueBg(true);
    try {
      const processed = await processStudentPassportPhoto(form.photoDataUrl, {
        applyBlueBg: true,
        bgColorHex: '#0B5ED7',
        threshold: 38,
      });
      setForm((prev) => ({...prev, photoDataUrl: processed}));
      onToast('success', 'Applied Passport Blue background to student photo.');
    } catch {
      onToast('error', 'Could not apply blue background to this photo.');
    } finally {
      setApplyingQuickBlueBg(false);
    }
  };

  const handleBFormFileSelect = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'form' | 'profile',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await readRawFileAsDataUrl(file);
      if (file.type === 'application/pdf' || raw.startsWith('data:application/pdf')) {
        if (raw.length > 350000) {
          onToast(
            'error',
            `Selected PDF is ~${estimateDataUrlKb(raw)} KB (max 260 KB). Use Rear Camera Scan or choose a smaller PDF.`,
          );
          return;
        }
      } else if (!raw.startsWith('data:image/')) {
        onToast('error', 'Unsupported B-Form file. Choose a camera photo, image, or PDF.');
        return;
      }
      setBFormScannerTarget(target);
      setBFormSeedUrl(raw);
      setBFormScannerOpen(true);
    } catch {
      onToast('error', 'Could not read B-Form document.');
    }
  };

  const handlePhotoStudioSave = async (processedUrl: string) => {
    if (photoStudioTarget === 'form') {
      setForm((prev) => ({...prev, photoDataUrl: processedUrl}));
      onToast('success', 'Saved student passport photograph.');
      return;
    }
    if (!viewingStudent) return;
    setSavingProfileDoc(true);
    try {
      const updated = await apiRequest<Student>(`/api/students/${viewingStudent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          photoDataUrl: processedUrl,
          expectedUpdatedAt: viewingStudent.updatedAt,
        }),
      });
      setViewingStudent(updated);
      onToast('success', `Updated passport photo for ${viewingStudent.name}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingProfileDoc(false);
    }
  };

  const handleBFormScannerSave = async (processedUrl: string) => {
    const nowIso = new Date().toISOString();
    if (bFormScannerTarget === 'form') {
      setForm((prev) => ({
        ...prev,
        bFormDataUrl: processedUrl,
        bFormUpdatedAt: nowIso,
      }));
      onToast('success', 'B-Form scan compressed and attached (Private to Staff Only).');
      return;
    }
    if (!viewingStudent) return;
    setSavingProfileDoc(true);
    try {
      const updated = await apiRequest<Student>(`/api/students/${viewingStudent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          bFormNumber: profileBFormNo.trim(),
          bFormDataUrl: processedUrl,
          bFormUpdatedAt: nowIso,
          expectedUpdatedAt: viewingStudent.updatedAt,
        }),
      });
      setViewingStudent(updated);
      onToast('success', `Saved B-Form document for ${viewingStudent.name}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingProfileDoc(false);
    }
  };

  const handleSaveProfileBFormNumber = async () => {
    if (!viewingStudent) return;
    setSavingProfileDoc(true);
    try {
      const updated = await apiRequest<Student>(`/api/students/${viewingStudent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          bFormNumber: profileBFormNo.trim(),
          bFormUpdatedAt: new Date().toISOString(),
          expectedUpdatedAt: viewingStudent.updatedAt,
        }),
      });
      setViewingStudent(updated);
      onToast('success', 'Saved student B-Form number.');
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingProfileDoc(false);
    }
  };

  const renderMediaModals = () => (
    <>
      <StudentPhotoStudioModal
        open={photoStudioOpen}
        initialDataUrl={photoStudioSeedUrl}
        studentName={photoStudioTarget === 'profile' ? viewingStudent?.name : form.name}
        defaultApplyBlueBg={photoStudioDefaultBlue}
        onSave={(url) => void handlePhotoStudioSave(url)}
        onClose={() => setPhotoStudioOpen(false)}
      />
      <BFormScannerModal
        open={bFormScannerOpen}
        initialDataUrl={bFormSeedUrl}
        studentName={bFormScannerTarget === 'profile' ? viewingStudent?.name : form.name}
        onSave={(url) => void handleBFormScannerSave(url)}
        onClose={() => setBFormScannerOpen(false)}
      />
    </>
  );

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name?.trim() || !form.fatherName?.trim() || !form.rollNumber?.trim() || !form.fatherMobile?.trim()) {
      onToast('error', 'Please fill Student Name, Father Name, Roll Number, and Father Mobile.');
      return;
    }
    setSaving(true);
    try {
      if (editingStudent) {
        await apiRequest(`/api/students/${editingStudent.id}`, {
          method: 'PUT',
          body: JSON.stringify({...form, expectedUpdatedAt: editingStudent.updatedAt}),
        });
        onToast('success', `Updated student record for ${form.name}.`);
        setEditingStudent(null);
      } else {
        const res = await apiRequest<{studentUid: string; admissionNo: string}>('/api/students', {
          method: 'POST',
          body: JSON.stringify({...form, generateInitialChallan: genChallanOnSave}),
        });
        onToast('success', `Admitted ${form.name} (ID: ${res.studentUid}, Adm: ${res.admissionNo}).`);
        setForm(emptyStudentForm(settings));
        if (mode === 'admission') {
          onNavigate('students');
        }
      }
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/students/${deleteTarget.id}`, {method: 'DELETE'});
      onToast('success', `Deleted student ${deleteTarget.name}.`);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleWithdraw = async (st: Student) => {
    try {
      await apiRequest(`/api/students/${st.id}/withdraw`, {method: 'POST'});
      onToast('info', `${st.name} marked as Withdrawn.`);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handlePromoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoteTarget || !promoteClass) return;
    try {
      await apiRequest(`/api/students/${promoteTarget.id}/promote`, {
        method: 'POST',
        body: JSON.stringify({nextClass: promoteClass, nextSection: promoteSection}),
      });
      onToast('success', `${promoteTarget.name} promoted to ${promoteClass} (${promoteSection}).`);
      setPromoteTarget(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const openBulkPromoteModal = () => {
    const src =
      classFilter !== 'All'
        ? classFilter
        : settings.classes.find((c) => students.some((s) => s.status === 'Active' && s.className === c)) ||
          settings.classes[0] ||
          '';
    const srcIdx = settings.classes.indexOf(src);
    const nextCls = settings.classes[srcIdx + 1] || src;
    setBulkSourceClass(src);
    setBulkTargetClass(nextCls);
    setBulkTargetSection(settings.sections[0] || 'A');
    setBulkUpdateFee(true);
    setBulkSelectedIds(students.filter((s) => s.status === 'Active' && s.className === src).map((s) => s.id));
    setShowBulkPromote(true);
  };

  const handleBulkSourceClassChange = (src: string) => {
    setBulkSourceClass(src);
    const srcIdx = settings.classes.indexOf(src);
    setBulkTargetClass(settings.classes[srcIdx + 1] || src);
    setBulkSelectedIds(students.filter((s) => s.status === 'Active' && s.className === src).map((s) => s.id));
  };

  const handleBulkPromoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkSelectedIds.length === 0) {
      onToast('error', 'Select at least one active student to promote.');
      return;
    }
    setBulkPromoting(true);
    try {
      const res = await apiRequest<{promoted: number; nextClass: string; nextSection: string}>(
        '/api/students/bulk-promote',
        {
          method: 'POST',
          body: JSON.stringify({
            studentIds: bulkSelectedIds,
            nextClass: bulkTargetClass,
            nextSection: bulkTargetSection,
            updateFeeToClassRate: bulkUpdateFee,
          }),
        },
      );
      onToast(
        'success',
        `Promoted ${res.promoted} students from ${bulkSourceClass} to ${bulkTargetClass} (${bulkTargetSection}).`,
      );
      setShowBulkPromote(false);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setBulkPromoting(false);
    }
  };

  const handleGenerateChallan = async (st: Student) => {
    const monthKey = new Date().toISOString().slice(0, 7);
    const dueDate = `${monthKey}-10`;
    try {
      const res = await apiRequest<{created: number}>('/api/fee-challans/generate', {
        method: 'POST',
        body: JSON.stringify({scope: 'individual', studentId: st.id, monthKey, dueDate}),
      });
      if (res.created > 0) {
        onToast('success', `Generated fee challan for ${st.name} (${monthKey}).`);
        await onRefresh();
      } else {
        onToast('info', `Fee challan for ${monthKey} already exists for ${st.name}.`);
      }
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleGenerateSlip = async (st: Student) => {
    const exam = exams.find((ex) => ex.className === st.className);
    if (!exam) {
      onToast('error', `No examination found for ${st.className}. Create an exam first.`);
      return;
    }
    if (!exam.timetable || exam.timetable.length === 0) {
      onToast('error', `Exam "${exam.name}" has no date sheet timetable yet. Add subjects & dates first.`);
      return;
    }
    try {
      await downloadRollNumberSlipsPdf([st], exam, settings, {slipsPerPage: 1});
      onToast('success', `Downloaded Roll Number Slip PDF for ${st.name}.`);
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleExportExcel = () => {
    exportToExcel(
      `PakFlag_Students_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Students',
      filteredStudents.map((s) => ({
        'Student ID': s.studentUid,
        'Admission No': s.admissionNo,
        'Roll Number': s.rollNumber,
        'Student Name': s.name,
        "Father's Name": s.fatherName,
        Class: s.className,
        Section: s.section,
        Gender: s.gender,
        DOB: s.dob,
        'Father Mobile': s.fatherMobile,
        WhatsApp: s.whatsappNumber,
        'Monthly Fee': s.monthlyFee,
        Discount: s.discount,
        Scholarship: s.scholarship,
        Status: s.status,
        Address: s.address,
      })),
    );
    onToast('success', `Exported ${filteredStudents.length} students to Excel.`);
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rows = await parseExcelFile(file);
      const res = await apiRequest<{imported: number}>('/api/students/import', {
        method: 'POST',
        body: JSON.stringify({rows}),
      });
      onToast('success', `Imported ${res.imported} students from Excel.`);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      e.target.value = '';
    }
  };

  if (isAdmissionForm) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {editingStudent ? `Edit Student: ${editingStudent.name}` : 'New Student Admission'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {editingStudent
                ? `Student ID: ${editingStudent.studentUid} · Admission No: ${editingStudent.admissionNo}`
                : 'Auto-generates unique Student ID & makes student available across Attendance, Fees, Exams, ID Cards & Slips.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingStudent(null);
              setForm(emptyStudentForm(settings));
              onNavigate('students');
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Back to Students Directory
          </button>
        </div>

        <form
          onSubmit={handleSaveStudent}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-6"
        >
          {/* Photo & Basic Identity */}
          <div className="flex flex-col sm:flex-row gap-6 items-start pb-6 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-col items-center gap-2.5 shrink-0 w-full sm:w-44">
              <StudentAvatar photoDataUrl={form.photoDataUrl} name={form.name || 'New Student'} size="lg" />
              <div className="grid grid-cols-2 gap-1.5 w-full">
                <label className="min-h-[40px] flex items-center justify-center gap-1 rounded-lg bg-[#0B1F3A] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#13315C] cursor-pointer">
                  <Camera className="w-3.5 h-3.5 text-amber-300" />
                  <span>Camera</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="user"
                    onChange={(e) => void handlePhotoFileSelect(e, 'form')}
                    className="hidden"
                  />
                </label>
                <label className="min-h-[40px] flex items-center justify-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Gallery</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handlePhotoFileSelect(e, 'form')}
                    className="hidden"
                  />
                </label>
              </div>
              <button
                type="button"
                disabled={applyingQuickBlueBg}
                onClick={() => void handleQuickBlueBackground()}
                className="min-h-[38px] w-full flex items-center justify-center gap-1.5 rounded-lg bg-[#0B5ED7] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#094DB3] disabled:opacity-60 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{applyingQuickBlueBg ? 'Applying...' : 'Apply Blue BG'}</span>
              </button>
              <div className="flex items-center justify-between w-full gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPhotoStudioTarget('form');
                    setPhotoStudioSeedUrl(form.photoDataUrl || '');
                    setPhotoStudioDefaultBlue(true);
                    setPhotoStudioOpen(true);
                  }}
                  className="text-[11px] font-semibold text-[#0B5ED7] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Photo Studio &amp; Edge Slider
                </button>
                {form.photoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({...prev, photoDataUrl: ''}))}
                    className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 flex-1 w-full">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Student Name *
                </label>
                <input
                  type="text"
                  data-shortcut-target="new-admission-name"
                  required
                  value={form.name || ''}
                  onChange={(e) => setForm({...form, name: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Father&apos;s Name *
                </label>
                <input
                  type="text"
                  required
                  value={form.fatherName || ''}
                  onChange={(e) => setForm({...form, fatherName: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Mother&apos;s Name
                </label>
                <input
                  type="text"
                  value={form.motherName || ''}
                  onChange={(e) => setForm({...form, motherName: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Date of Birth
                </label>
                <input
                  type="date"
                  value={form.dob || ''}
                  onChange={(e) => setForm({...form, dob: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Gender
                </label>
                <select
                  value={form.gender || 'Male'}
                  onChange={(e) => setForm({...form, gender: e.target.value as Student['gender']})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Admission Date
                </label>
                <input
                  type="date"
                  value={form.admissionDate || ''}
                  onChange={(e) => setForm({...form, admissionDate: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Academic Placement */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Class *</label>
              <select
                value={form.className || ''}
                onChange={(e) => handleClassChangeInForm(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {settings.classes.map((c) => {
                  const isDisabled = Boolean(settings.disabledClasses?.includes(c)) && c !== editingStudent?.className;
                  return (
                    <option key={c} value={c} disabled={isDisabled}>
                      {c}
                      {isDisabled ? ' (Disabled)' : ''}
                    </option>
                  );
                })}
              </select>
              {(() => {
                const cls = form.className || '';
                const cap = settings.classCapacities?.[cls] ?? 100;
                const activeCnt = students.filter(
                  (s) => s.status === 'Active' && s.className === cls && s.id !== editingStudent?.id,
                ).length;
                const isDisabled = Boolean(settings.disabledClasses?.includes(cls));
                const atCap = activeCnt >= cap;
                return (
                  <div className="mt-1 space-y-1">
                    <div className="text-[11px] font-mono text-slate-500">
                      Active <strong className={atCap ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}>{activeCnt}</strong> / Cap <strong>{cap}</strong>
                    </div>
                    {isDisabled && (
                      <div className="rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-2 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300">
                        This class is disabled in School Settings.
                      </div>
                    )}
                    {!isDisabled && atCap && (
                      <div className="rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 px-2 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        Class capacity reached ({activeCnt}/{cap}). Increase limit in School Settings to admit more.
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Section *</label>
              <select
                value={form.section || 'A'}
                onChange={(e) => setForm({...form, section: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {settings.sections.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Roll Number *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. 904"
                value={form.rollNumber || ''}
                onChange={(e) => setForm({...form, rollNumber: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Admission Number (Auto if blank)
              </label>
              <input
                type="text"
                placeholder="Auto-generated"
                value={form.admissionNo || ''}
                disabled={Boolean(editingStudent)}
                onChange={(e) => setForm({...form, admissionNo: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono disabled:opacity-60"
              />
            </div>
          </div>

          {/* Contact & Address */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Father&apos;s Mobile *
              </label>
              <input
                type="text"
                required
                placeholder="+92 300 0000000"
                value={form.fatherMobile || ''}
                onChange={(e) => setForm({...form, fatherMobile: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Mother&apos;s Mobile
              </label>
              <input
                type="text"
                value={form.motherMobile || ''}
                onChange={(e) => setForm({...form, motherMobile: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                WhatsApp Number
              </label>
              <input
                type="text"
                value={form.whatsappNumber || ''}
                onChange={(e) => setForm({...form, whatsappNumber: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Emergency Contact
              </label>
              <input
                type="text"
                value={form.emergencyContact || ''}
                onChange={(e) => setForm({...form, emergencyContact: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Address</label>
              <input
                type="text"
                value={form.address || ''}
                onChange={(e) => setForm({...form, address: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Previous School
              </label>
              <input
                type="text"
                value={form.previousSchool || ''}
                onChange={(e) => setForm({...form, previousSchool: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* B-Form Camera Scan & Attachment (Private to Staff Only) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ScanLine className="w-4 h-4 text-[#0B5ED7]" />
                  <span>Scan / Upload NADRA B-Form</span>
                </h3>
                <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                  <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                  <span>Private to school staff only — never shown in public Parents Portal.</span>
                </p>
              </div>
              {form.bFormDataUrl && (
                <span className="text-[11px] font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                  Attached · {estimateDataUrlKb(form.bFormDataUrl)} KB
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  NADRA B-Form / CRC # (Optional)
                </label>
                <input
                  type="text"
                  placeholder="38302-1234567-1"
                  value={form.bFormNumber || ''}
                  onChange={(e) => setForm({...form, bFormNumber: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <label className="min-h-[42px] flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#13315C] cursor-pointer">
                <Camera className="w-4 h-4 text-amber-300" />
                <span>Scan B-Form (Rear Cam)</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void handleBFormFileSelect(e, 'form')}
                  className="hidden"
                />
              </label>
              <label className="min-h-[42px] flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-4 h-4 text-emerald-600" />
                <span>Upload Image / PDF</span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={(e) => void handleBFormFileSelect(e, 'form')}
                  className="hidden"
                />
              </label>
            </div>

            {form.bFormDataUrl && (
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                <div className="flex items-center gap-3 min-w-0">
                  {form.bFormDataUrl.startsWith('data:application/pdf') ? (
                    <div className="w-16 h-14 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 flex items-center justify-center shrink-0">
                      <FileText className="w-7 h-7 text-red-600" />
                    </div>
                  ) : (
                    <img
                      src={form.bFormDataUrl}
                      alt="Attached B-Form Preview"
                      referrerPolicy="no-referrer"
                      className="w-20 h-14 object-cover rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {form.bFormDataUrl.startsWith('data:application/pdf')
                        ? 'NADRA B-Form PDF Attached'
                        : 'Scanned B-Form Ready'}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      Size: {estimateDataUrlKb(form.bFormDataUrl)} KB
                      {form.bFormNumber ? ` · #${form.bFormNumber}` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBFormScannerTarget('form');
                      setBFormSeedUrl(form.bFormDataUrl || '');
                      setBFormScannerOpen(true);
                    }}
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ScanLine className="w-3.5 h-3.5 text-[#0B5ED7]" />
                    <span>Enhance / Crop</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void downloadBFormDocument(
                        {
                          ...(form as Student),
                          studentUid: editingStudent?.studentUid || 'DRAFT',
                          name: form.name || 'Student',
                          fatherName: form.fatherName || 'Parent',
                          className: form.className || 'Class',
                          section: form.section || 'A',
                        },
                        settings,
                      )
                    }
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({...prev, bFormDataUrl: '', bFormUpdatedAt: ''}))}
                    className="min-h-[36px] rounded-lg border border-red-200 dark:border-red-900 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Fee & Concession */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Monthly Fee (PKR)
              </label>
              <input
                type="number"
                min={0}
                value={form.monthlyFee ?? 0}
                onChange={(e) => setForm({...form, monthlyFee: Number(e.target.value)})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Admission Fee (PKR)
              </label>
              <input
                type="number"
                min={0}
                value={form.admissionFee ?? 0}
                onChange={(e) => setForm({...form, admissionFee: Number(e.target.value)})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Discount (PKR)
              </label>
              <input
                type="number"
                min={0}
                value={form.discount ?? 0}
                onChange={(e) => setForm({...form, discount: Number(e.target.value)})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Scholarship (PKR)
              </label>
              <input
                type="number"
                min={0}
                value={form.scholarship ?? 0}
                onChange={(e) => setForm({...form, scholarship: Number(e.target.value)})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          {!editingStudent && (
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={genChallanOnSave}
                onChange={(e) => setGenChallanOnSave(e.target.checked)}
                className="rounded border-slate-300"
              />
              Automatically generate initial Admission &amp; Tuition Fee Challan upon saving
            </label>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setEditingStudent(null);
                setForm(emptyStudentForm(settings));
                onNavigate('students');
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-amber-600 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : editingStudent ? 'Update Student' : 'Save Student'}
            </button>
          </div>
        </form>
        {renderMediaModals()}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Students Database</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Showing {filteredStudents.length} of {students.length} total enrolled records
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Import Excel
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleImportExcel} className="hidden" />
          </label>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={openBulkPromoteModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
          >
            <TrendingUp className="w-3.5 h-3.5 text-[#0B1F3A] dark:text-amber-400" />
            Bulk Promote Class
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingStudent(null);
              setForm(emptyStudentForm(settings));
              onNavigate('new-admission');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            New Admission
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            data-shortcut-target="student-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Student Name, Father Name, Roll No, Admission No, ID, or Mobile..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-14 py-2 text-sm"
          />
          <kbd className="hidden sm:inline-flex items-center rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
            Alt+S
          </kbd>
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
        >
          <option value="All">All Classes</option>
          {settings.classes.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
        >
          <option value="Active">Active</option>
          <option value="Withdrawn">Withdrawn</option>
          <option value="All">All Statuses</option>
        </select>
      </div>

      {/* Students Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-3">IDs &amp; Roll</th>
                <th className="py-3 px-3">Class</th>
                <th className="py-3 px-3">Father Mobile</th>
                <th className="py-3 px-3 text-right">Monthly Fee</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    No matching students found. Click &ldquo;New Admission&rdquo; to enroll a student.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <StudentAvatar photoDataUrl={st.photoDataUrl} name={st.name} size="sm" />
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">{st.name}</div>
                          <div className="text-xs text-slate-500">S/D of {st.fatherName}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs">
                      <div className="font-semibold text-[#0B1F3A] dark:text-amber-300">Roll: {st.rollNumber}</div>
                      <div className="text-slate-500">{st.studentUid} · {st.admissionNo}</div>
                    </td>
                    <td className="py-3 px-3 text-xs font-medium text-slate-700 dark:text-slate-300">
                      {st.className} ({st.section})
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {st.fatherMobile}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs font-semibold tabular-nums">
                      {formatPKR(st.monthlyFee)}
                    </td>
                    <td className="py-3 px-3 text-xs font-semibold">
                      <span
                        className={
                          st.status === 'Active'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }
                      >
                        {st.status}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          title="View Full Profile"
                          onClick={() => {
                            setProfileTab('info');
                            setProfileBFormNo(st.bFormNumber || '');
                            setViewingStudent(st);
                          }}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Edit Student"
                          onClick={() => {
                            setEditingStudent(st);
                            setForm({...st});
                          }}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Download ID Card PDF"
                          onClick={() =>
                            downloadIdCardsPdf([st], settings, {layout: 'a4-grid', includeBack: true})
                          }
                          className="p-1.5 rounded-md text-[#0B1F3A] hover:bg-slate-100 dark:text-amber-300 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <IdCard className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Generate Monthly Fee Challan"
                          onClick={() => handleGenerateChallan(st)}
                          className="p-1.5 rounded-md text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <CreditCard className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Download Roll Number Slip PDF"
                          onClick={() => handleGenerateSlip(st)}
                          className="p-1.5 rounded-md text-amber-600 hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <FileText className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Promote Student"
                          onClick={() => {
                            const idx = settings.classes.indexOf(st.className);
                            setPromoteClass(settings.classes[idx + 1] || st.className);
                            setPromoteSection(st.section);
                            setPromoteTarget(st);
                          }}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Withdraw Student"
                          onClick={() => handleWithdraw(st)}
                          className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Delete Student"
                          onClick={() => setDeleteTarget(st)}
                          className="p-1.5 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* View Student Profile Modal */}
      {viewingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 shadow-2xl">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-4">
                <StudentAvatar photoDataUrl={viewingStudent.photoDataUrl} name={viewingStudent.name} size="lg" />
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">{viewingStudent.name}</h3>
                  <p className="text-xs text-slate-500">
                    S/D of {viewingStudent.fatherName} · {viewingStudent.className} ({viewingStudent.section})
                  </p>
                  <p className="mt-1 font-mono text-xs text-[#0B1F3A] dark:text-amber-300">
                    ID: {viewingStudent.studentUid} · Adm: {viewingStudent.admissionNo} · Roll: {viewingStudent.rollNumber}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setPrintPreviewStudent(viewingStudent)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print Profile
                </button>
                <button
                  type="button"
                  onClick={() => downloadStudentProfilePdf(viewingStudent, settings)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => setViewingStudent(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            {/* Profile Sub-tabs: Info / Attendance / Fee Ledger / Results / Documents */}
            <div className="mt-4 flex flex-wrap gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['info', 'attendance', 'fees', 'results', 'documents'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    if (tab === 'documents') setProfileBFormNo(viewingStudent.bFormNumber || '');
                    setProfileTab(tab);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold capitalize cursor-pointer ${
                    profileTab === tab
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab === 'info'
                    ? 'Profile Details'
                    : tab === 'fees'
                      ? 'Fee Ledger'
                      : tab === 'documents'
                        ? 'B-Form & Docs'
                        : tab}
                </button>
              ))}
            </div>

            <div className="mt-4">
              {profileTab === 'info' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                    <div className="text-xs text-slate-500">Contact Numbers</div>
                    <div className="mt-1 font-mono text-xs">
                      Father: {viewingStudent.fatherMobile}
                      <br />
                      WhatsApp: {viewingStudent.whatsappNumber || '-'}
                      <br />
                      Emergency: {viewingStudent.emergencyContact || '-'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                    <div className="text-xs text-slate-500">Fee Structure</div>
                    <div className="mt-1 font-mono text-xs">
                      Monthly Fee: {formatPKR(viewingStudent.monthlyFee)}
                      <br />
                      Discount: {formatPKR(viewingStudent.discount)} · Scholarship: {formatPKR(viewingStudent.scholarship)}
                    </div>
                  </div>
                  <div className="sm:col-span-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                    <div className="text-xs text-slate-500">Address &amp; Previous School</div>
                    <div className="mt-1 text-xs">
                      {viewingStudent.address || '-'} · Previous: {viewingStudent.previousSchool || 'N/A'}
                    </div>
                  </div>
                </div>
              )}

              {profileTab === 'attendance' && (
                <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
                  {attendance.filter((a) => a.studentId === viewingStudent.id).length === 0 ? (
                    <p className="text-slate-500 py-4">No attendance entries recorded yet.</p>
                  ) : (
                    attendance
                      .filter((a) => a.studentId === viewingStudent.id)
                      .map((a) => (
                        <div key={a.id} className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                          <span className="font-mono">{a.date} ({a.checkInTime || '-'})</span>
                          <span className="font-semibold">{a.status} · {a.source.toUpperCase()}</span>
                        </div>
                      ))
                  )}
                </div>
              )}

              {profileTab === 'fees' && (
                <div className="space-y-3 text-xs">
                  <div className="font-semibold text-slate-700 dark:text-slate-200">Challans &amp; Balances</div>
                  {feeChallans
                    .filter((c) => c.studentId === viewingStudent.id)
                    .map((c) => (
                      <div key={c.id} className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800 font-mono">
                        <span>{c.challanNo} ({c.monthKey})</span>
                        <span>
                          Total: {formatPKR(c.totalAmount)} · Bal: {formatPKR(c.balanceAmount)} ({c.status})
                        </span>
                      </div>
                    ))}
                  <div className="font-semibold text-slate-700 dark:text-slate-200 pt-2">Payments History</div>
                  {feePayments
                    .filter((p) => p.studentId === viewingStudent.id)
                    .map((p) => (
                      <div key={p.id} className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800 font-mono">
                        <span>{p.receiptNo} ({p.paymentDate})</span>
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Paid: {formatPKR(p.amountReceived)} ({p.paymentMethod})
                        </span>
                      </div>
                    ))}
                </div>
              )}

              {profileTab === 'results' && (
                <div className="space-y-2 text-xs">
                  {examMarks.filter((m) => m.studentId === viewingStudent.id).length === 0 ? (
                    <p className="text-slate-500 py-4">No examination marks entered yet.</p>
                  ) : (
                    examMarks
                      .filter((m) => m.studentId === viewingStudent.id)
                      .map((m) => (
                        <div key={m.id} className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                          <span>
                            <Award className="w-3.5 h-3.5 inline mr-1 text-amber-600" />
                            {m.subject}
                          </span>
                          <span className="font-mono font-semibold">
                            {m.obtainedMarks} / {m.totalMarks}
                          </span>
                        </div>
                      ))
                  )}
                </div>
              )}

              {profileTab === 'documents' && (
                <div className="space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="flex items-center gap-2">
                      <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="text-slate-600 dark:text-slate-300">
                        Staff-only record (excluded from public Parents Portal).
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoStudioTarget('profile');
                        setPhotoStudioSeedUrl(viewingStudent.photoDataUrl || '');
                        setPhotoStudioDefaultBlue(true);
                        setPhotoStudioOpen(true);
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#0B5ED7] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#094DB3] cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Photo Studio (Blue BG)</span>
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                    <div className="flex-1">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        NADRA B-Form / CRC Number
                      </label>
                      <input
                        type="text"
                        placeholder="38302-1234567-1"
                        value={profileBFormNo}
                        onChange={(e) => setProfileBFormNo(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={savingProfileDoc}
                      onClick={() => void handleSaveProfileBFormNumber()}
                      className="min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Save B-Form #
                    </button>
                    <label className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#13315C] cursor-pointer">
                      <Camera className="w-3.5 h-3.5 text-amber-300" />
                      <span>{viewingStudent.bFormDataUrl ? 'Re-Scan Camera' : 'Scan Rear Camera'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => void handleBFormFileSelect(e, 'profile')}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setBFormScannerTarget('profile');
                        setBFormSeedUrl(viewingStudent.bFormDataUrl || '');
                        setBFormScannerOpen(true);
                      }}
                      className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <ScanLine className="w-3.5 h-3.5 text-[#0B5ED7]" />
                      <span>{viewingStudent.bFormDataUrl ? 'Enhance / Upload' : 'Upload / Studio'}</span>
                    </button>
                  </div>

                  {viewingStudent.bFormDataUrl ? (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-3">
                      {viewingStudent.bFormDataUrl.startsWith('data:application/pdf') ? (
                        <div className="py-6 text-center space-y-1.5">
                          <FileText className="w-10 h-10 text-red-600 mx-auto" />
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            NADRA B-Form PDF ({estimateDataUrlKb(viewingStudent.bFormDataUrl)} KB)
                          </div>
                        </div>
                      ) : (
                        <div className="flex justify-center bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 p-2">
                          <img
                            src={viewingStudent.bFormDataUrl}
                            alt={`B-Form of ${viewingStudent.name}`}
                            referrerPolicy="no-referrer"
                            className="max-h-72 w-auto object-contain rounded"
                          />
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-500">
                          Size: {estimateDataUrlKb(viewingStudent.bFormDataUrl)} KB
                          {viewingStudent.bFormUpdatedAt
                            ? ` · Updated ${viewingStudent.bFormUpdatedAt.slice(0, 10)}`
                            : ''}
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {!viewingStudent.bFormDataUrl.startsWith('data:application/pdf') && (
                            <button
                              type="button"
                              onClick={() => setPrintPreviewBFormStudent(viewingStudent)}
                              className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Print B-Form</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void downloadBFormDocument(viewingStudent, settings, 'download')}
                            className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void downloadBFormDocument(viewingStudent, settings, 'share')}
                            className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Share</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-8 text-center text-slate-500 space-y-2">
                      <ScanLine className="w-8 h-8 mx-auto opacity-50" />
                      <div>No B-Form scan attached yet for {viewingStudent.name}.</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Print B-Form Preview Modal */}
      <PrintPreviewModal
        open={Boolean(printPreviewBFormStudent)}
        title={`B-Form Record (Staff Copy) — ${printPreviewBFormStudent?.name || ''}`}
        onClose={() => setPrintPreviewBFormStudent(null)}
        onDownloadPdf={
          printPreviewBFormStudent
            ? () => downloadBFormDocument(printPreviewBFormStudent, settings, 'download')
            : undefined
        }
      >
        {printPreviewBFormStudent && (
          <div className="space-y-4">
            <div className="flex items-center gap-4 border-b-2 border-[#0B1F3A] pb-3">
              <SchoolLogoImg settings={settings} className="w-14 h-14" />
              <div className="flex-1 text-center">
                <h1 className="text-base font-bold text-[#0B1F3A]">{settings.schoolName}</h1>
                <p className="text-xs text-slate-600">{settings.address} · {settings.campusPhone}</p>
                <p className="mt-1 text-xs font-bold text-amber-700">
                  CONFIDENTIAL STUDENT B-FORM RECORD (STAFF ONLY)
                </p>
              </div>
              <StudentAvatar
                photoDataUrl={printPreviewBFormStudent.photoDataUrl}
                name={printPreviewBFormStudent.name}
                size="md"
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border border-slate-300 bg-slate-50 p-2.5 text-xs">
              <div>
                <span className="text-slate-500">Student:</span>{' '}
                <strong>{printPreviewBFormStudent.name}</strong>
              </div>
              <div>
                <span className="text-slate-500">Father:</span>{' '}
                <strong>{printPreviewBFormStudent.fatherName}</strong>
              </div>
              <div className="font-mono">
                <span className="text-slate-500">ID:</span>{' '}
                <strong>{printPreviewBFormStudent.studentUid}</strong>
              </div>
              <div className="font-mono">
                <span className="text-slate-500">B-Form #:</span>{' '}
                <strong>{printPreviewBFormStudent.bFormNumber || 'On Record'}</strong>
              </div>
            </div>
            {printPreviewBFormStudent.bFormDataUrl &&
            !printPreviewBFormStudent.bFormDataUrl.startsWith('data:application/pdf') ? (
              <div className="border border-slate-300 rounded-lg p-2 flex justify-center bg-white">
                <img
                  src={printPreviewBFormStudent.bFormDataUrl}
                  alt={`B-Form of ${printPreviewBFormStudent.name}`}
                  referrerPolicy="no-referrer"
                  className="max-h-[680px] w-auto object-contain"
                />
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-slate-500 border border-slate-300 rounded-lg">
                PDF B-Form attachment ready for Download PDF.
              </div>
            )}
          </div>
        )}
      </PrintPreviewModal>

      {/* Print Profile Preview Modal */}
      <PrintPreviewModal
        open={Boolean(printPreviewStudent)}
        title={`Student Profile — ${printPreviewStudent?.name || ''}`}
        onClose={() => setPrintPreviewStudent(null)}
        onDownloadPdf={
          printPreviewStudent ? () => downloadStudentProfilePdf(printPreviewStudent, settings) : undefined
        }
      >
        {printPreviewStudent && (
          <div className="space-y-6">
            <div className="flex items-center gap-4 border-b-2 border-[#0B1F3A] pb-4">
              <SchoolLogoImg settings={settings} className="w-16 h-16" />
              <div className="flex-1 text-center">
                <h1 className="text-lg font-bold text-[#0B1F3A]">{settings.schoolName}</h1>
                <p className="text-xs text-slate-600">{settings.address} · {settings.campusPhone}</p>
                <p className="mt-1 text-sm font-bold text-amber-700">OFFICIAL STUDENT ADMISSION PROFILE</p>
              </div>
              <StudentAvatar photoDataUrl={printPreviewStudent.photoDataUrl} name={printPreviewStudent.name} size="lg" />
            </div>
            <table className="w-full text-sm border-collapse border border-slate-300">
              <tbody>
                <tr>
                  <td className="border border-slate-300 p-2 font-semibold bg-slate-50">Student Name</td>
                  <td className="border border-slate-300 p-2">{printPreviewStudent.name}</td>
                  <td className="border border-slate-300 p-2 font-semibold bg-slate-50">Student ID</td>
                  <td className="border border-slate-300 p-2 font-mono">{printPreviewStudent.studentUid}</td>
                </tr>
                <tr>
                  <td className="border border-slate-300 p-2 font-semibold bg-slate-50">Father&apos;s Name</td>
                  <td className="border border-slate-300 p-2">{printPreviewStudent.fatherName}</td>
                  <td className="border border-slate-300 p-2 font-semibold bg-slate-50">Admission No</td>
                  <td className="border border-slate-300 p-2 font-mono">{printPreviewStudent.admissionNo}</td>
                </tr>
                <tr>
                  <td className="border border-slate-300 p-2 font-semibold bg-slate-50">Class &amp; Section</td>
                  <td className="border border-slate-300 p-2">{printPreviewStudent.className} ({printPreviewStudent.section})</td>
                  <td className="border border-slate-300 p-2 font-semibold bg-slate-50">Roll Number</td>
                  <td className="border border-slate-300 p-2 font-mono">{printPreviewStudent.rollNumber}</td>
                </tr>
                <tr>
                  <td className="border border-slate-300 p-2 font-semibold bg-slate-50">Father Mobile</td>
                  <td className="border border-slate-300 p-2 font-mono">{printPreviewStudent.fatherMobile}</td>
                  <td className="border border-slate-300 p-2 font-semibold bg-slate-50">Monthly Fee</td>
                  <td className="border border-slate-300 p-2 font-mono">{formatPKR(printPreviewStudent.monthlyFee)}</td>
                </tr>
                <tr>
                  <td className="border border-slate-300 p-2 font-semibold bg-slate-50">Address</td>
                  <td colSpan={3} className="border border-slate-300 p-2">{printPreviewStudent.address || '-'}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </PrintPreviewModal>

      {/* Promote Student Modal */}
      {promoteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handlePromoteSubmit}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Promote Student: {promoteTarget.name}
            </h3>
            <div>
              <label className="block text-xs font-semibold mb-1">Next Class</label>
              <select
                value={promoteClass}
                onChange={(e) => setPromoteClass(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {settings.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Next Section</label>
              <select
                value={promoteSection}
                onChange={(e) => setPromoteSection(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {settings.sections.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPromoteTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                Confirm Promotion
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Class Promotion Modal */}
      {showBulkPromote && (() => {
        const sourceStudents = students.filter((s) => s.status === 'Active' && s.className === bulkSourceClass);
        const allSelected = sourceStudents.length > 0 && sourceStudents.every((s) => bulkSelectedIds.includes(s.id));
        const targetFee = settings.feeStructure[bulkTargetClass]?.monthlyFee;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
            <form
              onSubmit={handleBulkPromoteSubmit}
              className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    One-Click Bulk Class Promotion
                  </h3>
                  <p className="text-xs text-slate-500">
                    Promote an entire class to the next grade and optionally sync standard monthly tuition rates.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBulkPromote(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">From Class</label>
                  <select
                    value={bulkSourceClass}
                    onChange={(e) => handleBulkSourceClassChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {settings.classes.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Promote To Class</label>
                  <select
                    value={bulkTargetClass}
                    onChange={(e) => setBulkTargetClass(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {settings.classes.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Target Section</label>
                  <select
                    value={bulkTargetSection}
                    onChange={(e) => setBulkTargetSection(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {settings.sections.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={bulkUpdateFee}
                  onChange={(e) => setBulkUpdateFee(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Update monthly tuition fee to {bulkTargetClass} standard rate
                {typeof targetFee === 'number' ? ` (${formatPKR(targetFee)}/mo)` : ''}
              </label>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/70 px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={(e) =>
                        setBulkSelectedIds(e.target.checked ? sourceStudents.map((s) => s.id) : [])
                      }
                      className="rounded border-slate-300"
                    />
                    Select All Active Students in {bulkSourceClass} ({sourceStudents.length})
                  </label>
                  <span className="text-xs font-mono text-amber-600 font-semibold">
                    {bulkSelectedIds.length} selected
                  </span>
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {sourceStudents.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No active students found in {bulkSourceClass}.
                    </div>
                  ) : (
                    sourceStudents.map((st) => {
                      const checked = bulkSelectedIds.includes(st.id);
                      return (
                        <label
                          key={st.id}
                          className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setBulkSelectedIds((prev) =>
                                  e.target.checked
                                    ? [...prev, st.id]
                                    : prev.filter((id) => id !== st.id),
                                )
                              }
                              className="rounded border-slate-300"
                            />
                            <span className="font-mono font-bold text-[#0B1F3A] dark:text-amber-300">
                              {st.rollNumber}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-white">{st.name}</span>
                            <span className="text-slate-500">({st.fatherName})</span>
                          </div>
                          <span className="font-mono text-slate-500">{st.studentUid}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBulkPromote(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkPromoting || bulkSelectedIds.length === 0}
                  className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                >
                  {bulkPromoting ? 'Promoting...' : `Promote ${bulkSelectedIds.length} Students`}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Delete Confirmation */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Student Record"
        message={`Are you sure you want to permanently delete "${deleteTarget?.name}" (${deleteTarget?.studentUid}) and all associated attendance, fee, and marks records?`}
        confirmLabel="Delete Permanently"
        onConfirm={handleDeleteConfirmed}
        onCancel={() => setDeleteTarget(null)}
      />
      {renderMediaModals()}
    </div>
  );
};
