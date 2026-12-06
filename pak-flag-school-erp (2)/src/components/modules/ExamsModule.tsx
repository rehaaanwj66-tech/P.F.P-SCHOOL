import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  Calendar,
  Download,
  Edit3,
  FileText,
  Palette,
  Plus,
  Printer,
  Save,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import {apiRequest} from '../../lib/api';
import {computeExamResultsForClass, evaluateGrade, ordinalSuffix} from '../../lib/grades';
import {
  downloadExamDateSheetPdf,
  downloadResultCardsPdf,
  downloadRollNumberSlipsPdf,
  triggerPdfShare,
} from '../../lib/pdfEngine';
import type {
  AttendanceRecord,
  Exam,
  ExamMark,
  ExamTimetableItem,
  ResultCardDesignConfig,
  SchoolSettings,
  Student,
} from '../../types/erp';
import {
  ConfirmModal,
  PrintPreviewModal,
  SchoolLogoImg,
  StudentAvatar,
} from '../common/UIPrimitives';

function getDayShort(isoDate: string): string {
  if (!isoDate) return '-';
  const dt = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return '-';
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()];
}

const DEFAULT_RESULT_DESIGN: ResultCardDesignConfig = {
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
  logoSizeMm: 20,
  photoWidthMm: 22,
};

interface Props {
  activeView: 'examinations' | 'marks-entry' | 'result-cards' | 'roll-number-slips';
  settings: SchoolSettings;
  students: Student[];
  exams: Exam[];
  examMarks: ExamMark[];
  attendance: AttendanceRecord[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const ExamsModule: React.FC<Props> = ({
  activeView,
  settings,
  students,
  exams,
  examMarks,
  attendance,
  onRefresh,
  onToast,
}) => {
  const [selectedExamId, setSelectedExamId] = useState<number>(exams[0]?.id || 0);
  const currentExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) || exams[0] || null,
    [exams, selectedExamId],
  );

  // Create / Edit Exam + Timetable Editor
  const [showExamModal, setShowExamModal] = useState(false);
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [exName, setExName] = useState('Annual Examination 2027');
  const [exClass, setExClass] = useState(settings.classes[11] || settings.classes[0] || 'Class 9');
  const [exSection, setExSection] = useState('All');
  const [exStart, setExStart] = useState('2027-02-15');
  const [exEnd, setExEnd] = useState('2027-02-26');
  const [exTimings, setExTimings] = useState('09:00 AM - 12:00 PM');
  const [exTotalDefault, setExTotalDefault] = useState(100);
  const [exNotes, setExNotes] = useState('');
  const [exTimetable, setExTimetable] = useState<ExamTimetableItem[]>([]);
  const [deleteExamTarget, setDeleteExamTarget] = useState<Exam | null>(null);

  // Marks Entry state
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [marksDraft, setMarksDraft] = useState<Record<number, number>>({});
  const [remarksDraft, setRemarksDraft] = useState<Record<number, string>>({});
  const [savingMarks, setSavingMarks] = useState(false);
  const [customSubjectInput, setCustomSubjectInput] = useState('');

  // Result Cards state
  const [remarksMap, setRemarksMap] = useState<
    Record<
      number,
      {teacherRemarks?: string; principalRemarks?: string; strengths?: string; improvements?: string}
    >
  >({});
  const [previewResultStudents, setPreviewResultStudents] = useState<Student[] | null>(null);
  const [showResultDesigner, setShowResultDesigner] = useState(false);
  const [resultDesigner, setResultDesigner] = useState<ResultCardDesignConfig>({
    ...DEFAULT_RESULT_DESIGN,
    ...(settings.templates.resultCardConfig || {}),
  });
  const [savingResultDesign, setSavingResultDesign] = useState(false);
  const [missingMarksGuard, setMissingMarksGuard] = useState<{
    targets: Student[];
    action: 'preview' | 'pdf';
    missingSummary: string;
  } | null>(null);

  // Roll Number Slips state
  const [slipSearch, setSlipSearch] = useState('');
  const [slipScope, setSlipScope] = useState<'class' | 'selected' | 'all'>('class');
  const [selectedSlipIds, setSelectedSlipIds] = useState<number[]>([]);
  const [slipsPerPage, setSlipsPerPage] = useState<1 | 2>(2);
  const [previewSlipsStudents, setPreviewSlipsStudents] = useState<Student[] | null>(null);

  const enrolledForCurrentExam = useMemo(() => {
    if (!currentExam) return [];
    return students.filter(
      (s) =>
        s.status === 'Active' &&
        s.className === currentExam.className &&
        (currentExam.section === 'All' || s.section === currentExam.section),
    );
  }, [students, currentExam]);

  const activeSubject = useMemo(() => {
    if (!currentExam) return '';
    if (selectedSubject && currentExam.timetable.some((t) => t.subject === selectedSubject)) {
      return selectedSubject;
    }
    return currentExam.timetable[0]?.subject || settings.subjects[0] || 'English';
  }, [currentExam, selectedSubject, settings.subjects]);

  const activeSubjectMax = useMemo(() => {
    return (
      currentExam?.timetable.find((t) => t.subject === activeSubject)?.totalMarks ||
      currentExam?.totalMarksDefault ||
      100
    );
  }, [currentExam, activeSubject]);

  const openExamEditor = (ex?: Exam) => {
    if (ex) {
      setEditingExam(ex);
      setExName(ex.name);
      setExClass(ex.className);
      setExSection(ex.section);
      setExStart(ex.startDate);
      setExEnd(ex.endDate);
      setExTimings(ex.timings);
      setExTotalDefault(ex.totalMarksDefault);
      setExNotes(ex.notes || '');
      setExTimetable(ex.timetable.length > 0 ? [...ex.timetable] : []);
    } else {
      setEditingExam(null);
      setExName('');
      setExClass(settings.classes[11] || settings.classes[0] || 'Class 9');
      setExSection('All');
      setExStart(new Date().toISOString().slice(0, 10));
      setExEnd(new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10));
      setExTimings('09:00 AM - 12:00 PM');
      setExTotalDefault(100);
      setExNotes('');
      setExTimetable([
        {
          subject: settings.subjects[0] || 'English',
          examDate: new Date().toISOString().slice(0, 10),
          startTime: '09:00',
          endTime: '12:00',
          totalMarks: 100,
        },
      ]);
    }
    setShowExamModal(true);
  };

  const moveTimetableRow = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= exTimetable.length) return;
    const copy = [...exTimetable];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    setExTimetable(copy);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exName.trim()) {
      onToast('error', 'Examination name is required.');
      return;
    }
    const payload = {
      name: exName.trim(),
      academicSession: settings.academicSession,
      className: exClass,
      section: exSection,
      startDate: exStart,
      endDate: exEnd,
      timings: exTimings,
      totalMarksDefault: exTotalDefault,
      notes: exNotes.trim(),
      timetable: exTimetable.filter((t) => t.subject.trim()),
    };
    try {
      if (editingExam) {
        await apiRequest(`/api/exams/${editingExam.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('success', `Updated examination "${exName}" and its date sheet.`);
      } else {
        const res = await apiRequest<{id: number}>('/api/exams', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSelectedExamId(res.id);
        onToast('success', `Created examination "${exName}".`);
      }
      setShowExamModal(false);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleDeleteExam = async () => {
    if (!deleteExamTarget) return;
    try {
      await apiRequest(`/api/exams/${deleteExamTarget.id}`, {method: 'DELETE'});
      onToast('success', `Deleted examination "${deleteExamTarget.name}".`);
      setDeleteExamTarget(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const autoPopulateTimetable = () => {
    const startMs = Date.parse(exStart || new Date().toISOString().slice(0, 10));
    const baseDate = Number.isNaN(startMs) ? new Date() : new Date(startMs);
    const list = settings.subjects.length > 0 ? settings.subjects : ['English', 'Urdu', 'Mathematics'];
    let dayOffset = 0;
    const generated: ExamTimetableItem[] = list.map((sub) => {
      const d = new Date(baseDate.getTime() + dayOffset * 86400000);
      if (d.getDay() === 0) {
        dayOffset += 1;
        d.setTime(baseDate.getTime() + dayOffset * 86400000);
      }
      dayOffset += 1;
      return {
        subject: sub,
        examDate: d.toISOString().slice(0, 10),
        startTime: '09:00',
        endTime: '12:00',
        totalMarks: exTotalDefault || 100,
      };
    });
    setExTimetable(generated);
    onToast('info', `Auto-populated ${generated.length} subjects (skipping Sundays).`);
  };

  const handleSaveMarks = async () => {
    if (!currentExam || !activeSubject) return;
    const entries = enrolledForCurrentExam.map((st) => {
      const existing = examMarks.find(
        (m) => m.examId === currentExam.id && m.studentId === st.id && m.subject === activeSubject,
      );
      const val =
        marksDraft[st.id] !== undefined ? marksDraft[st.id] : existing?.obtainedMarks ?? 0;
      const rem =
        remarksDraft[st.id] !== undefined ? remarksDraft[st.id] : existing?.remarks ?? '';
      return {
        studentId: st.id,
        subject: activeSubject,
        totalMarks: activeSubjectMax,
        obtainedMarks: val,
        remarks: rem,
      };
    });
    setSavingMarks(true);
    try {
      await apiRequest('/api/exam-marks', {
        method: 'POST',
        body: JSON.stringify({examId: currentExam.id, entries}),
      });
      onToast('success', `Saved ${activeSubject} marks for ${entries.length} students.`);
      setMarksDraft({});
      setRemarksDraft({});
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingMarks(false);
    }
  };

  const resultSummaries = useMemo(() => {
    if (!currentExam) return [];
    return computeExamResultsForClass(
      enrolledForCurrentExam,
      currentExam,
      examMarks,
      settings.gradingRules,
      settings.passingPercentage,
    );
  }, [currentExam, enrolledForCurrentExam, examMarks, settings.gradingRules, settings.passingPercentage]);

  const executeResultAction = async (targets: Student[], action: 'preview' | 'pdf') => {
    if (!currentExam) return;
    if (action === 'preview') {
      setPreviewResultStudents(targets);
    } else {
      await downloadResultCardsPdf(targets, currentExam, examMarks, attendance, settings, remarksMap);
      onToast('success', `Generated Result Card(s) PDF for ${targets.length} student(s).`);
    }
  };

  const triggerResultWithMissingGuard = (targets: Student[], action: 'preview' | 'pdf') => {
    if (!currentExam || targets.length === 0) return;
    const incomplete = resultSummaries.filter(
      (r) => targets.some((t) => t.id === r.student.id) && r.missingSubjects.length > 0,
    );
    if (incomplete.length > 0) {
      const sample = incomplete
        .slice(0, 3)
        .map((r) => `${r.student.name} (${r.missingSubjects.slice(0, 3).join(', ')})`)
        .join('; ');
      setMissingMarksGuard({
        targets,
        action,
        missingSummary: `${incomplete.length} student(s) still have missing subject marks: ${sample}${
          incomplete.length > 3 ? '...' : ''
        }. Continue generating DMC(s) anyway?`,
      });
      return;
    }
    void executeResultAction(targets, action);
  };

  const handleSaveResultDesigner = async () => {
    setSavingResultDesign(true);
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          templates: {
            ...settings.templates,
            resultCardConfig: resultDesigner,
          },
        }),
      });
      onToast('success', 'Saved Result Card DMC design settings.');
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingResultDesign(false);
    }
  };

  // Eligible Roll Slip students based on search & scope
  const slipStudents = useMemo(() => {
    const q = slipSearch.trim().toLowerCase();
    const base =
      slipScope === 'all'
        ? students.filter((s) => s.status === 'Active')
        : enrolledForCurrentExam;
    return base.filter((s) => {
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.rollNumber.toLowerCase().includes(q) ||
        s.studentUid.toLowerCase().includes(q)
      );
    });
  }, [students, enrolledForCurrentExam, slipScope, slipSearch]);

  const handleDownloadSlips = async (targets: Student[]) => {
    if (!currentExam) {
      onToast('error', 'Select or create an examination first.');
      return;
    }
    if (!currentExam.timetable || currentExam.timetable.length === 0) {
      onToast(
        'error',
        `Examination "${currentExam.name}" has no date sheet timetable. Add subjects & exam dates in Examinations first.`,
      );
      return;
    }
    if (targets.length === 0) {
      onToast('error', 'No eligible students selected.');
      return;
    }
    try {
      await downloadRollNumberSlipsPdf(targets, currentExam, settings, {slipsPerPage});
      onToast('success', `Downloaded Roll Number Slips PDF (${targets.length} student(s)).`);
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {activeView === 'marks-entry'
              ? 'Marks Entry & Grading'
              : activeView === 'result-cards'
                ? 'Official Result Cards Generator'
                : activeView === 'roll-number-slips'
                  ? 'Automatic Roll Number Slips Generator'
                  : 'Examinations & Date Sheet Timetable'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Linked directly to Student Database, Grading Rules, and PDF Document Engine.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={currentExam?.id || ''}
            onChange={(e) => setSelectedExamId(Number(e.target.value))}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
          >
            {exams.length === 0 ? (
              <option value="">No Exams Created</option>
            ) : (
              exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} — {ex.className} ({ex.section})
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            onClick={() => openExamEditor()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Create Exam
          </button>
        </div>
      </div>

      {/* EXAMINATIONS & TIMETABLE EDITOR */}
      {activeView === 'examinations' && (
        <div className="space-y-4">
          {exams.length === 0 ? (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              No examinations created yet. Click &ldquo;Create Exam&rdquo; to set up an exam and subject timetable.
            </div>
          ) : (
            exams.map((ex) => (
              <div
                key={ex.id}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">{ex.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono">
                      {ex.className} ({ex.section}) · {ex.startDate} to {ex.endDate} · {ex.timings} · Session {ex.academicSession}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => downloadExamDateSheetPdf(ex, settings)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> Date Sheet PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => openExamEditor(ex)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit Timetable
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteExamTarget(ex)}
                      className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {ex.timetable.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    No subjects in timetable yet. Click &ldquo;Edit Timetable&rdquo; to add subject dates &amp; timings before generating Roll Number Slips.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-slate-500 border-b border-slate-100 dark:border-slate-800">
                          <th className="py-2 pr-3">#</th>
                          <th className="py-2 pr-3">Subject</th>
                          <th className="py-2 pr-3">Exam Date</th>
                          <th className="py-2 pr-3">Day</th>
                          <th className="py-2 pr-3">Time</th>
                          <th className="py-2 text-right">Total Marks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                        {ex.timetable.map((item, idx) => (
                          <tr key={`${item.subject}-${idx}`}>
                            <td className="py-2 pr-3">{idx + 1}</td>
                            <td className="py-2 pr-3 font-sans font-semibold">{item.subject}</td>
                            <td className="py-2 pr-3">{item.examDate}</td>
                            <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">{getDayShort(item.examDate)}</td>
                            <td className="py-2 pr-3">
                              {item.startTime} - {item.endTime}
                            </td>
                            <td className="py-2 text-right">{item.totalMarks}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {ex.notes && (
                      <div className="mt-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                        <strong>Notes:</strong> {ex.notes}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* MARKS ENTRY */}
      {activeView === 'marks-entry' && currentExam && (
        <div className="space-y-4">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Subject</label>
                <select
                  value={activeSubject}
                  onChange={(e) => {
                    setSelectedSubject(e.target.value);
                    setMarksDraft({});
                    setRemarksDraft({});
                  }}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-semibold"
                >
                  {(currentExam.timetable.length > 0
                    ? currentExam.timetable.map((t) => t.subject)
                    : settings.subjects
                  ).map((sub) => (
                    <option key={sub} value={sub}>{sub}</option>
                  ))}
                </select>
              </div>
              <div className="text-xs text-slate-500 pt-4">
                Total Marks: <strong className="font-mono text-slate-900 dark:text-white">{activeSubjectMax}</strong> · Passing:{' '}
                <strong className="font-mono">{settings.passingPercentage}%</strong>
              </div>
            </div>
            <button
              type="button"
              disabled={savingMarks || enrolledForCurrentExam.length === 0}
              onClick={handleSaveMarks}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-4 h-4" /> {savingMarks ? 'Saving...' : 'Save Subject Marks'}
            </button>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold border-b border-slate-200 dark:border-slate-800">
                    <th className="py-3 px-4">Roll #</th>
                    <th className="py-3 px-3">Student Name</th>
                    <th className="py-3 px-3">Subject</th>
                    <th className="py-3 px-3 text-right">Total</th>
                    <th className="py-3 px-3 text-right">Obtained Marks</th>
                    <th className="py-3 px-3 text-center">Grade</th>
                    <th className="py-3 px-3 text-center">Result</th>
                    <th className="py-3 px-4">Subject Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {enrolledForCurrentExam.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-500">
                        No active students enrolled in {currentExam.className}.
                      </td>
                    </tr>
                  ) : (
                    enrolledForCurrentExam.map((st) => {
                      const existing = examMarks.find(
                        (m) => m.examId === currentExam.id && m.studentId === st.id && m.subject === activeSubject,
                      );
                      const val =
                        marksDraft[st.id] !== undefined
                          ? marksDraft[st.id]
                          : existing?.obtainedMarks ?? 0;
                      const remVal =
                        remarksDraft[st.id] !== undefined
                          ? remarksDraft[st.id]
                          : existing?.remarks ?? '';
                      const pct = activeSubjectMax > 0 ? (val / activeSubjectMax) * 100 : 0;
                      const g = evaluateGrade(pct, settings.gradingRules);
                      const passed = pct >= settings.passingPercentage && g.pass;
                      return (
                        <tr key={st.id}>
                          <td className="py-2.5 px-4 font-mono text-xs font-bold">{st.rollNumber}</td>
                          <td className="py-2.5 px-3 font-medium">{st.name}</td>
                          <td className="py-2.5 px-3 text-xs text-slate-500">{activeSubject}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs">{activeSubjectMax}</td>
                          <td className="py-2.5 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              max={activeSubjectMax}
                              value={val}
                              onChange={(e) =>
                                setMarksDraft((p) => ({
                                  ...p,
                                  [st.id]: Math.min(activeSubjectMax, Math.max(0, Number(e.target.value))),
                                }))
                              }
                              className="w-24 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-right font-mono text-sm font-semibold"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-bold">{g.grade}</td>
                          <td className="py-2.5 px-3 text-center text-xs font-semibold">
                            <span className={passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}>
                              {passed ? 'Pass' : 'Fail'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4">
                            <input
                              type="text"
                              placeholder="Optional note..."
                              value={remVal}
                              onChange={(e) =>
                                setRemarksDraft((p) => ({...p, [st.id]: e.target.value}))
                              }
                              className="w-full min-w-[130px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* RESULT CARDS */}
      {activeView === 'result-cards' && currentExam && (
        <div className="space-y-4">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Showing <strong>{resultSummaries.length}</strong> students in{' '}
              <strong>{currentExam.className}</strong> for <strong>{currentExam.name}</strong>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowResultDesigner((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5 text-amber-600" />
                {showResultDesigner ? 'Hide Result Card Designer' : 'Customize DMC Design'}
              </button>
              <button
                type="button"
                disabled={enrolledForCurrentExam.length === 0}
                onClick={() => triggerResultWithMissingGuard(enrolledForCurrentExam, 'preview')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13315C] disabled:opacity-50 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print All Class Results
              </button>
              <button
                type="button"
                disabled={enrolledForCurrentExam.length === 0}
                onClick={() => triggerResultWithMissingGuard(enrolledForCurrentExam, 'pdf')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download All Results PDF
              </button>
              <button
                type="button"
                disabled={enrolledForCurrentExam.length === 0}
                onClick={() =>
                  void triggerPdfShare(() => triggerResultWithMissingGuard(enrolledForCurrentExam, 'pdf'))
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" /> Share
              </button>
            </div>
          </div>

          {showResultDesigner && (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1F3A] dark:text-amber-300">
                  Official Result Card (DMC) Layout &amp; Column Designer
                </h3>
                <button
                  type="button"
                  disabled={savingResultDesign}
                  onClick={() => void handleSaveResultDesigner()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> {savingResultDesign ? 'Saving...' : 'Save Design to School Settings'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Preset Style</label>
                  <select
                    value={resultDesigner.preset}
                    onChange={(e) =>
                      setResultDesigner({...resultDesigner, preset: e.target.value as 'Primary' | 'Middle' | 'Secondary'})
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                  >
                    <option value="Primary">Primary Wing</option>
                    <option value="Middle">Middle Wing</option>
                    <option value="Secondary">Secondary / Matric</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Primary Color</label>
                  <input
                    type="color"
                    value={resultDesigner.primaryHex}
                    onChange={(e) => setResultDesigner({...resultDesigner, primaryHex: e.target.value})}
                    className="w-full h-8 rounded border border-slate-300 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Accent Color</label>
                  <input
                    type="color"
                    value={resultDesigner.accentHex}
                    onChange={(e) => setResultDesigner({...resultDesigner, accentHex: e.target.value})}
                    className="w-full h-8 rounded border border-slate-300 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Font Scale ({resultDesigner.fontScale}x)</label>
                  <input
                    type="range"
                    min={0.85}
                    max={1.15}
                    step={0.05}
                    value={resultDesigner.fontScale}
                    onChange={(e) => setResultDesigner({...resultDesigner, fontScale: Number(e.target.value)})}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Logo Size ({resultDesigner.logoSizeMm}mm)</label>
                  <input
                    type="range"
                    min={14}
                    max={24}
                    step={1}
                    value={resultDesigner.logoSizeMm}
                    onChange={(e) => setResultDesigner({...resultDesigner, logoSizeMm: Number(e.target.value)})}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Photo Width ({resultDesigner.photoWidthMm}mm)</label>
                  <input
                    type="range"
                    min={18}
                    max={26}
                    step={1}
                    value={resultDesigner.photoWidthMm}
                    onChange={(e) => setResultDesigner({...resultDesigner, photoWidthMm: Number(e.target.value)})}
                    className="w-full"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-4 text-xs pt-1">
                {(
                  [
                    ['showPassMarks', 'Pass Marks'],
                    ['showPercentage', 'Percentage %'],
                    ['showGrade', 'Grade Column'],
                    ['showStatus', 'Pass/Fail Status'],
                    ['showRemarks', 'Subject Remarks'],
                    ['showAttendance', 'Attendance Summary'],
                    ['showQr', 'Verification QR'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resultDesigner[key]}
                      onChange={(e) => setResultDesigner({...resultDesigner, [key]: e.target.checked})}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4">
            {resultSummaries.map((res) => (
              <div
                key={res.student.id}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <StudentAvatar photoDataUrl={res.student.photoDataUrl} name={res.student.name} size="sm" />
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {res.student.name} · Roll {res.student.rollNumber}
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        Obtained: {res.obtainedMarks}/{res.totalMarks} ({res.percentage}%) · Grade {res.grade} · Position:{' '}
                        {ordinalSuffix(res.position)} ·{' '}
                        <span className={res.pass ? 'text-emerald-700 font-bold' : 'text-red-600 font-bold'}>
                          {res.pass ? 'PASSED' : 'FAILED'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => triggerResultWithMissingGuard([res.student], 'preview')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" /> Preview / Print
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerResultWithMissingGuard([res.student], 'pdf')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> Result PDF
                    </button>
                  </div>
                </div>

                {res.missingSubjects.length > 0 && (
                  <div className="flex items-center gap-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Missing marks for: <strong>{res.missingSubjects.join(', ')}</strong>. Enter marks in Marks Entry before finalizing.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                  <input
                    type="text"
                    placeholder="Key Strengths (optional)"
                    value={remarksMap[res.student.id]?.strengths || ''}
                    onChange={(e) =>
                      setRemarksMap((p) => ({
                        ...p,
                        [res.student.id]: {...p[res.student.id], strengths: e.target.value},
                      }))
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Areas for Improvement (optional)"
                    value={remarksMap[res.student.id]?.improvements || ''}
                    onChange={(e) =>
                      setRemarksMap((p) => ({
                        ...p,
                        [res.student.id]: {...p[res.student.id], improvements: e.target.value},
                      }))
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Teacher Remarks (optional)"
                    value={remarksMap[res.student.id]?.teacherRemarks || ''}
                    onChange={(e) =>
                      setRemarksMap((p) => ({
                        ...p,
                        [res.student.id]: {...p[res.student.id], teacherRemarks: e.target.value},
                      }))
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Principal Remarks (optional)"
                    value={remarksMap[res.student.id]?.principalRemarks || ''}
                    onChange={(e) =>
                      setRemarksMap((p) => ({
                        ...p,
                        [res.student.id]: {...p[res.student.id], principalRemarks: e.target.value},
                      }))
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ROLL NUMBER SLIPS GENERATOR */}
      {activeView === 'roll-number-slips' && (
        <div className="space-y-5">
          {!currentExam ? (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              Create an examination first to generate Roll Number Slips.
            </div>
          ) : (
            <>
              {currentExam.timetable.length === 0 && (
                <div className="flex items-center gap-2.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-200">
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  <span>
                    <strong>Warning:</strong> Selected exam &ldquo;{currentExam.name}&rdquo; has no date sheet timetable. Go to <strong>Examinations</strong> and add subjects &amp; exam dates before generating slips.
                  </span>
                </div>
              )}

              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center gap-3 justify-between">
                <div className="flex flex-wrap items-center gap-3 flex-1">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={slipSearch}
                      onChange={(e) => setSlipSearch(e.target.value)}
                      placeholder="Search by Student Name, Roll Number, or ID..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs"
                    />
                  </div>
                  <select
                    value={slipScope}
                    onChange={(e) => setSlipScope(e.target.value as 'class' | 'selected' | 'all')}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="class">Entire Exam Class ({currentExam.className})</option>
                    <option value="selected">Selected Students ({selectedSlipIds.length})</option>
                    <option value="all">All Active Students ({students.filter((s) => s.status === 'Active').length})</option>
                  </select>
                  <select
                    value={slipsPerPage}
                    onChange={(e) => setSlipsPerPage(Number(e.target.value) as 1 | 2)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold"
                  >
                    <option value={2}>2 Slips Per A4 Page</option>
                    <option value={1}>1 Slip Per A4 Page</option>
                  </select>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={currentExam.timetable.length === 0}
                    onClick={() => {
                      const targets =
                        slipScope === 'selected'
                          ? slipStudents.filter((s) => selectedSlipIds.includes(s.id))
                          : slipStudents;
                      if (targets.length === 0) {
                        onToast('error', 'No students selected.');
                        return;
                      }
                      setPreviewSlipsStudents(targets);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13315C] disabled:opacity-50 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Preview &amp; Print All
                  </button>
                  <button
                    type="button"
                    disabled={currentExam.timetable.length === 0}
                    onClick={() => {
                      const targets =
                        slipScope === 'selected'
                          ? slipStudents.filter((s) => selectedSlipIds.includes(s.id))
                          : slipStudents;
                      void handleDownloadSlips(targets);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Download All Slips PDF
                  </button>
                  <button
                    type="button"
                    disabled={currentExam.timetable.length === 0}
                    onClick={() => {
                      const targets =
                        slipScope === 'selected'
                          ? slipStudents.filter((s) => selectedSlipIds.includes(s.id))
                          : slipStudents;
                      void triggerPdfShare(() => handleDownloadSlips(targets));
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" /> Share
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold border-b border-slate-200 dark:border-slate-800">
                        <th className="py-3 px-4 w-10">
                          <input
                            type="checkbox"
                            checked={
                              slipStudents.length > 0 &&
                              slipStudents.every((s) => selectedSlipIds.includes(s.id))
                            }
                            onChange={(e) =>
                              setSelectedSlipIds(
                                e.target.checked ? slipStudents.map((s) => s.id) : [],
                              )
                            }
                          />
                        </th>
                        <th className="py-3 px-3">Roll #</th>
                        <th className="py-3 px-3">Student</th>
                        <th className="py-3 px-3">Class</th>
                        <th className="py-3 px-4 text-right">Individual Slip</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {slipStudents.map((st) => (
                        <tr key={st.id}>
                          <td className="py-3 px-4">
                            <input
                              type="checkbox"
                              checked={selectedSlipIds.includes(st.id)}
                              onChange={(e) =>
                                setSelectedSlipIds((prev) =>
                                  e.target.checked ? [...prev, st.id] : prev.filter((id) => id !== st.id),
                                )
                              }
                            />
                          </td>
                          <td className="py-3 px-3 font-mono text-xs font-bold">{st.rollNumber}</td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2.5">
                              <StudentAvatar photoDataUrl={st.photoDataUrl} name={st.name} size="sm" />
                              <div>
                                <div className="font-semibold">{st.name}</div>
                                <div className="text-xs text-slate-500">S/D of {st.fatherName} · {st.studentUid}</div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs">{st.className} ({st.section})</td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                disabled={currentExam.timetable.length === 0}
                                onClick={() => setPreviewSlipsStudents([st])}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" /> Preview
                              </button>
                              <button
                                type="button"
                                disabled={currentExam.timetable.length === 0}
                                onClick={() => handleDownloadSlips([st])}
                                className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" /> PDF
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Create / Edit Exam + Timetable Editor Modal */}
      {showExamModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveExam}
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-5"
          >
            <h3 className="text-base font-bold">
              {editingExam ? `Edit Examination: ${editingExam.name}` : 'Create New Examination & Date Sheet'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Examination Name *</label>
                <input
                  type="text"
                  required
                  value={exName}
                  onChange={(e) => setExName(e.target.value)}
                  placeholder="e.g. Annual Examination 2027"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Class *</label>
                <select
                  value={exClass}
                  onChange={(e) => setExClass(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {settings.classes.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Section</label>
                <select
                  value={exSection}
                  onChange={(e) => setExSection(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="All">All Sections</option>
                  {settings.sections.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Start Date</label>
                <input
                  type="date"
                  value={exStart}
                  onChange={(e) => setExStart(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">End Date</label>
                <input
                  type="date"
                  value={exEnd}
                  onChange={(e) => setExEnd(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">General Exam Timings</label>
                <input
                  type="text"
                  value={exTimings}
                  onChange={(e) => setExTimings(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Default Total Marks</label>
                <input
                  type="number"
                  value={exTotalDefault}
                  onChange={(e) => setExTotalDefault(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold mb-1">Exam Notes &amp; Date Sheet Instructions</label>
                <input
                  type="text"
                  value={exNotes}
                  onChange={(e) => setExNotes(e.target.value)}
                  placeholder="e.g., Students must report 15 minutes before paper start with Roll Number Slip."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {/* Subject-wise Timetable Editor */}
            <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Calendar className="w-3.5 h-3.5 inline mr-1" /> Subject-wise Examination Timetable
                </h4>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={autoPopulateTimetable}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5" /> Auto-Fill All Subjects (Skip Sundays)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setExTimetable((prev) => [
                        ...prev,
                        {
                          subject: settings.subjects[prev.length % settings.subjects.length] || 'Urdu',
                          examDate: exStart,
                          startTime: '09:00',
                          endTime: '12:00',
                          totalMarks: exTotalDefault,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-[#0B1F3A] px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Subject Row
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 items-center bg-slate-50 dark:bg-slate-800/50 p-2 rounded-lg">
                <input
                  type="text"
                  value={customSubjectInput}
                  onChange={(e) => setCustomSubjectInput(e.target.value)}
                  placeholder="Quick add custom subject (e.g., Translation of Holy Quran)..."
                  className="flex-1 min-w-[200px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const sub = customSubjectInput.trim();
                    if (!sub) return;
                    setExTimetable((prev) => [
                      ...prev,
                      {
                        subject: sub,
                        examDate: exStart,
                        startTime: '09:00',
                        endTime: '12:00',
                        totalMarks: exTotalDefault,
                      },
                    ]);
                    setCustomSubjectInput('');
                  }}
                  className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                >
                  + Add Custom Subject
                </button>
              </div>

              {exTimetable.length > 0 && (
                <div className="hidden md:grid grid-cols-12 gap-2 text-[10px] font-bold uppercase text-slate-500 px-1">
                  <div className="col-span-3">Subject</div>
                  <div className="col-span-3">Exam Date / Day</div>
                  <div className="col-span-2">Start</div>
                  <div className="col-span-1">End</div>
                  <div className="col-span-1">Marks</div>
                  <div className="col-span-2 text-right">Order / Del</div>
                </div>
              )}

              <div className="space-y-2">
                {exTimetable.map((row, idx) => {
                  const subOptions = Array.from(new Set([...settings.subjects, row.subject].filter(Boolean)));
                  return (
                    <div key={idx} className="grid grid-cols-2 md:grid-cols-12 gap-2 items-center bg-slate-50/70 dark:bg-slate-800/30 p-1.5 rounded-lg md:bg-transparent md:p-0">
                      <select
                        value={row.subject}
                        onChange={(e) => {
                          const copy = [...exTimetable];
                          copy[idx] = {...copy[idx], subject: e.target.value};
                          setExTimetable(copy);
                        }}
                        className="col-span-2 md:col-span-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
                      >
                        {subOptions.map((sub) => (
                          <option key={sub} value={sub}>{sub}</option>
                        ))}
                      </select>
                      <div className="col-span-2 md:col-span-3 flex items-center gap-1">
                        <input
                          type="date"
                          value={row.examDate}
                          onChange={(e) => {
                            const copy = [...exTimetable];
                            copy[idx] = {...copy[idx], examDate: e.target.value};
                            setExTimetable(copy);
                          }}
                          className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono"
                        />
                        <span className="text-[10px] font-mono text-slate-500 w-7 text-center">
                          {getDayShort(row.examDate)}
                        </span>
                      </div>
                      <input
                        type="time"
                        title="Start Time"
                        value={row.startTime}
                        onChange={(e) => {
                          const copy = [...exTimetable];
                          copy[idx] = {...copy[idx], startTime: e.target.value};
                          setExTimetable(copy);
                        }}
                        className="col-span-1 md:col-span-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono"
                      />
                      <input
                        type="time"
                        title="End Time"
                        value={row.endTime || '12:00'}
                        onChange={(e) => {
                          const copy = [...exTimetable];
                          copy[idx] = {...copy[idx], endTime: e.target.value};
                          setExTimetable(copy);
                        }}
                        className="col-span-1 md:col-span-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1.5 text-xs font-mono"
                      />
                      <input
                        type="number"
                        min={1}
                        title="Total Marks"
                        value={row.totalMarks}
                        onChange={(e) => {
                          const copy = [...exTimetable];
                          copy[idx] = {...copy[idx], totalMarks: Number(e.target.value)};
                          setExTimetable(copy);
                        }}
                        className="col-span-1 md:col-span-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono"
                      />
                      <div className="col-span-1 md:col-span-2 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          title="Move Up"
                          onClick={() => moveTimetableRow(idx, -1)}
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === exTimetable.length - 1}
                          title="Move Down"
                          onClick={() => moveTimetableRow(idx, 1)}
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Remove Row"
                          onClick={() => setExTimetable((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-red-600 hover:bg-red-50 rounded p-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowExamModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                Save Examination
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Print Preview: Roll Number Slips */}
      <PrintPreviewModal
        open={Boolean(previewSlipsStudents && currentExam)}
        title={`Roll Number Slips — ${currentExam?.name || ''}`}
        onClose={() => setPreviewSlipsStudents(null)}
        onDownloadPdf={
          previewSlipsStudents && currentExam
            ? () => downloadRollNumberSlipsPdf(previewSlipsStudents, currentExam, settings, {slipsPerPage})
            : undefined
        }
      >
        {previewSlipsStudents && currentExam && (
          <div className="space-y-6">
            {previewSlipsStudents.map((st, idx) => (
              <div
                key={st.id}
                className={`border-2 border-[#0B1F3A] p-4 space-y-3 print-avoid-break ${
                  slipsPerPage === 1 || idx % 2 === 1 ? 'print-page-break' : ''
                }`}
              >
                <div className="flex items-center gap-3 bg-[#0B1F3A] text-white p-3">
                  <SchoolLogoImg settings={settings} className="w-11 h-11" />
                  <div className="flex-1 text-center">
                    <div className="font-bold text-sm">{settings.schoolName}</div>
                    <div className="text-[11px] text-slate-200">{settings.address} · {settings.campusPhone}</div>
                    <div className="text-xs font-bold text-amber-300 mt-0.5">
                      ROLL NUMBER SLIP — {currentExam.name.toUpperCase()} ({currentExam.academicSession})
                    </div>
                  </div>
                </div>
                <div className="flex justify-between gap-4 items-start text-xs">
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1 flex-1">
                    <div><strong>Roll Number:</strong> <span className="font-mono">{st.rollNumber}</span></div>
                    <div><strong>Student ID:</strong> <span className="font-mono">{st.studentUid}</span></div>
                    <div><strong>Student Name:</strong> {st.name}</div>
                    <div><strong>Father&apos;s Name:</strong> {st.fatherName}</div>
                    <div><strong>Class:</strong> {st.className} ({st.section})</div>
                    <div><strong>Timings:</strong> {currentExam.timings}</div>
                  </div>
                  <StudentAvatar photoDataUrl={st.photoDataUrl} name={st.name} size="md" />
                </div>
                <table className="w-full border-collapse border border-slate-400 text-xs">
                  <thead>
                    <tr className="bg-[#0B1F3A] text-white">
                      <th className="border p-1.5 text-left">Subject</th>
                      <th className="border p-1.5 text-left">Exam Date</th>
                      <th className="border p-1.5 text-left">Day</th>
                      <th className="border p-1.5 text-left">Time</th>
                      <th className="border p-1.5 text-right">Marks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {currentExam.timetable.map((row, i) => (
                      <tr key={i}>
                        <td className="border border-slate-300 p-1.5 font-medium">{row.subject}</td>
                        <td className="border border-slate-300 p-1.5 font-mono">{row.examDate}</td>
                        <td className="border border-slate-300 p-1.5 font-mono">{getDayShort(row.examDate)}</td>
                        <td className="border border-slate-300 p-1.5 font-mono">{row.startTime} - {row.endTime}</td>
                        <td className="border border-slate-300 p-1.5 text-right font-mono">{row.totalMarks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="text-[10px] text-slate-600">
                  {currentExam.notes ? `${currentExam.notes} · ` : ''}
                  {settings.templates.rollSlipInstructions}
                </div>
                <div className="flex justify-between items-end pt-4 text-xs">
                  <div className="border border-dashed border-slate-400 px-5 py-2 text-[10px] text-slate-500">
                    School Stamp
                  </div>
                  <div className="border-t border-slate-800 px-4 pt-1">
                    Principal ({settings.principalName})
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </PrintPreviewModal>

      {/* Print Preview: Result Cards */}
      <PrintPreviewModal
        open={Boolean(previewResultStudents && currentExam)}
        title={`Result Cards — ${currentExam?.name || ''}`}
        onClose={() => setPreviewResultStudents(null)}
        onDownloadPdf={
          previewResultStudents && currentExam
            ? () =>
                downloadResultCardsPdf(
                  previewResultStudents,
                  currentExam,
                  examMarks,
                  attendance,
                  settings,
                  remarksMap,
                )
            : undefined
        }
      >
        {previewResultStudents && currentExam && (
          <div className="space-y-8">
            {computeExamResultsForClass(
              previewResultStudents,
              currentExam,
              examMarks,
              settings.gradingRules,
              settings.passingPercentage,
            ).map((res) => (
              <div key={res.student.id} className="border-4 border-[#0B1F3A] p-1.5 print-page-break">
                <div className="border border-amber-500 p-5 space-y-4">
                  <div className="flex items-center gap-4 bg-[#0B1F3A] text-white p-3.5 border-b-2 border-amber-500">
                    <SchoolLogoImg settings={settings} className="w-14 h-14 bg-white rounded-full p-1" />
                    <div className="flex-1 text-center">
                      <h2 className="font-bold text-base">{settings.schoolName}</h2>
                      <p className="text-[11px] text-slate-200">{settings.address} · {settings.campusPhone}</p>
                      <p className="text-xs font-bold text-amber-300 mt-1">
                        DETAILED MARKS CERTIFICATE (DMC) — {currentExam.name.toUpperCase()} ({currentExam.academicSession})
                      </p>
                    </div>
                    <StudentAvatar photoDataUrl={res.student.photoDataUrl} name={res.student.name} size="md" />
                  </div>

                  <div className="flex justify-between items-center bg-slate-100 px-3 py-1.5 text-[11px] font-mono font-bold text-[#0B1F3A]">
                    <span>DMC Serial: DMC-{currentExam.id}-{res.student.studentUid}</span>
                    <span>{settings.templates.resultCardHeader}</span>
                    <span>Issue Date: {new Date().toISOString().slice(0, 10)}</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 border border-slate-300 p-3 text-xs">
                    <div><strong>Candidate:</strong> {res.student.name}</div>
                    <div><strong>Father&apos;s Name:</strong> {res.student.fatherName}</div>
                    <div><strong>Class:</strong> {res.student.className} ({res.student.section})</div>
                    <div><strong>Roll No:</strong> <span className="font-mono">{res.student.rollNumber}</span></div>
                    <div><strong>Student ID:</strong> <span className="font-mono">{res.student.studentUid}</span></div>
                    <div><strong>Admission No:</strong> <span className="font-mono">{res.student.admissionNo}</span></div>
                  </div>

                  <table className="w-full border-collapse border border-slate-400 text-xs">
                    <thead>
                      <tr className="bg-[#0B1F3A] text-white">
                        <th className="border p-1.5 text-left">Subject</th>
                        <th className="border p-1.5 text-right">Max</th>
                        <th className="border p-1.5 text-right">Pass</th>
                        <th className="border p-1.5 text-right">Obtained</th>
                        <th className="border p-1.5 text-center">%</th>
                        <th className="border p-1.5 text-center">Grade</th>
                        <th className="border p-1.5 text-center">Status</th>
                        <th className="border p-1.5 text-left">Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {res.subjects.map((s) => {
                        const passM = Math.ceil(s.totalMarks * (settings.passingPercentage / 100));
                        return (
                          <tr key={s.subject}>
                            <td className="border border-slate-300 p-1.5 font-medium">{s.subject}</td>
                            <td className="border border-slate-300 p-1.5 text-right font-mono">{s.totalMarks}</td>
                            <td className="border border-slate-300 p-1.5 text-right font-mono">{passM}</td>
                            <td className="border border-slate-300 p-1.5 text-right font-mono font-bold">
                              {s.missing ? 'Absent' : s.obtainedMarks}
                            </td>
                            <td className="border border-slate-300 p-1.5 text-center font-mono">{s.percentage}%</td>
                            <td className="border border-slate-300 p-1.5 text-center font-mono font-bold">{s.grade}</td>
                            <td className="border border-slate-300 p-1.5 text-center font-semibold">
                              {s.missing ? 'Pending' : s.pass ? 'PASS' : 'FAIL'}
                            </td>
                            <td className="border border-slate-300 p-1.5 text-slate-600">
                              {s.remarks || (s.missing ? '-' : s.pass ? 'Clear' : 'Re-appear')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  <div
                    className={`text-center py-1.5 font-bold text-xs text-white ${
                      res.pass ? 'bg-emerald-700' : 'bg-red-700'
                    }`}
                  >
                    {res.pass
                      ? `RESULT DECLARED: PASSED & PROMOTED · CLASS POSITION: ${ordinalSuffix(res.position)}`
                      : `RESULT DECLARED: NEEDS IMPROVEMENT · CLASS POSITION: ${ordinalSuffix(res.position)}`}
                  </div>

                  <div className="grid grid-cols-5 gap-2 text-center bg-slate-100 p-2.5 rounded text-xs font-mono font-bold">
                    <div>Total: {res.totalMarks}</div>
                    <div>Obtained: {res.obtainedMarks}</div>
                    <div>{res.percentage}%</div>
                    <div>Grade: {res.grade}</div>
                    <div>Pos: {ordinalSuffix(res.position)}</div>
                  </div>

                  <div className="text-[10px] text-slate-600 bg-slate-50 border border-slate-200 px-3 py-1.5 text-center">
                    <strong>Grading Scale:</strong>{' '}
                    {settings.gradingRules.map((r) => `${r.grade} (${r.minPercentage}%+)`).join(' · ')}
                  </div>

                  <div className="text-xs space-y-1">
                    {remarksMap[res.student.id]?.strengths && (
                      <div>
                        <strong>Key Strengths:</strong> {remarksMap[res.student.id]?.strengths}
                      </div>
                    )}
                    {remarksMap[res.student.id]?.improvements && (
                      <div>
                        <strong>Areas for Improvement:</strong> {remarksMap[res.student.id]?.improvements}
                      </div>
                    )}
                    <div>
                      <Award className="w-3.5 h-3.5 inline mr-1 text-amber-600" />
                      <strong>Class Teacher Remarks:</strong>{' '}
                      {remarksMap[res.student.id]?.teacherRemarks || res.remarks}
                    </div>
                    <div>
                      <strong>Principal Remarks:</strong>{' '}
                      {remarksMap[res.student.id]?.principalRemarks ||
                        (res.pass ? 'Commendable performance. Keep striving for excellence.' : 'Requires consistent revision and supervision.')}
                    </div>
                  </div>

                  <div className="flex items-end justify-between pt-8 text-xs">
                    <span className="border-t border-slate-800 px-4 pt-1">Class Teacher</span>
                    <span className="border-t border-slate-800 px-4 pt-1">Controller of Examinations</span>
                    <span className="w-14 h-14 rounded-full border border-dashed border-[#0B1F3A] flex items-center justify-center text-[8px] text-center font-bold text-[#0B1F3A]/70">
                      OFFICIAL
                      <br />
                      SEAL
                    </span>
                    <span className="border-t border-slate-800 px-4 pt-1">Principal ({settings.principalName})</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </PrintPreviewModal>

      <ConfirmModal
        open={Boolean(missingMarksGuard)}
        title="Incomplete Subject Marks Warning"
        message={missingMarksGuard?.missingSummary || ''}
        confirmLabel="Continue Anyway"
        danger={false}
        onConfirm={() => {
          if (missingMarksGuard) {
            const {targets, action} = missingMarksGuard;
            setMissingMarksGuard(null);
            void executeResultAction(targets, action);
          }
        }}
        onCancel={() => setMissingMarksGuard(null)}
      />

      <ConfirmModal
        open={Boolean(deleteExamTarget)}
        title="Delete Examination"
        message={`Delete "${deleteExamTarget?.name}" and all entered marks?`}
        confirmLabel="Delete Exam"
        onConfirm={handleDeleteExam}
        onCancel={() => setDeleteExamTarget(null)}
      />
    </div>
  );
};
