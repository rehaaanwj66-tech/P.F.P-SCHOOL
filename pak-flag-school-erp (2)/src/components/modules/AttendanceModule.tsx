import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Html5Qrcode} from 'html5-qrcode';
import {
  BarChart3,
  CalendarDays,
  Camera,
  CameraOff,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  MessageSquare,
  QrCode,
  Save,
  Send,
  Smartphone,
  XCircle,
} from 'lucide-react';
import {apiRequest} from '../../lib/api';
import {exportToExcel} from '../../lib/excel';
import {downloadMonthlyAttendanceMatrixPdf, downloadReportPdf} from '../../lib/pdfEngine';
import type {AttendanceRecord, AttendanceStatus, SchoolSettings, Student} from '../../types/erp';
import {StudentAvatar} from '../common/UIPrimitives';

interface Props {
  settings: SchoolSettings;
  students: Student[];
  attendance: AttendanceRecord[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

const STATUS_OPTIONS: AttendanceStatus[] = ['Present', 'Absent', 'Leave', 'Late', 'Half Day'];

export const AttendanceModule: React.FC<Props> = ({
  settings,
  students,
  attendance,
  onRefresh,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<'register' | 'monthly-matrix' | 'annual' | 'qr' | 'absentee-sms'>('register');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [matrixMonth, setMatrixMonth] = useState(new Date().toISOString().slice(0, 7));
  const [annualYear, setAnnualYear] = useState(String(new Date().getFullYear()));
  const [classFilter, setClassFilter] = useState(settings.classes.find((c) => students.some((s) => s.className === c)) || settings.classes[0]);
  const [sectionFilter, setSectionFilter] = useState('All');
  const [draftStatuses, setDraftStatuses] = useState<Record<number, AttendanceStatus>>({});
  const [draftRemarks, setDraftRemarks] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);

  // Absentee SMS state
  const [smsLang, setSmsLang] = useState<'en' | 'ur'>(settings.language);
  const [selectedAbsentIds, setSelectedAbsentIds] = useState<number[]>([]);
  const [sendingSms, setSendingSms] = useState(false);

  // QR Scanner state
  const [scannerRunning, setScannerRunning] = useState(false);
  const [manualQrInput, setManualQrInput] = useState('');
  const [lastScanned, setLastScanned] = useState<{
    ok: boolean;
    message: string;
    status?: string;
    checkInTime?: string;
    student?: Partial<Student>;
  } | null>(null);
  const qrScannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanTimeRef = useRef<number>(0);

  const activeStudents = useMemo(
    () =>
      students.filter(
        (s) =>
          s.status === 'Active' &&
          (classFilter === 'All' || s.className === classFilter) &&
          (sectionFilter === 'All' || s.section === sectionFilter),
      ),
    [students, classFilter, sectionFilter],
  );

  // Sync saved attendance for selected date into draft
  useEffect(() => {
    const nextStatuses: Record<number, AttendanceStatus> = {};
    const nextRemarks: Record<number, string> = {};
    for (const st of activeStudents) {
      const saved = attendance.find((a) => a.studentId === st.id && a.date === date);
      if (saved) {
        nextStatuses[st.id] = saved.status;
        nextRemarks[st.id] = saved.remarks;
      }
    }
    setDraftStatuses(nextStatuses);
    setDraftRemarks(nextRemarks);
  }, [date, activeStudents, attendance]);

  // Cleanup camera on unmount or tab switch
  useEffect(() => {
    return () => {
      if (qrScannerRef.current) {
        qrScannerRef.current.stop().catch(() => {});
        qrScannerRef.current = null;
      }
    };
  }, []);

  const markAllPresent = () => {
    const updated: Record<number, AttendanceStatus> = {...draftStatuses};
    for (const st of activeStudents) {
      updated[st.id] = 'Present';
    }
    setDraftStatuses(updated);
  };

  const markAllAbsent = () => {
    const updated: Record<number, AttendanceStatus> = {...draftStatuses};
    for (const st of activeStudents) {
      updated[st.id] = 'Absent';
    }
    setDraftStatuses(updated);
  };

  const annualSummaryRows = useMemo(() => {
    const yr = annualYear.trim();
    return activeStudents.map((st) => {
      const recs = attendance.filter((a) => a.studentId === st.id && (!yr || a.date.startsWith(yr)));
      const present = recs.filter((a) => a.status === 'Present').length;
      const absent = recs.filter((a) => a.status === 'Absent').length;
      const leave = recs.filter((a) => a.status === 'Leave').length;
      const late = recs.filter((a) => a.status === 'Late').length;
      const halfDay = recs.filter((a) => a.status === 'Half Day').length;
      const totalMarked = recs.length;
      const effectivePresent = present + late + halfDay;
      const pct = totalMarked > 0 ? Math.round((effectivePresent / totalMarked) * 100) : 0;
      return {st, present, absent, leave, late, halfDay, totalMarked, pct};
    });
  }, [activeStudents, attendance, annualYear]);

  const handleSaveRegister = async () => {
    const records = activeStudents
      .filter((st) => draftStatuses[st.id])
      .map((st) => ({
        studentId: st.id,
        status: draftStatuses[st.id],
        remarks: draftRemarks[st.id] || '',
      }));
    if (records.length === 0) {
      onToast('error', 'Please mark at least one student before saving.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/attendance', {
        method: 'POST',
        body: JSON.stringify({date, records}),
      });
      onToast('success', `Saved attendance for ${records.length} students on ${date}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const absentStudentsToday = useMemo(() => {
    const absentIds = new Set(
      attendance.filter((a) => a.date === date && a.status === 'Absent').map((a) => a.studentId),
    );
    // Also include unsaved draft Absent markings
    for (const [idStr, st] of Object.entries(draftStatuses)) {
      if (st === 'Absent') absentIds.add(Number(idStr));
    }
    return students.filter((s) => absentIds.has(s.id));
  }, [attendance, draftStatuses, date, students]);

  const buildAbsentMessage = (st: Student) => {
    const template =
      smsLang === 'ur' ? settings.smsTemplates.absentUr : settings.smsTemplates.absentEn;
    return template
      .replace(/\{studentName\}/g, st.name)
      .replace(/\{className\}/g, st.className)
      .replace(/\{section\}/g, st.section)
      .replace(/\{date\}/g, date);
  };

  const handleSendSmsLogs = async (targets: Student[], channel: 'SMS' | 'WhatsApp') => {
    if (targets.length === 0) {
      onToast('error', 'Select at least one absent student.');
      return;
    }
    setSendingSms(true);
    try {
      const res = await apiRequest<{hasGateway: boolean; sentViaGateway: number; count: number}>('/api/sms', {
        method: 'POST',
        body: JSON.stringify({
          recipients: targets.map((st) => ({
            name: st.fatherName,
            phone: channel === 'WhatsApp' ? st.whatsappNumber || st.fatherMobile : st.fatherMobile,
            message: buildAbsentMessage(st),
            channel,
            studentId: st.id,
          })),
        }),
      });
      if (channel === 'SMS' && res.hasGateway) {
        onToast('success', `Dispatched ${res.sentViaGateway}/${res.count} SMS via configured gateway.`);
      } else if (targets.length === 1) {
        const st = targets[0];
        const msg = encodeURIComponent(buildAbsentMessage(st));
        const phone = (channel === 'WhatsApp' ? st.whatsappNumber || st.fatherMobile : st.fatherMobile).replace(/[^\d+]/g, '');
        if (channel === 'WhatsApp') {
          window.location.href = `https://wa.me/${phone.replace('+', '')}?text=${msg}`;
        } else {
          window.location.href = `sms:${phone}?body=${msg}`;
        }
        onToast('info', `Prepared ${channel} message for ${st.name}'s parent and logged in history.`);
      } else {
        onToast(
          'info',
          `Logged ${res.count} ${channel} messages. Configure an SMS Gateway in Settings for automatic bulk dispatch, or click individual rows to open device SMS/WhatsApp.`,
        );
      }
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSendingSms(false);
    }
  };

  const processQrPayload = async (qrValue: string) => {
    if (!qrValue.trim()) return;
    try {
      const res = await apiRequest<{
        ok: boolean;
        status: string;
        checkInTime: string;
        student: Partial<Student>;
      }>('/api/attendance/qr', {
        method: 'POST',
        body: JSON.stringify({qrValue: qrValue.trim(), date}),
      });
      setLastScanned({
        ok: true,
        message: `Marked ${res.status} at ${res.checkInTime}`,
        status: res.status,
        checkInTime: res.checkInTime,
        student: res.student,
      });
      onToast('success', `${res.student.name} marked ${res.status} via QR!`);
      await onRefresh();
    } catch (err) {
      setLastScanned({
        ok: false,
        message: (err as Error).message,
      });
      onToast('error', (err as Error).message);
    }
  };

  const startQrCamera = async () => {
    try {
      const scanner = new Html5Qrcode('qr-reader-viewport');
      qrScannerRef.current = scanner;
      setScannerRunning(true);
      await scanner.start(
        {facingMode: 'environment'},
        {fps: 8, qrbox: {width: 240, height: 240}},
        (decodedText) => {
          const now = Date.now();
          if (now - lastScanTimeRef.current < 2500) return;
          lastScanTimeRef.current = now;
          void processQrPayload(decodedText);
        },
        () => {
          // ignore per-frame scan miss
        },
      );
    } catch (err) {
      setScannerRunning(false);
      onToast('error', `Camera unavailable: ${(err as Error).message}. Use Manual QR/Student ID input below.`);
    }
  };

  const stopQrCamera = async () => {
    if (qrScannerRef.current) {
      await qrScannerRef.current.stop().catch(() => {});
      qrScannerRef.current = null;
    }
    setScannerRunning(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Attendance &amp; QR Scanner</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Class register, instant absentee parent alerts, and camera QR ID-card attendance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => {
              void stopQrCamera();
              setActiveTab('register');
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              activeTab === 'register'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Daily Register
          </button>
          <button
            type="button"
            onClick={() => {
              void stopQrCamera();
              setActiveTab('monthly-matrix');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              activeTab === 'monthly-matrix'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5 text-[#0B1F3A] dark:text-amber-400" />
            Monthly Register 1–31
          </button>
          <button
            type="button"
            onClick={() => {
              void stopQrCamera();
              setActiveTab('annual');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              activeTab === 'annual'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 text-emerald-600" />
            Annual Report
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('qr')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              activeTab === 'qr'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <QrCode className="w-3.5 h-3.5 text-amber-600" />
            QR Scanner
          </button>
          <button
            type="button"
            onClick={() => {
              void stopQrCamera();
              setActiveTab('absentee-sms');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              activeTab === 'absentee-sms'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 text-red-600" />
            Absent Alerts ({absentStudentsToday.length})
          </button>
        </div>
      </div>

      {/* Filters Row */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center gap-3">
        {activeTab === 'monthly-matrix' ? (
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Register Month</label>
            <input
              type="month"
              value={matrixMonth}
              onChange={(e) => setMatrixMonth(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-mono"
            />
          </div>
        ) : activeTab === 'annual' ? (
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Academic Year</label>
            <input
              type="number"
              min={2020}
              max={2099}
              value={annualYear}
              onChange={(e) => setAnnualYear(e.target.value)}
              className="w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-mono"
            />
          </div>
        ) : (
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-mono"
            />
          </div>
        )}
        {(activeTab === 'register' || activeTab === 'monthly-matrix' || activeTab === 'annual') && (
          <>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Class</label>
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm"
              >
                <option value="All">All Classes</option>
                {settings.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Section</label>
              <select
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm"
              >
                <option value="All">All Sections</option>
                {settings.sections.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            {activeTab === 'register' ? (
              <div className="ml-auto flex flex-wrap gap-2 pt-4 sm:pt-0">
                <button
                  type="button"
                  onClick={markAllPresent}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Mark All Present
                </button>
                <button
                  type="button"
                  onClick={markAllAbsent}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-600 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" /> Mark All Absent
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveRegister}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Attendance'}
                </button>
              </div>
            ) : activeTab === 'annual' ? (
              <div className="ml-auto flex flex-wrap gap-2 pt-4 sm:pt-0">
                <button
                  type="button"
                  disabled={annualSummaryRows.length === 0}
                  onClick={() => {
                    exportToExcel(
                      `PakFlag_Annual_Attendance_${classFilter}_${annualYear}.xlsx`,
                      'Annual Report',
                      annualSummaryRows.map((r) => ({
                        'Roll #': r.st.rollNumber,
                        Student: r.st.name,
                        Class: `${r.st.className} (${r.st.section})`,
                        Present: r.present,
                        Absent: r.absent,
                        Leave: r.leave,
                        Late: r.late,
                        'Half Day': r.halfDay,
                        'Total Marked': r.totalMarked,
                        'Attendance %': `${r.pct}%`,
                      })),
                    );
                    onToast('success', `Exported ${annualYear} Annual Attendance Report to Excel.`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Export Excel
                </button>
                <button
                  type="button"
                  disabled={annualSummaryRows.length === 0}
                  onClick={() =>
                    downloadReportPdf(
                      'Annual Student Attendance Report',
                      `Year: ${annualYear} · Class: ${classFilter} (${sectionFilter})`,
                      ['Roll #', 'Student', 'Class', 'Present', 'Absent', 'Leave', 'Late', 'Half Day', 'Total', '%'],
                      annualSummaryRows.map((r) => [
                        r.st.rollNumber,
                        r.st.name,
                        `${r.st.className} (${r.st.section})`,
                        r.present,
                        r.absent,
                        r.leave,
                        r.late,
                        r.halfDay,
                        r.totalMarked,
                        `${r.pct}%`,
                      ]),
                      settings,
                      [`Students: ${annualSummaryRows.length}`, `Year: ${annualYear}`],
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" /> Export PDF
                </button>
              </div>
            ) : (
              <div className="ml-auto flex flex-wrap gap-2 pt-4 sm:pt-0">
                <button
                  type="button"
                  disabled={activeStudents.length === 0}
                  onClick={() => {
                    const [mY, mM] = matrixMonth.split('-').map(Number);
                    const days = mY && mM ? new Date(mY, mM, 0).getDate() : 30;
                    const rows = activeStudents.map((st) => {
                      let pCount = 0;
                      let aCount = 0;
                      let lCount = 0;
                      const obj: Record<string, string | number> = {
                        'Roll #': st.rollNumber,
                        Student: st.name,
                        Class: `${st.className} (${st.section})`,
                      };
                      for (let d = 1; d <= days; d++) {
                        const ds = `${matrixMonth}-${String(d).padStart(2, '0')}`;
                        const rec = attendance.find((a) => a.studentId === st.id && a.date === ds);
                        let code = '-';
                        if (rec) {
                          if (rec.status === 'Present') {
                            code = 'P';
                            pCount += 1;
                          } else if (rec.status === 'Late') {
                            code = 'Lt';
                            pCount += 1;
                          } else if (rec.status === 'Half Day') {
                            code = 'H';
                            pCount += 1;
                          } else if (rec.status === 'Absent') {
                            code = 'A';
                            aCount += 1;
                          } else if (rec.status === 'Leave') {
                            code = 'L';
                            lCount += 1;
                          }
                        }
                        obj[String(d)] = code;
                      }
                      const total = pCount + aCount + lCount;
                      obj.Present = pCount;
                      obj.Absent = aCount;
                      obj.Leave = lCount;
                      obj['%'] = total > 0 ? `${Math.round((pCount / total) * 100)}%` : '-';
                      return obj;
                    });
                    exportToExcel(`PakFlag_Attendance_${classFilter}_${matrixMonth}.xlsx`, 'Monthly Register', rows);
                    onToast('success', `Exported Monthly Register (${matrixMonth}) to Excel.`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Export Excel
                </button>
                <button
                  type="button"
                  disabled={activeStudents.length === 0}
                  onClick={() => {
                    const [mY, mM] = matrixMonth.split('-').map(Number);
                    const days = mY && mM ? new Date(mY, mM, 0).getDate() : 30;
                    void downloadMonthlyAttendanceMatrixPdf(
                      classFilter,
                      matrixMonth,
                      days,
                      activeStudents,
                      attendance,
                      settings,
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" /> Matrix PDF
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {activeTab === 'monthly-matrix' && (() => {
        const [mYear, mNum] = matrixMonth.split('-').map(Number);
        const daysInMonth = mYear && mNum ? new Date(mYear, mNum, 0).getDate() : 30;
        const dayNumbers = Array.from({length: daysInMonth}, (_, idx) => idx + 1);
        return (
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800 dark:text-slate-200">
                Monthly Register — {classFilter} ({matrixMonth}) · {activeStudents.length} Students
              </span>
              <div className="flex flex-wrap gap-3 text-[11px] font-semibold">
                <span className="text-emerald-700 dark:text-emerald-400">P: Present</span>
                <span className="text-red-600 dark:text-red-400">A: Absent</span>
                <span className="text-amber-600">L: Leave</span>
                <span className="text-sky-600">Lt: Late</span>
                <span className="text-purple-600">H: Half Day</span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 text-left font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2.5 px-3 sticky left-0 bg-slate-50 dark:bg-slate-800 z-10">Roll</th>
                    <th className="py-2.5 px-3 min-w-[150px]">Student Name</th>
                    {dayNumbers.map((d) => (
                      <th key={d} className="py-2.5 px-1.5 text-center font-mono min-w-[26px]">
                        {d}
                      </th>
                    ))}
                    <th className="py-2.5 px-2 text-center text-emerald-700 dark:text-emerald-400">P</th>
                    <th className="py-2.5 px-2 text-center text-red-600 dark:text-red-400">A</th>
                    <th className="py-2.5 px-2 text-center text-amber-600">L</th>
                    <th className="py-2.5 px-3 text-right">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeStudents.length === 0 ? (
                    <tr>
                      <td colSpan={dayNumbers.length + 6} className="py-10 text-center text-slate-500">
                        No active students in this class/section.
                      </td>
                    </tr>
                  ) : (
                    activeStudents.map((st) => {
                      let pCount = 0;
                      let aCount = 0;
                      let lCount = 0;
                      const cells = dayNumbers.map((d) => {
                        const dateStr = `${matrixMonth}-${String(d).padStart(2, '0')}`;
                        const rec = attendance.find((a) => a.studentId === st.id && a.date === dateStr);
                        let code = '-';
                        let cls = 'text-slate-300 dark:text-slate-700';
                        if (rec) {
                          if (rec.status === 'Present') {
                            code = 'P';
                            cls = 'text-emerald-700 dark:text-emerald-400 font-bold bg-emerald-50/70 dark:bg-emerald-950/30';
                            pCount += 1;
                          } else if (rec.status === 'Late') {
                            code = 'Lt';
                            cls = 'text-sky-700 dark:text-sky-400 font-bold bg-sky-50/70 dark:bg-sky-950/30';
                            pCount += 1;
                          } else if (rec.status === 'Half Day') {
                            code = 'H';
                            cls = 'text-purple-700 dark:text-purple-400 font-bold';
                            pCount += 1;
                          } else if (rec.status === 'Absent') {
                            code = 'A';
                            cls = 'text-red-600 dark:text-red-400 font-bold bg-red-50/70 dark:bg-red-950/30';
                            aCount += 1;
                          } else if (rec.status === 'Leave') {
                            code = 'L';
                            cls = 'text-amber-600 font-bold bg-amber-50/70 dark:bg-amber-950/30';
                            lCount += 1;
                          }
                        }
                        return (
                          <td key={d} className={`py-2 px-1 text-center font-mono text-[11px] ${cls}`}>
                            {code}
                          </td>
                        );
                      });
                      const marked = pCount + aCount + lCount;
                      const pct = marked > 0 ? `${Math.round((pCount / marked) * 100)}%` : '-';
                      return (
                        <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-3 font-mono font-bold sticky left-0 bg-white dark:bg-slate-900 z-10">
                            {st.rollNumber}
                          </td>
                          <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">
                            {st.name}
                          </td>
                          {cells}
                          <td className="py-2 px-2 text-center font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            {pCount}
                          </td>
                          <td className="py-2 px-2 text-center font-mono font-bold text-red-600 dark:text-red-400">
                            {aCount}
                          </td>
                          <td className="py-2 px-2 text-center font-mono font-bold text-amber-600">
                            {lCount}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold">
                            {pct}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {activeTab === 'annual' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-200">
              Annual Attendance Summary — {annualYear} · {classFilter} ({sectionFilter}) · {annualSummaryRows.length} Students
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-left font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2.5 px-3">Roll #</th>
                  <th className="py-2.5 px-3">Student</th>
                  <th className="py-2.5 px-3">Class</th>
                  <th className="py-2.5 px-2 text-center text-emerald-700 dark:text-emerald-400">Present</th>
                  <th className="py-2.5 px-2 text-center text-red-600 dark:text-red-400">Absent</th>
                  <th className="py-2.5 px-2 text-center text-amber-600">Leave</th>
                  <th className="py-2.5 px-2 text-center text-sky-600">Late</th>
                  <th className="py-2.5 px-2 text-center text-purple-600">Half Day</th>
                  <th className="py-2.5 px-2 text-center">Total Marked</th>
                  <th className="py-2.5 px-3 text-right">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {annualSummaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-slate-500">
                      No active students in this class/section.
                    </td>
                  </tr>
                ) : (
                  annualSummaryRows.map((r) => (
                    <tr key={r.st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 font-mono font-bold">{r.st.rollNumber}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">{r.st.name}</td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {r.st.className} ({r.st.section})
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {r.present}
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-red-600 dark:text-red-400">
                        {r.absent}
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-amber-600">{r.leave}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-sky-600">{r.late}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-purple-600">{r.halfDay}</td>
                      <td className="py-2.5 px-2 text-center font-mono">{r.totalMarked}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold">
                        {r.totalMarked > 0 ? `${r.pct}%` : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'register' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-3 px-4">Roll #</th>
                  <th className="py-3 px-3">Student</th>
                  <th className="py-3 px-3">Attendance Status</th>
                  <th className="py-3 px-3">Remarks</th>
                  <th className="py-3 px-4 text-right">Quick Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeStudents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      No active students in this class/section.
                    </td>
                  </tr>
                ) : (
                  activeStudents.map((st) => {
                    const currentStatus = draftStatuses[st.id];
                    return (
                      <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono text-xs font-bold">{st.rollNumber}</td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            <StudentAvatar photoDataUrl={st.photoDataUrl} name={st.name} size="sm" />
                            <div>
                              <div className="font-semibold text-slate-900 dark:text-white">{st.name}</div>
                              <div className="text-xs text-slate-500">
                                {st.className} ({st.section}) · {st.fatherMobile}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap gap-1.5">
                            {STATUS_OPTIONS.map((opt) => {
                              const active = currentStatus === opt;
                              const colorClass = active
                                ? opt === 'Present'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : opt === 'Absent'
                                    ? 'bg-red-600 text-white border-red-600'
                                    : 'bg-amber-600 text-white border-amber-600'
                                : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50';
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    setDraftStatuses((prev) => ({...prev, [st.id]: opt}))
                                  }
                                  className={`px-2.5 py-1 rounded-md border text-xs font-semibold cursor-pointer ${colorClass}`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="text"
                            placeholder="Optional note"
                            value={draftRemarks[st.id] || ''}
                            onChange={(e) =>
                              setDraftRemarks((prev) => ({...prev, [st.id]: e.target.value}))
                            }
                            className="w-full min-w-[130px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                          />
                        </td>
                        <td className="py-3 px-4 text-right">
                          {currentStatus === 'Absent' ? (
                            <button
                              type="button"
                              onClick={() => setActiveTab('absentee-sms')}
                              className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                            >
                              <Send className="w-3 h-3" /> Notify Parent
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'qr' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Camera QR ID-Card Scanner
              </h3>
              {scannerRunning ? (
                <button
                  type="button"
                  onClick={stopQrCamera}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                >
                  <CameraOff className="w-3.5 h-3.5" /> Stop Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startQrCamera}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                >
                  <Camera className="w-4 h-4" /> Start Camera Scanner
                </button>
              )}
            </div>

            <div
              id="qr-reader-viewport"
              className="w-full min-h-[260px] rounded-xl bg-slate-950 flex items-center justify-center text-xs text-slate-400 overflow-hidden"
            >
              {!scannerRunning && 'Click "Start Camera Scanner" to scan Student ID card QR codes.'}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void processQrPayload(manualQrInput);
                setManualQrInput('');
              }}
              className="pt-2 border-t border-slate-100 dark:border-slate-800"
            >
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                USB Barcode Scanner / Manual Student ID Entry (e.g. PF-2026-0001)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualQrInput}
                  onChange={(e) => setManualQrInput(e.target.value)}
                  placeholder="Scan or type Student ID (PF-2026-0001)..."
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
                >
                  Check In
                </button>
              </div>
            </form>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Scan Result &amp; Rules</h3>
            <p className="text-xs text-slate-500">
              Arrivals after <span className="font-mono font-semibold">{settings.lateAfterTime}</span> are
              automatically flagged as <strong>Late</strong>. Duplicate scans for the same student on {date} are blocked.
            </p>
            {lastScanned ? (
              <div
                className={`rounded-xl border p-4 ${
                  lastScanned.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800'
                    : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800'
                }`}
              >
                {lastScanned.student && (
                  <div className="flex items-center gap-3 mb-3">
                    <StudentAvatar
                      photoDataUrl={lastScanned.student.photoDataUrl}
                      name={lastScanned.student.name || 'Student'}
                      size="md"
                    />
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {lastScanned.student.name}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300">
                        {lastScanned.student.className} ({lastScanned.student.section}) · Roll{' '}
                        {lastScanned.student.rollNumber} · {lastScanned.student.studentUid}
                      </div>
                    </div>
                  </div>
                )}
                <div
                  className={`text-sm font-semibold ${
                    lastScanned.ok
                      ? 'text-emerald-800 dark:text-emerald-300'
                      : 'text-red-800 dark:text-red-300'
                  }`}
                >
                  {lastScanned.message}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
                Waiting for QR scan...
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'absentee-sms' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Absentee Parent Notification ({absentStudentsToday.length} Absent on {date})
              </h3>
              <p className="text-xs text-slate-500">
                {settings.smsGatewayUrl
                  ? `Connected SMS Gateway: ${settings.smsGatewayUrl}`
                  : 'No external SMS gateway configured — click Send SMS to open your phone SMS app with the personalized message ready, or send via WhatsApp.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setSmsLang('en')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    smsLang === 'en' ? 'bg-white dark:bg-slate-900 shadow-xs' : ''
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setSmsLang('ur')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    smsLang === 'ur' ? 'bg-white dark:bg-slate-900 shadow-xs' : ''
                  }`}
                >
                  اردو
                </button>
              </div>
              <button
                type="button"
                disabled={sendingSms || absentStudentsToday.length === 0}
                onClick={() => handleSendSmsLogs(absentStudentsToday, 'SMS')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Send to All Absent ({absentStudentsToday.length})
              </button>
            </div>
          </div>

          {absentStudentsToday.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No students marked Absent for {date}.
            </div>
          ) : (
            <div className="space-y-3">
              {absentStudentsToday.map((st) => {
                const msg = buildAbsentMessage(st);
                const checked = selectedAbsentIds.includes(st.id);
                return (
                  <div
                    key={st.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3 flex-1">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedAbsentIds((prev) =>
                            e.target.checked ? [...prev, st.id] : prev.filter((id) => id !== st.id),
                          )
                        }
                        className="mt-1 rounded border-slate-300"
                      />
                      <div className="flex-1">
                        <div className="font-semibold text-sm text-slate-900 dark:text-white">
                          {st.name} · {st.className} ({st.section}) · Parent: {st.fatherName} ({st.fatherMobile})
                        </div>
                        <p
                          className={`mt-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-md ${
                            smsLang === 'ur' ? 'font-urdu text-right text-sm' : ''
                          }`}
                        >
                          {msg}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSendSmsLogs([st], 'SMS')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
                      >
                        <Smartphone className="w-3.5 h-3.5" /> Send SMS
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSendSmsLogs([st], 'WhatsApp')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" /> WhatsApp
                      </button>
                    </div>
                  </div>
                );
              })}

              {selectedAbsentIds.length > 0 && (
                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleSendSmsLogs(
                        absentStudentsToday.filter((s) => selectedAbsentIds.includes(s.id)),
                        'SMS',
                      )
                    }
                    className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                  >
                    Send Selected ({selectedAbsentIds.length})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
