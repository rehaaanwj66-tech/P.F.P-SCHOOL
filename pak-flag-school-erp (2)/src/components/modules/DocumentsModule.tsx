import React, {useEffect, useMemo, useState} from 'react';
import QRCode from 'qrcode';
import {
  Award,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  IdCard,
  Lock,
  Palette,
  Plus,
  Printer,
  Save,
  ScanLine,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {apiRequest} from '../../lib/api';
import {estimateDataUrlKb, readRawFileAsDataUrl} from '../../lib/imageTools';
import {
  downloadBFormDocument,
  downloadCertificatePdf,
  downloadIdCardsPdf,
  triggerPdfShare,
} from '../../lib/pdfEngine';
import type {
  CertificateRecord,
  CertificateType,
  IdCardDesignConfig,
  SchoolSettings,
  Student,
} from '../../types/erp';
import {BFormScannerModal} from '../modals/BFormScannerModal';

const DEFAULT_ID_CARD_DESIGN: IdCardDesignConfig = {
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
};
import {
  ConfirmModal,
  PrintPreviewModal,
  SchoolLogoImg,
  StudentAvatar,
} from '../common/UIPrimitives';

interface Props {
  activeView: 'id-cards' | 'certificates';
  settings: SchoolSettings;
  students: Student[];
  certificates: CertificateRecord[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface VerificationResult {
  verified: boolean;
  recordType?: string;
  code?: string;
  title?: string;
  subtitle?: string;
  status?: string;
  details?: string;
  photoDataUrl?: string;
  error?: string;
}

const CERT_TYPES: CertificateType[] = [
  'School Leaving Certificate',
  'Character Certificate',
  'Bonafide Certificate',
  'Merit Certificate',
  'Fee Clearance Certificate',
];

export const DocumentsModule: React.FC<Props> = ({
  activeView,
  settings,
  students,
  certificates,
  onRefresh,
  onToast,
}) => {
  // ID Cards state
  const [scope, setScope] = useState<'individual' | 'class' | 'all'>('class');
  const [selectedClass, setSelectedClass] = useState(
    settings.classes.find((c) => students.some((s) => s.className === c)) || settings.classes[0] || 'Class 1',
  );
  const [selectedStudentId, setSelectedStudentId] = useState<number>(students[0]?.id || 0);
  const [layoutMode, setLayoutMode] = useState<'a4-grid' | 'card-size'>('a4-grid');
  const [includeBack, setIncludeBack] = useState(true);
  const [qrMap, setQrMap] = useState<Record<number, string>>({});
  const [previewCards, setPreviewCards] = useState(false);
  const [showIdDesigner, setShowIdDesigner] = useState(false);
  const [idDesigner, setIdDesigner] = useState<IdCardDesignConfig>({
    ...DEFAULT_ID_CARD_DESIGN,
    ...(settings.templates.idCardConfig || {}),
  });
  const [savingIdDesign, setSavingIdDesign] = useState(false);

  const handleSaveIdDesign = async () => {
    setSavingIdDesign(true);
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          templates: {
            ...settings.templates,
            idCardConfig: idDesigner,
          },
        }),
      });
      onToast('success', 'Saved CR80 ID Card design to school settings.');
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingIdDesign(false);
    }
  };

  // Live QR & Document Verification state
  const [verifyInput, setVerifyInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<VerificationResult | null>(null);

  // Certificates state
  const [certStudentId, setCertStudentId] = useState<number>(students[0]?.id || 0);
  const [certType, setCertType] = useState<CertificateType>('Character Certificate');
  const [certDate, setCertDate] = useState(new Date().toISOString().slice(0, 10));
  const [certDetails, setCertDetails] = useState('');
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [deleteCert, setDeleteCert] = useState<CertificateRecord | null>(null);

  // Top-level sub-view within DocumentsModule (synced with activeView)
  const [docTab, setDocTab] = useState<'id-cards' | 'certificates' | 'b-forms'>(activeView);
  useEffect(() => {
    setDocTab(activeView);
  }, [activeView]);

  // Staff-only Student B-Forms tab state
  const [bFormSearch, setBFormSearch] = useState('');
  const [bFormClassFilter, setBFormClassFilter] = useState('All');
  const [bFormStatusFilter, setBFormStatusFilter] = useState<'all' | 'attached' | 'missing'>('all');
  const [bFormScanStudent, setBFormScanStudent] = useState<Student | null>(null);
  const [bFormScanSeedUrl, setBFormScanSeedUrl] = useState('');
  const [previewBFormStudent, setPreviewBFormStudent] = useState<Student | null>(null);
  const [savingBFormId, setSavingBFormId] = useState<number | null>(null);

  // Edit Certificate Modal state
  const [editingCert, setEditingCert] = useState<CertificateRecord | null>(null);
  const [editCertStudentId, setEditCertStudentId] = useState<number>(0);
  const [editCertType, setEditCertType] = useState<CertificateType>('Character Certificate');
  const [editCertDate, setEditCertDate] = useState('');
  const [editCertDetails, setEditCertDetails] = useState('');

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const validThru = `Mar ${new Date().getFullYear() + 1}`;

  const bFormCounts = useMemo(() => {
    const activeStudents = students.filter((s) => s.status === 'Active');
    const attached = activeStudents.filter((s) => Boolean(s.bFormDataUrl)).length;
    return {total: activeStudents.length, attached, missing: Math.max(0, activeStudents.length - attached)};
  }, [students]);

  const filteredBFormStudents = useMemo(() => {
    const q = bFormSearch.trim().toLowerCase();
    return students.filter((s) => {
      if (s.status !== 'Active') return false;
      if (bFormClassFilter !== 'All' && s.className !== bFormClassFilter) return false;
      if (bFormStatusFilter === 'attached' && !s.bFormDataUrl) return false;
      if (bFormStatusFilter === 'missing' && Boolean(s.bFormDataUrl)) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.fatherName.toLowerCase().includes(q) ||
        s.studentUid.toLowerCase().includes(q) ||
        s.rollNumber.toLowerCase().includes(q) ||
        (s.bFormNumber || '').toLowerCase().includes(q)
      );
    });
  }, [students, bFormSearch, bFormClassFilter, bFormStatusFilter]);

  const handleDirectBFormCameraPick = async (
    st: Student,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await readRawFileAsDataUrl(file);
      if (file.type === 'application/pdf' || raw.startsWith('data:application/pdf')) {
        if (raw.length > 350000) {
          onToast('error', `PDF is ~${estimateDataUrlKb(raw)} KB (max 260 KB). Use Rear Camera instead.`);
          return;
        }
      } else if (!raw.startsWith('data:image/')) {
        onToast('error', 'Unsupported file format. Please choose an image or PDF.');
        return;
      }
      setBFormScanStudent(st);
      setBFormScanSeedUrl(raw);
    } catch {
      onToast('error', 'Could not read B-Form file from device.');
    }
  };

  const handleSaveScannedBForm = async (processedUrl: string) => {
    if (!bFormScanStudent) return;
    setSavingBFormId(bFormScanStudent.id);
    try {
      await apiRequest(`/api/students/${bFormScanStudent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          bFormDataUrl: processedUrl,
          bFormUpdatedAt: new Date().toISOString(),
          expectedUpdatedAt: bFormScanStudent.updatedAt,
        }),
      });
      onToast('success', `Saved B-Form scan for ${bFormScanStudent.name}.`);
      setBFormScanStudent(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingBFormId(null);
    }
  };

  const targetStudents = useMemo(() => {
    const active = students.filter((s) => s.status === 'Active');
    if (scope === 'individual') return active.filter((s) => s.id === selectedStudentId);
    if (scope === 'class') return active.filter((s) => s.className === selectedClass);
    return active;
  }, [students, scope, selectedClass, selectedStudentId]);

  useEffect(() => {
    let active = true;
    const generateQrs = async () => {
      const next: Record<number, string> = {};
      for (const st of targetStudents.slice(0, 40)) {
        next[st.id] = await QRCode.toDataURL(
          JSON.stringify({uid: st.studentUid, id: st.id, name: st.name}),
          {margin: 0, width: 120},
        );
      }
      if (active) setQrMap(next);
    };
    if (docTab === 'id-cards') {
      void generateQrs();
    }
    return () => {
      active = false;
    };
  }, [targetStudents, docTab]);

  const handleVerifyLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = verifyInput.trim();
    if (!raw) return;
    setVerifying(true);
    try {
      const data = await apiRequest<VerificationResult>(`/api/verify/${encodeURIComponent(raw)}`);
      setVerifyResult(data);
    } catch (err) {
      setVerifyResult({verified: false, error: (err as Error).message});
    } finally {
      setVerifying(false);
    }
  };

  const handleIssueCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{certNo: string}>('/api/certificates', {
        method: 'POST',
        body: JSON.stringify({
          studentId: certStudentId,
          certType,
          issueDate: certDate,
          details: certDetails,
        }),
      });
      onToast('success', `Issued ${certType} (${res.certNo}).`);
      setCertDetails('');
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const openEditCert = (c: CertificateRecord) => {
    setEditingCert(c);
    setEditCertStudentId(c.studentId);
    setEditCertType(c.certType);
    setEditCertDate(c.issueDate);
    setEditCertDetails(c.details || '');
  };

  const handleSaveEditCert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCert) return;
    try {
      await apiRequest(`/api/certificates/${editingCert.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          studentId: editCertStudentId,
          certType: editCertType,
          issueDate: editCertDate,
          details: editCertDetails,
        }),
      });
      onToast('success', `Updated certificate ${editingCert.certNo}.`);
      setEditingCert(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleDeleteCert = async () => {
    if (!deleteCert) return;
    try {
      await apiRequest(`/api/certificates/${deleteCert.id}`, {method: 'DELETE'});
      onToast('success', `Deleted certificate ${deleteCert.certNo}.`);
      setDeleteCert(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {docTab === 'id-cards'
              ? 'Official Student ID Cards Generator'
              : docTab === 'certificates'
                ? 'Official Certificates Register'
                : 'Student B-Forms Archive (Staff Only)'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {docTab === 'id-cards'
              ? 'Official Front & Back CR80 ID Cards with institutional watermark, seal, serial code & verification QR.'
              : docTab === 'certificates'
                ? 'Generate, edit, print & verify School Leaving, Character, Bonafide, Merit & Fee Clearance certificates.'
                : 'Scan, enhance, preview, print & download student NADRA B-Forms securely (private to school staff).'}
          </p>
        </div>
        <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 self-start">
          {(
            [
              {id: 'id-cards', label: 'ID Cards'},
              {id: 'certificates', label: 'Certificates'},
              {id: 'b-forms', label: `B-Forms (${bFormCounts.attached})`},
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setDocTab(t.id)}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                docTab === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live QR & Document Verification Bar */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <form onSubmit={handleVerifyLookup} className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A] dark:text-amber-300 shrink-0">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Live QR &amp; Document Verification
          </div>
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={verifyInput}
              onChange={(e) => setVerifyInput(e.target.value)}
              placeholder="Enter Student ID (PF-2026-0001), Cert # (CERT-2026-0001), Staff ID, Receipt #, Challan #, or paste QR text..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={verifying || !verifyInput.trim()}
            className="rounded-lg bg-[#0B1F3A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#13315C] disabled:opacity-50 cursor-pointer shrink-0"
          >
            {verifying ? 'Verifying...' : 'Verify Authentic Record'}
          </button>
        </form>

        {verifyResult && (
          <div
            className={`rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
              verifyResult.verified
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800'
                : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800'
            }`}
          >
            {verifyResult.verified ? (
              <>
                <div className="flex items-center gap-3">
                  {verifyResult.photoDataUrl ? (
                    <StudentAvatar
                      photoDataUrl={verifyResult.photoDataUrl}
                      name={verifyResult.title || 'Record'}
                      size="sm"
                    />
                  ) : (
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                  )}
                  <div>
                    <div className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                      <span>VERIFIED AUTHENTIC · {verifyResult.recordType}</span>
                      <span className="font-mono text-[11px] bg-emerald-700 text-white px-2 py-0.5 rounded">
                        {verifyResult.code}
                      </span>
                    </div>
                    <div className="text-slate-800 dark:text-slate-200 font-semibold mt-0.5">
                      {verifyResult.title} — {verifyResult.subtitle}
                    </div>
                    <div className="text-slate-600 dark:text-slate-400">
                      Status: <strong>{verifyResult.status}</strong> · {verifyResult.details}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setVerifyResult(null)}
                  className="text-slate-500 hover:text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  Dismiss
                </button>
              </>
            ) : (
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-2 text-red-700 dark:text-red-300 font-semibold">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>{verifyResult.error || 'No matching school record found.'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setVerifyResult(null)}
                  className="text-slate-500 text-xs font-semibold cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {docTab === 'id-cards' && (
        <>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-end gap-3 justify-between">
            <div className="flex flex-wrap gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Selection Scope</label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as 'individual' | 'class' | 'all')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold"
                >
                  <option value="individual">Individual Student</option>
                  <option value="class">Class-wise</option>
                  <option value="all">All Active Students</option>
                </select>
              </div>
              {scope === 'class' && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Class</label>
                  <select
                    value={selectedClass}
                    onChange={(e) => setSelectedClass(e.target.value)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold"
                  >
                    {settings.classes.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              )}
              {scope === 'individual' && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Student</label>
                  <select
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold"
                  >
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.className} · {s.studentUid})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">PDF Page Layout</label>
                <select
                  value={layoutMode}
                  onChange={(e) => setLayoutMode(e.target.value as 'a4-grid' | 'card-size')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold"
                >
                  <option value="a4-grid">Multiple Cards Per A4 Page</option>
                  <option value="card-size">Actual Card Size (CR80 85.6×54mm)</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold pb-2">
                <input
                  type="checkbox"
                  checked={includeBack}
                  onChange={(e) => setIncludeBack(e.target.checked)}
                />
                Include Back Side
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowIdDesigner((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5 text-amber-600" />
                {showIdDesigner ? 'Hide Card Designer' : 'CR80 Card Designer'}
              </button>
              <button
                type="button"
                disabled={targetStudents.length === 0}
                onClick={() => setPreviewCards(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13315C] disabled:opacity-50 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print Preview ({targetStudents.length})
              </button>
              <button
                type="button"
                disabled={targetStudents.length === 0}
                onClick={() => void downloadIdCardsPdf(targetStudents, settings, {layout: layoutMode, includeBack})}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download ID Cards PDF
              </button>
              <button
                type="button"
                disabled={targetStudents.length === 0}
                onClick={() =>
                  void triggerPdfShare(() =>
                    downloadIdCardsPdf(targetStudents, settings, {layout: layoutMode, includeBack}),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" /> Share
              </button>
            </div>
          </div>

          {showIdDesigner && (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1F3A] dark:text-amber-300">
                  Official CR80 ID Card Layout Designer
                </h3>
                <button
                  type="button"
                  disabled={savingIdDesign}
                  onClick={() => void handleSaveIdDesign()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> {savingIdDesign ? 'Saving...' : 'Save Design to School Settings'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Header / Border Color</label>
                  <input
                    type="color"
                    value={idDesigner.headerBgHex}
                    onChange={(e) => setIdDesigner({...idDesigner, headerBgHex: e.target.value})}
                    className="w-full h-8 rounded border border-slate-300 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Gold / Accent Bar</label>
                  <input
                    type="color"
                    value={idDesigner.accentHex}
                    onChange={(e) => setIdDesigner({...idDesigner, accentHex: e.target.value})}
                    className="w-full h-8 rounded border border-slate-300 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Font Scale ({idDesigner.fontSizeScale}x)</label>
                  <input
                    type="range"
                    min={0.85}
                    max={1.2}
                    step={0.05}
                    value={idDesigner.fontSizeScale}
                    onChange={(e) => setIdDesigner({...idDesigner, fontSizeScale: Number(e.target.value)})}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Photo Width ({idDesigner.photoWidthMm}mm)</label>
                  <input
                    type="range"
                    min={13}
                    max={20}
                    step={0.5}
                    value={idDesigner.photoWidthMm}
                    onChange={(e) => setIdDesigner({...idDesigner, photoWidthMm: Number(e.target.value)})}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">QR Size ({idDesigner.qrSizeMm}mm)</label>
                  <input
                    type="range"
                    min={10}
                    max={16}
                    step={0.5}
                    value={idDesigner.qrSizeMm}
                    onChange={(e) => setIdDesigner({...idDesigner, qrSizeMm: Number(e.target.value)})}
                    className="w-full"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-4 text-xs">
                {(
                  [
                    ['showFatherName', "Father's Name"],
                    ['showDob', 'Date of Birth'],
                    ['showAdmissionNo', 'Admission #'],
                    ['showPhone', 'Contact Phone'],
                    ['showValidity', 'Valid Thru Badge'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={idDesigner[key]}
                      onChange={(e) => setIdDesigner({...idDesigner, [key]: e.target.checked})}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Live Official Card Preview Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {targetStudents.map((st) => (
              <div
                key={st.id}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    <IdCard className="w-4 h-4 inline mr-1.5 text-amber-600" />
                    {st.name} · <span className="font-mono">{st.studentUid}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadIdCardsPdf([st], settings, {layout: layoutMode, includeBack})}
                    className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Individual PDF
                  </button>
                </div>

                <div className="flex flex-wrap gap-4 justify-center">
                  {/* Official Front Design */}
                  <div
                    className="relative w-[336px] h-[212px] rounded-xl border-2 bg-white text-slate-900 flex flex-col justify-between overflow-hidden shadow-sm"
                    style={{borderColor: idDesigner.headerBgHex}}
                  >
                    <div
                      className="px-2.5 py-1.5 border-b-[3px] flex items-center gap-2"
                      style={{backgroundColor: idDesigner.headerBgHex, borderBottomColor: idDesigner.accentHex}}
                    >
                      <div className="bg-white rounded-full p-0.5 shrink-0">
                        <SchoolLogoImg settings={settings} className="w-7 h-7" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[9.5px] font-bold text-white truncate tracking-tight">
                          {settings.schoolName}
                        </div>
                        <div className="flex items-center justify-between text-[8px] font-bold text-amber-300 mt-0.5">
                          <span>OFFICIAL STUDENT IDENTITY CARD</span>
                          <span>{settings.academicSession}</span>
                        </div>
                      </div>
                    </div>

                    <div className="px-2.5 py-1.5 flex items-center gap-2.5 flex-1">
                      <div className="flex flex-col items-center gap-1 shrink-0">
                        <div className="p-0.5 border-2 border-[#0B1F3A] rounded-md bg-slate-50">
                          <StudentAvatar photoDataUrl={st.photoDataUrl} name={st.name} size="md" />
                        </div>
                        {idDesigner.showValidity && (
                          <span className="bg-emerald-700 text-white text-[7px] font-bold px-1.5 py-0.5 rounded tracking-wide">
                            VALID: {validThru.toUpperCase()}
                          </span>
                        )}
                      </div>

                      <div
                        className="flex-1 min-w-0 leading-tight space-y-0.5"
                        style={{fontSize: `${10 * idDesigner.fontSizeScale}px`}}
                      >
                        <div className="font-bold text-[11.5px] text-[#0B1F3A] truncate uppercase">
                          {st.name}
                        </div>
                        {idDesigner.showFatherName && (
                          <div className="truncate text-slate-700">
                            S/D of: <strong>{st.fatherName}</strong>
                          </div>
                        )}
                        <div className="text-slate-800">
                          Class: <strong>{st.className} ({st.section})</strong> · Roll:{' '}
                          <strong className="font-mono">{st.rollNumber}</strong>
                        </div>
                        <div className="font-mono text-[9.5px] text-[#0B1F3A] font-semibold">
                          ID: {st.studentUid}
                          {idDesigner.showAdmissionNo ? ` · Adm: ${st.admissionNo}` : ''}
                        </div>
                        {(idDesigner.showDob || idDesigner.showPhone) && (
                          <div className="font-mono text-[9px] text-slate-600">
                            {idDesigner.showDob ? `DOB: ${st.dob || 'On Record'}` : ''}
                            {idDesigner.showDob && idDesigner.showPhone ? ' · ' : ''}
                            {idDesigner.showPhone ? `Ph: ${st.fatherMobile}` : ''}
                          </div>
                        )}
                      </div>

                      {qrMap[st.id] && (
                        <div className="flex flex-col items-center shrink-0">
                          <img
                            src={qrMap[st.id]}
                            alt={`QR ${st.studentUid}`}
                            className="w-13 h-13 border border-slate-300 p-0.5 bg-white"
                          />
                          <span className="text-[6.5px] font-bold text-slate-500 mt-0.5 tracking-wider">
                            SCAN TO VERIFY
                          </span>
                        </div>
                      )}
                    </div>

                    <div
                      className="text-white text-[8.5px] px-2.5 py-1 flex items-center justify-between border-t"
                      style={{backgroundColor: idDesigner.headerBgHex, borderTopColor: idDesigner.accentHex}}
                    >
                      <span className="text-amber-300 font-semibold truncate">
                        {settings.campusPhone}
                      </span>
                      <span className="font-semibold">
                        Principal: {settings.principalName}
                      </span>
                    </div>
                  </div>

                  {/* Official Back Design */}
                  {includeBack && (
                    <div className="w-[336px] h-[212px] rounded-xl border-2 border-[#0B1F3A] bg-slate-50 text-slate-900 flex flex-col justify-between overflow-hidden shadow-sm">
                      <div className="bg-[#0B1F3A] text-amber-300 text-[9.5px] font-bold text-center py-1.5 border-b-2 border-amber-500 tracking-wide">
                        OFFICIAL TERMS &amp; EMERGENCY RETURN INFO
                      </div>
                      <div className="px-3 py-2 text-[9.5px] space-y-1 flex-1">
                        <div className="flex items-center justify-between bg-white border border-slate-200 rounded px-2 py-1 font-mono text-[9px]">
                          <span className="font-bold text-[#0B1F3A]">CARD-{st.studentUid}</span>
                          <span className="text-slate-500">Adm #{st.admissionNo}</span>
                        </div>
                        <p className="text-slate-700 leading-snug text-[9px]">
                          {settings.templates.idCardBackInstructions}
                        </p>
                        <div className="font-mono text-[9px]">
                          <strong>Emergency:</strong> {st.emergencyContact || st.fatherMobile}
                        </div>
                        <div className="truncate text-[9px]">
                          <strong>Address:</strong> {st.address || 'Saleem Khel, Mianwali'}
                        </div>
                      </div>
                      <div className="px-3 pb-2 flex items-end justify-between text-[8.5px] text-slate-700 bg-white border-t border-slate-200 pt-1.5">
                        <div className="w-10 h-10 rounded-full border border-dashed border-[#0B1F3A]/60 flex items-center justify-center text-[6.5px] text-center font-bold text-[#0B1F3A]/70 leading-tight">
                          SCHOOL
                          <br />
                          STAMP
                        </div>
                        <div className="text-center text-[8px] text-slate-500 font-mono">
                          Session {settings.academicSession}
                          <br />
                          {settings.campusPhone}
                        </div>
                        <div className="text-right">
                          <div className="border-t border-slate-700 pt-0.5 px-2 font-semibold">
                            Issuing Authority
                          </div>
                          <div className="text-[7.5px] text-slate-500">Principal</div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <PrintPreviewModal
            open={previewCards}
            title={`Official Student ID Cards (${targetStudents.length})`}
            onClose={() => setPreviewCards(false)}
            onDownloadPdf={() => downloadIdCardsPdf(targetStudents, settings, {layout: layoutMode, includeBack})}
          >
            <div className="grid grid-cols-1 gap-4">
              {targetStudents.map((st) => (
                <div
                  key={st.id}
                  className="flex flex-wrap gap-3 justify-center print-avoid-break pb-3 border-b border-dashed"
                >
                  <div className="w-[85.6mm] h-[54mm] border-2 border-[#0B1F3A] rounded-md overflow-hidden flex flex-col justify-between bg-white text-slate-900">
                    <div className="bg-[#0B1F3A] text-white px-2 py-1 border-b-2 border-amber-500 flex items-center gap-1.5">
                      <SchoolLogoImg settings={settings} className="w-6 h-6 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[8.5px] leading-tight truncate">{settings.schoolName}</div>
                        <div className="text-[7px] font-bold text-amber-300">
                          OFFICIAL STUDENT ID CARD · {settings.academicSession}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 px-2 py-1 flex-1 overflow-hidden">
                      <div className="flex flex-col items-center gap-0.5 shrink-0">
                        <StudentAvatar photoDataUrl={st.photoDataUrl} name={st.name} size="md" />
                        <span className="bg-emerald-700 text-white text-[6.5px] font-bold px-1 rounded">
                          {validThru}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0 text-[8.5px] leading-snug">
                        <div className="font-bold text-[10px] text-[#0B1F3A] truncate">{st.name}</div>
                        <div className="truncate">S/D of: {st.fatherName}</div>
                        <div>
                          Class: <strong>{st.className} ({st.section})</strong> · Roll {st.rollNumber}
                        </div>
                        <div className="font-mono text-[8px]">
                          {st.studentUid} · Adm {st.admissionNo}
                        </div>
                        <div className="font-mono text-[7.5px]">Ph: {st.fatherMobile}</div>
                      </div>
                      {qrMap[st.id] && <img src={qrMap[st.id]} alt="QR" className="w-11 h-11 shrink-0" />}
                    </div>
                    <div className="bg-[#0B1F3A] text-white text-[7.5px] px-2 py-0.5 flex justify-between">
                      <span className="text-amber-300">{settings.campusPhone}</span>
                      <span>Principal: {settings.principalName}</span>
                    </div>
                  </div>
                  {includeBack && (
                    <div className="w-[85.6mm] h-[54mm] border-2 border-[#0B1F3A] rounded-md overflow-hidden flex flex-col justify-between text-[8.5px] bg-slate-50">
                      <div className="bg-[#0B1F3A] text-amber-300 text-center font-bold py-1 border-b border-amber-500">
                        EMERGENCY &amp; RETURN INFO · CARD-{st.studentUid}
                      </div>
                      <div className="px-2 py-1 space-y-1 flex-1">
                        <p className="text-[8px] leading-tight">{settings.templates.idCardBackInstructions}</p>
                        <div className="font-mono text-[8px]">
                          Emergency: {st.emergencyContact || st.fatherMobile}
                        </div>
                        <div className="truncate text-[8px]">Address: {st.address || 'Saleem Khel, Mianwali'}</div>
                      </div>
                      <div className="flex justify-between items-end px-2 pb-1.5 pt-1 border-t border-slate-200 bg-white">
                        <span className="text-[7px] border border-dashed border-slate-500 px-1.5 py-0.5">
                          School Stamp
                        </span>
                        <span className="border-t border-slate-600 px-2 text-[7.5px]">Principal Signature</span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </PrintPreviewModal>
        </>
      )}

      {docTab === 'certificates' && (
        <div className="space-y-6">
          <form
            onSubmit={handleIssueCertificate}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-600" /> Issue Official School Certificate
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Student</label>
                <select
                  value={certStudentId}
                  onChange={(e) => setCertStudentId(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.className} · {s.studentUid})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Certificate Type</label>
                <select
                  value={certType}
                  onChange={(e) => setCertType(e.target.value as CertificateType)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {CERT_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Issue Date</label>
                <input
                  type="date"
                  value={certDate}
                  onChange={(e) => setCertDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Certificate Statement / Conduct Details
                </label>
                <input
                  type="text"
                  placeholder="Optional custom citation (e.g., Passed Class 9 with Distinction; all school dues cleared)"
                  value={certDetails}
                  onChange={(e) => setCertDetails(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Issue &amp; Save Certificate
              </button>
            </div>
          </form>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold border-b border-slate-200 dark:border-slate-800">
                    <th className="py-3 px-4">Cert #</th>
                    <th className="py-3 px-3">Student</th>
                    <th className="py-3 px-3">Certificate Type</th>
                    <th className="py-3 px-3">Issue Date</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {certificates.map((c) => {
                    const st = studentMap.get(c.studentId);
                    return (
                      <tr key={c.id}>
                        <td className="py-3 px-4 font-mono text-xs font-semibold">{c.certNo}</td>
                        <td className="py-3 px-3 font-medium">{st?.name || `#${c.studentId}`}</td>
                        <td className="py-3 px-3 text-xs">{c.certType}</td>
                        <td className="py-3 px-3 font-mono text-xs">{c.issueDate}</td>
                        <td className="py-3 px-4">
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              title="Edit Certificate"
                              onClick={() => openEditCert(c)}
                              className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPreviewCert(c)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" /> Print
                            </button>
                            {st && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void downloadCertificatePdf(c, st, settings)}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" /> PDF
                                </button>
                                <button
                                  type="button"
                                  title="Share Certificate PDF"
                                  onClick={() =>
                                    void triggerPdfShare(() => downloadCertificatePdf(c, st, settings))
                                  }
                                  className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-700 cursor-pointer"
                                >
                                  <Share2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setDeleteCert(c)}
                              className="p-1.5 rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {certificates.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        No certificates issued yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Edit Certificate Modal */}
          {editingCert && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
              <form
                onSubmit={handleSaveEditCert}
                className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
              >
                <h3 className="text-base font-bold">Edit Certificate — {editingCert.certNo}</h3>
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Student</label>
                    <select
                      value={editCertStudentId}
                      onChange={(e) => setEditCertStudentId(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    >
                      {students.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.className} · {s.studentUid})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1">Certificate Type</label>
                      <select
                        value={editCertType}
                        onChange={(e) => setEditCertType(e.target.value as CertificateType)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        {CERT_TYPES.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Issue Date</label>
                      <input
                        type="date"
                        value={editCertDate}
                        onChange={(e) => setEditCertDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Conduct / Citation Details</label>
                    <textarea
                      rows={3}
                      value={editCertDetails}
                      onChange={(e) => setEditCertDetails(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingCert(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          )}

          <PrintPreviewModal
            open={Boolean(previewCert)}
            title={previewCert ? `${previewCert.certType} — ${previewCert.certNo}` : ''}
            onClose={() => setPreviewCert(null)}
            onDownloadPdf={
              previewCert && studentMap.get(previewCert.studentId)
                ? () => downloadCertificatePdf(previewCert, studentMap.get(previewCert.studentId)!, settings)
                : undefined
            }
          >
            {previewCert && studentMap.get(previewCert.studentId) && (
              <div className="border-4 border-[#0B1F3A] p-2">
                <div className="border-2 border-amber-500 p-6 space-y-6">
                  <div className="flex items-center gap-4 border-b-2 border-amber-600 pb-4">
                    <SchoolLogoImg settings={settings} className="w-16 h-16" />
                    <div className="flex-1 text-center">
                      <h1 className="text-xl font-bold text-[#0B1F3A]">{settings.schoolName}</h1>
                      <p className="text-xs text-slate-600">{settings.address} · {settings.campusPhone}</p>
                      <div className="mt-2 inline-block bg-[#0B1F3A] text-amber-300 px-5 py-1 text-sm font-bold tracking-wide">
                        {previewCert.certType.toUpperCase()}
                      </div>
                    </div>
                    <StudentAvatar
                      photoDataUrl={studentMap.get(previewCert.studentId)!.photoDataUrl}
                      name={studentMap.get(previewCert.studentId)!.name}
                      size="md"
                    />
                  </div>
                  <div className="flex justify-between text-xs font-mono">
                    <span>Certificate No: <strong>{previewCert.certNo}</strong></span>
                    <span>Date of Issue: <strong>{previewCert.issueDate}</strong></span>
                  </div>
                  <p className="text-sm leading-loose">
                    This is to certify that{' '}
                    <strong>{studentMap.get(previewCert.studentId)!.name}</strong>, Son/Daughter of{' '}
                    <strong>{studentMap.get(previewCert.studentId)!.fatherName}</strong>, bearing Student ID{' '}
                    <strong className="font-mono">{studentMap.get(previewCert.studentId)!.studentUid}</strong> and
                    Admission No.{' '}
                    <strong className="font-mono">{studentMap.get(previewCert.studentId)!.admissionNo}</strong>, is/was a
                    bonafide student of{' '}
                    <strong>
                      {studentMap.get(previewCert.studentId)!.className} (
                      {studentMap.get(previewCert.studentId)!.section})
                    </strong>{' '}
                    during Academic Session {settings.academicSession}. Date of Birth as per school record is{' '}
                    <strong className="font-mono">{studentMap.get(previewCert.studentId)!.dob || 'On Record'}</strong>.{' '}
                    {previewCert.details ||
                      'Their conduct and character remained exemplary during their stay at the school.'}
                  </p>
                  <div className="text-center text-xs text-slate-500 pt-2">
                    {settings.templates.certificateFooter}
                  </div>
                  <div className="pt-10 flex items-end justify-between text-xs">
                    <span className="border-t border-slate-800 px-4 pt-1">Prepared By</span>
                    <span className="w-16 h-16 rounded-full border-2 border-dashed border-[#0B1F3A]/50 flex items-center justify-center text-[9px] text-center font-bold text-[#0B1F3A]/70">
                      OFFICIAL
                      <br />
                      SEAL
                    </span>
                    <span className="border-t border-slate-800 px-4 pt-1">Principal ({settings.principalName})</span>
                  </div>
                </div>
              </div>
            )}
          </PrintPreviewModal>

          <ConfirmModal
            open={Boolean(deleteCert)}
            title="Delete Certificate"
            message={`Delete certificate ${deleteCert?.certNo}?`}
            confirmLabel="Delete"
            onConfirm={handleDeleteCert}
            onCancel={() => setDeleteCert(null)}
          />
        </div>
      )}

      {docTab === 'b-forms' && (
        <div className="space-y-5">
          {/* Private Staff-Only Info + Summary */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <Lock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                B-Form scans are stored compressed under 350 KB and kept strictly private to authenticated staff.
              </span>
            </div>
            <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0">
              <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                Attached: {bFormCounts.attached}
              </span>
              <span className="text-amber-600 font-bold">Missing: {bFormCounts.missing}</span>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={bFormSearch}
                onChange={(e) => setBFormSearch(e.target.value)}
                placeholder="Search student by Name, ID, Roll No, or B-Form #..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <select
              value={bFormClassFilter}
              onChange={(e) => setBFormClassFilter(e.target.value)}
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
              value={bFormStatusFilter}
              onChange={(e) => setBFormStatusFilter(e.target.value as 'all' | 'attached' | 'missing')}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="all">All B-Form Statuses</option>
              <option value="attached">B-Form Attached</option>
              <option value="missing">Missing B-Form</option>
            </select>
          </div>

          {/* Student B-Form Grid */}
          {filteredBFormStudents.length === 0 ? (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 py-12 text-center text-xs text-slate-500">
              No matching students found for this filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredBFormStudents.map((st) => {
                const hasBForm = Boolean(st.bFormDataUrl);
                const isPdf = Boolean(st.bFormDataUrl?.startsWith('data:application/pdf'));
                return (
                  <div
                    key={st.id}
                    className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <StudentAvatar photoDataUrl={st.photoDataUrl} name={st.name} size="sm" />
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                            {st.name}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            S/D of {st.fatherName} · {st.className} ({st.section})
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            ID: {st.studentUid}
                            {st.bFormNumber ? ` · B-Form: ${st.bFormNumber}` : ''}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-bold shrink-0 ${
                          hasBForm
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {st.bFormDataUrl ? `${estimateDataUrlKb(st.bFormDataUrl)} KB` : 'Missing'}
                      </span>
                    </div>

                    {hasBForm && st.bFormDataUrl && (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-2 flex items-center justify-center">
                        {isPdf ? (
                          <div className="flex items-center gap-2 py-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
                            <FileText className="w-5 h-5 text-red-600" />
                            <span>NADRA B-Form PDF Attached</span>
                          </div>
                        ) : (
                          <img
                            src={st.bFormDataUrl}
                            alt={`B-Form of ${st.name}`}
                            referrerPolicy="no-referrer"
                            className="max-h-36 w-auto object-contain rounded"
                          />
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer">
                        <Camera className="w-3.5 h-3.5 text-amber-300" />
                        <span>{hasBForm ? 'Re-Scan Cam' : 'Scan Rear Cam'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={(e) => void handleDirectBFormCameraPick(st, e)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={savingBFormId === st.id}
                        onClick={() => {
                          setBFormScanStudent(st);
                          setBFormScanSeedUrl(st.bFormDataUrl || '');
                        }}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ScanLine className="w-3.5 h-3.5 text-[#0B5ED7]" />
                        <span>{hasBForm ? 'Enhance / Studio' : 'Upload / Studio'}</span>
                      </button>
                      {hasBForm && (
                        <>
                          {!isPdf && (
                            <button
                              type="button"
                              onClick={() => setPreviewBFormStudent(st)}
                              className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Print</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void downloadBFormDocument(st, settings, 'download')}
                            className="min-h-[38px] inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void downloadBFormDocument(st, settings, 'share')}
                            className="min-h-[38px] inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <PrintPreviewModal
            open={Boolean(previewBFormStudent)}
            title={`B-Form Record (Staff Copy) — ${previewBFormStudent?.name || ''}`}
            onClose={() => setPreviewBFormStudent(null)}
            onDownloadPdf={
              previewBFormStudent
                ? () => downloadBFormDocument(previewBFormStudent, settings, 'download')
                : undefined
            }
          >
            {previewBFormStudent && (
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
                    photoDataUrl={previewBFormStudent.photoDataUrl}
                    name={previewBFormStudent.name}
                    size="md"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border border-slate-300 bg-slate-50 p-2.5 text-xs">
                  <div>
                    <span className="text-slate-500">Student:</span>{' '}
                    <strong>{previewBFormStudent.name}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Father:</span>{' '}
                    <strong>{previewBFormStudent.fatherName}</strong>
                  </div>
                  <div className="font-mono">
                    <span className="text-slate-500">ID:</span>{' '}
                    <strong>{previewBFormStudent.studentUid}</strong>
                  </div>
                  <div className="font-mono">
                    <span className="text-slate-500">B-Form #:</span>{' '}
                    <strong>{previewBFormStudent.bFormNumber || 'On Record'}</strong>
                  </div>
                </div>
                {previewBFormStudent.bFormDataUrl &&
                !previewBFormStudent.bFormDataUrl.startsWith('data:application/pdf') ? (
                  <div className="border border-slate-300 rounded-lg p-2 flex justify-center bg-white">
                    <img
                      src={previewBFormStudent.bFormDataUrl}
                      alt={`B-Form of ${previewBFormStudent.name}`}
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

          <BFormScannerModal
            open={Boolean(bFormScanStudent)}
            initialDataUrl={bFormScanSeedUrl}
            studentName={bFormScanStudent?.name}
            onSave={(url) => void handleSaveScannedBForm(url)}
            onClose={() => setBFormScanStudent(null)}
          />
        </div>
      )}
    </div>
  );
};

