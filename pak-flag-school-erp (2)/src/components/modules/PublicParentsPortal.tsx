import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  ArrowLeft,
  Award,
  Bell,
  BookOpen,
  ClipboardCheck,
  CreditCard,
  Download,
  LogOut,
  Megaphone,
  Search,
  Share2,
  ShieldCheck,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {applyDynamicAppIcon, getCachedAppIconUrl} from '../../lib/dynamicAppIcon';
import {computeExamResultsForClass, ordinalSuffix} from '../../lib/grades';
import {formatPKR} from '../../lib/i18n';
import {
  detectAndRingNewNotices,
  getNotificationSoundEnabled,
  playNotificationRing,
  setNotificationSoundEnabled,
  subscribeNotificationSoundPreference,
} from '../../lib/notificationSound';
import {
  buildParentPortalShareUrl,
  clearSavedVerifiedParentSession,
  getSavedVerifiedParentSession,
  lookupPublicParentPortal,
  normalizeStudentUidKey,
  portalDocToFullBackupData,
  saveVerifiedParentSession,
  subscribePublicParentPortal,
  type PublicParentPortalDoc,
} from '../../lib/parentPortalService';
import {downloadResultCardsPdf} from '../../lib/pdfEngine';
import {buildSampleParentsPortalData} from '../../lib/sampleData';
import type {FullBackupData, Student} from '../../types/erp';
import {PWAInstallButton} from '../common/PWAInstallButton';
import {ThemePopoverButton} from '../common/ThemeSelector';
import {SchoolLogoImg, StudentAvatar} from '../common/UIPrimitives';

type ParentSectionTab = 'all' | 'fee' | 'result' | 'attendance' | 'homework' | 'notices';

interface ParentsPortalViewProps {
  data: FullBackupData;
  isSampleMode: boolean;
  lockedStudentId?: number | null;
  examPositions?: Record<string, {position: number; totalStudents: number}>;
  onExitToLogin?: () => void;
  onSwitchChild?: () => void;
  onToggleSampleMode?: (nextSample: boolean) => void;
  canToggleSampleMode?: boolean;
  standalone?: boolean;
  shareStudentUid?: string;
  onToast?: (type: 'success' | 'error' | 'info', text: string) => void;
  extraTopSlot?: React.ReactNode;
}

export const ParentsPortalView: React.FC<ParentsPortalViewProps> = ({
  data,
  isSampleMode,
  lockedStudentId,
  examPositions,
  onExitToLogin,
  onSwitchChild,
  onToggleSampleMode,
  canToggleSampleMode = false,
  standalone = false,
  shareStudentUid,
  onToast,
  extraTopSlot,
}) => {
  const [selectedStudentId, setSelectedStudentId] = useState<number>(
    lockedStudentId || data.students[0]?.id || 0,
  );
  const [sectionTab, setSectionTab] = useState<ParentSectionTab>('all');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() =>
    getNotificationSoundEnabled(),
  );

  useEffect(() => {
    return subscribeNotificationSoundPreference(setSoundEnabled);
  }, []);

  useEffect(() => {
    if (data.settings.logoDataUrl && data.settings.logoDataUrl.startsWith('data:image/')) {
      void applyDynamicAppIcon(data.settings.logoDataUrl, data.settings.schoolName);
    }
  }, [data.settings.logoDataUrl, data.settings.schoolName]);

  const student: Student | null = useMemo(() => {
    if (lockedStudentId && !isSampleMode) {
      return data.students.find((s) => s.id === lockedStudentId) || data.students[0] || null;
    }
    return data.students.find((s) => s.id === selectedStudentId) || data.students[0] || null;
  }, [data.students, lockedStudentId, isSampleMode, selectedStudentId]);

  const studentAttendance = useMemo(
    () => (student ? data.attendance.filter((a) => a.studentId === student.id) : []),
    [data.attendance, student],
  );
  const studentChallans = useMemo(
    () => (student ? data.feeChallans.filter((c) => c.studentId === student.id) : []),
    [data.feeChallans, student],
  );
  const studentPayments = useMemo(
    () => (student ? data.feePayments.filter((p) => p.studentId === student.id) : []),
    [data.feePayments, student],
  );
  const studentHomework = useMemo(
    () =>
      student
        ? [...data.homework]
            .filter(
              (h) =>
                h.itemType !== 'notice' &&
                h.className === student.className &&
                (h.section === 'All' || h.section === student.section),
            )
            .sort((a, b) => b.id - a.id)
        : [],
    [data.homework, student],
  );
  const studentNotices = useMemo(
    () =>
      student
        ? [...data.homework]
            .filter(
              (h) =>
                h.itemType === 'notice' &&
                (h.className === 'All Classes' || h.className === student.className) &&
                (h.section === 'All' || h.section === student.section),
            )
            .sort((a, b) => b.id - a.id)
        : [],
    [data.homework, student],
  );

  const studentExams = useMemo(
    () => (student ? data.exams.filter((ex) => ex.className === student.className) : []),
    [data.exams, student],
  );

  // Auto-ring cleanly only when genuinely new notices appear for this portal scope
  const noticeScopeKey = useMemo(
    () => `parent-portal:${isSampleMode ? 'sample' : student?.studentUid || 'guest'}`,
    [isSampleMode, student?.studentUid],
  );

  useEffect(() => {
    if (studentNotices.length === 0) return;
    const latest = studentNotices[0];
    void detectAndRingNewNotices(
      noticeScopeKey,
      studentNotices.map((n) => n.id),
      {
        title: latest.title,
        body: latest.description || `${latest.subject} (${latest.dueDate})`,
      },
    ).then(({newCount}) => {
      if (newCount > 0) {
        onToast?.('info', `${newCount} new school notice received: ${latest.title}`);
      }
    });
  }, [noticeScopeKey, studentNotices, onToast]);

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setNotificationSoundEnabled(next);
    setSoundEnabled(next);
    onToast?.('info', next ? 'Notification sound enabled.' : 'Notification sound muted.');
  };

  const handleTestRing = async () => {
    const played = await playNotificationRing({
      forceTest: true,
      title: 'Pak Flag School Alert Ring',
      body: 'Notification chime is working on this device.',
    });
    if (played) {
      onToast?.('success', 'Notification ring played!');
    } else {
      onToast?.('info', 'Tap again or unmute device media volume to hear the alert ring.');
    }
  };

  const handleSharePortalLink = async () => {
    const targetUid = !isSampleMode ? shareStudentUid || student?.studentUid : undefined;
    const url = buildParentPortalShareUrl(targetUid);
    const shareText = targetUid
      ? `Pak Flag Public School Parents Portal — Student ID: ${targetUid}`
      : 'Pak Flag Public School Parents Portal';

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: 'Pak Flag Parents Portal',
          text: shareText,
          url,
        });
        return;
      }
    } catch {
      // fall through to clipboard
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        onToast?.('success', `Parent Portal link copied: ${url}`);
        return;
      }
    } catch {
      // ignore
    }
    onToast?.('info', `Share link: ${url}`);
  };

  const presentCount = studentAttendance.filter(
    (r) => r.status === 'Present' || r.status === 'Late',
  ).length;
  const absentCount = studentAttendance.filter((r) => r.status === 'Absent').length;
  const totalFeeBalance = studentChallans.reduce(
    (sum, c) => sum + (c.status !== 'Paid' ? Number(c.balanceAmount || 0) : 0),
    0,
  );

  const showSection = (tab: Exclude<ParentSectionTab, 'all'>) =>
    sectionTab === 'all' || sectionTab === tab;

  const content = (
    <div className="space-y-5">
      {extraTopSlot}

      {/* Sample / Verified Child Protection Banner */}
      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/80 dark:bg-emerald-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
          <div>
            <span className="font-bold">
              {isSampleMode
                ? 'Demo / Sample Parent View (Farzi Data Mode)'
                : `Verified Child Portal (${student?.studentUid || 'Protected'})`}
            </span>
            <span className="block sm:inline sm:ml-1.5 text-emerald-800/90 dark:text-emerald-300">
              {isSampleMode
                ? 'Showing isolated sample Fee, Result, Attendance, Homework & Notice records. Real school records remain protected.'
                : 'Showing only your verified child’s Fee, Result, Attendance, Homework & Notices.'}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onSwitchChild && (
            <button
              type="button"
              onClick={onSwitchChild}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Switch Child / Exit
            </button>
          )}
          {canToggleSampleMode && onToggleSampleMode && (
            <button
              type="button"
              onClick={() => onToggleSampleMode(!isSampleMode)}
              className="rounded-lg border border-emerald-600/40 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/60 cursor-pointer"
            >
              {isSampleMode ? 'Back to Real Child Lookup' : 'View Demo / Sample Data'}
            </button>
          )}
        </div>
      </div>

      {/* Header + Sound / Share / Sample Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Parents Portal</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Child Fee, Exam Result, Attendance, Homework &amp; School Notices
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleSound}
            title="Toggle audible notification sound for new notices"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer min-h-[38px] ${
              soundEnabled
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>Sound: {soundEnabled ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleTestRing()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 cursor-pointer min-h-[38px]"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Test Ring</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSharePortalLink()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer min-h-[38px]"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Share Link</span>
          </button>

          {(isSampleMode || !lockedStudentId) && data.students.length > 1 && (
            <select
              value={student?.id || ''}
              onChange={(e) => setSelectedStudentId(Number(e.target.value))}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold min-h-[38px]"
            >
              {data.students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {s.className} ({s.section})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {!student ? (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
          No student record found.
        </div>
      ) : (
        <>
          {/* Student Overview Card */}
          <div className="rounded-2xl erp-chrome-bg text-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4 border">
            <div className="flex items-center gap-4">
              <StudentAvatar photoDataUrl={student.photoDataUrl} name={student.name} size="md" />
              <div>
                <h3 className="text-lg font-bold tracking-tight">{student.name}</h3>
                <p className="text-xs erp-accent-fg font-semibold">
                  ID: {student.studentUid} · Father: {student.fatherName} · {student.className} ({student.section}) · Roll {student.rollNumber}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4 text-right font-mono text-xs border-t sm:border-t-0 pt-3 sm:pt-0 border-white/15 w-full sm:w-auto">
              <div>
                <div className="text-slate-300 text-[10px]">Attendance</div>
                <div className="font-bold text-sm tabular-nums">
                  {presentCount}/{studentAttendance.length || 0}
                </div>
              </div>
              <div>
                <div className="text-slate-300 text-[10px]">Fee Due</div>
                <div className="font-bold text-sm tabular-nums erp-accent-fg">
                  {formatPKR(totalFeeBalance)}
                </div>
              </div>
              <div>
                <div className="text-slate-300 text-[10px]">Notices</div>
                <div className="font-bold text-sm tabular-nums">{studentNotices.length}</div>
              </div>
            </div>
          </div>

          {/* 5 Focused Section Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                {id: 'all', label: 'All 5 Sections'},
                {id: 'fee', label: 'Fee'},
                {id: 'result', label: 'Result'},
                {id: 'attendance', label: 'Attendance'},
                {id: 'homework', label: 'Homework'},
                {id: 'notices', label: `Notices (${studentNotices.length})`},
              ] as Array<{id: ParentSectionTab; label: string}>
            ).map((tab) => {
              const active = sectionTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSectionTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[40px] transition-colors ${
                    active
                      ? 'erp-accent-bg text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* 1. NOTICES & NOTIFICATIONS */}
          {showSection('notices') && (
            <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-sm text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-amber-600" />
                  <span>Notices &amp; Notifications (اہم اطلاعات)</span>
                </h4>
                <span className="font-mono text-xs text-amber-800 dark:text-amber-300">
                  {studentNotices.length} active
                </span>
              </div>
              {studentNotices.length === 0 ? (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  No new school notices right now.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {studentNotices.map((n) => (
                    <div
                      key={n.id}
                      className="rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900 p-3.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-amber-700 dark:text-amber-400">
                        <span>{n.subject} · {n.className}</span>
                        <span className="font-mono text-slate-500">{n.dueDate}</span>
                      </div>
                      <div dir="auto" className="text-sm font-bold text-slate-900 dark:text-white">
                        {n.title}
                      </div>
                      {n.description && (
                        <p
                          dir="auto"
                          className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line"
                        >
                          {n.description}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* 2. FEE DUES & RECEIPTS */}
            {showSection('fee') && (
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm flex items-center gap-2 text-slate-900 dark:text-white">
                    <CreditCard className="w-4 h-4 text-amber-600" /> Fee Status &amp; Receipts
                  </h4>
                  <span className="font-mono text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                    Due: {formatPKR(totalFeeBalance)}
                  </span>
                </div>
                <div className="space-y-2 text-xs font-mono">
                  {studentChallans.length === 0 ? (
                    <p className="text-slate-500 font-sans">No fee challans issued yet.</p>
                  ) : (
                    studentChallans.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800"
                      >
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {c.monthKey} · {c.challanNo}
                          </div>
                          <div className="text-[11px] text-slate-500">Due: {c.dueDate}</div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div
                            className={
                              c.status === 'Paid'
                                ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                                : 'text-red-600 dark:text-red-400 font-bold'
                            }
                          >
                            {c.status}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            Bal {formatPKR(c.balanceAmount)}
                          </div>
                        </div>
                      </div>
                    ))
                  )}

                  {studentPayments.length > 0 && (
                    <div className="pt-2 space-y-1.5">
                      <div className="text-[11px] font-sans font-semibold text-slate-500 uppercase">
                        Recent Fee Payments
                      </div>
                      {studentPayments.map((p) => (
                        <div
                          key={p.id}
                          className="flex justify-between text-emerald-700 dark:text-emerald-400 px-2.5 py-1.5 rounded bg-emerald-50/60 dark:bg-emerald-950/30"
                        >
                          <span>
                            {p.receiptNo} ({p.paymentDate})
                          </span>
                          <span className="font-bold tabular-nums">Paid {formatPKR(p.amountReceived)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 3. EXAM RESULT CARDS */}
            {showSection('result') && (
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <h4 className="font-bold text-sm flex items-center gap-2 text-slate-900 dark:text-white">
                  <Award className="w-4 h-4 text-emerald-600" /> Examination Results
                </h4>
                {studentExams.length === 0 ? (
                  <p className="text-xs text-slate-500">No examination results published yet.</p>
                ) : (
                  <div className="space-y-3 text-xs">
                    {studentExams.map((ex) => {
                      const classStudents = data.students.filter(
                        (s) => s.status === 'Active' && s.className === ex.className,
                      );
                      const summary = computeExamResultsForClass(
                        classStudents.length > 0 ? classStudents : [student],
                        ex,
                        data.examMarks,
                        data.settings.gradingRules,
                        data.settings.passingPercentage,
                      ).find((r) => r.student.id === student.id);
                      if (!summary) return null;
                      const posOverride = examPositions?.[String(ex.id)];
                      const displayPos = posOverride?.position ?? summary.position;
                      const marksRows = data.examMarks.filter(
                        (m) => m.examId === ex.id && m.studentId === student.id,
                      );
                      return (
                        <div
                          key={ex.id}
                          className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="font-bold text-sm text-slate-900 dark:text-white">
                                {ex.name}
                              </div>
                              <div className="font-mono text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
                                {summary.obtainedMarks}/{summary.totalMarks} ({summary.percentage}%) · Grade{' '}
                                <strong>{summary.grade}</strong> · Position {ordinalSuffix(displayPos)}
                                {posOverride?.totalStudents ? ` of ${posOverride.totalStudents}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await downloadResultCardsPdf(
                                  [student],
                                  ex,
                                  data.examMarks,
                                  data.attendance,
                                  data.settings,
                                );
                                onToast?.('success', `Saved Result Card PDF for ${student.name}.`);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer min-h-[38px]"
                            >
                              <Download className="w-3.5 h-3.5" /> Save / Share Result PDF
                            </button>
                          </div>

                          {marksRows.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                              {marksRows.map((m) => (
                                <div
                                  key={m.id}
                                  className="flex items-center justify-between px-2.5 py-1 rounded bg-slate-50 dark:bg-slate-800/50 text-[11px]"
                                >
                                  <span className="font-medium truncate pr-2">{m.subject}</span>
                                  <span className="font-mono font-bold tabular-nums">
                                    {m.obtainedMarks}/{m.totalMarks}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 4. ATTENDANCE */}
            {showSection('attendance') && (
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <h4 className="font-bold text-sm flex items-center gap-2 text-slate-900 dark:text-white">
                  <ClipboardCheck className="w-4 h-4 text-emerald-600" /> Attendance Record
                </h4>
                <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs bg-slate-50 dark:bg-slate-800/60 p-3 rounded-lg">
                  <div>
                    <div className="text-slate-500">Marked Days</div>
                    <div className="font-bold text-base tabular-nums">{studentAttendance.length}</div>
                  </div>
                  <div>
                    <div className="text-emerald-700 dark:text-emerald-400">Present</div>
                    <div className="font-bold text-base text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {presentCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-red-600 dark:text-red-400">Absent</div>
                    <div className="font-bold text-base text-red-600 dark:text-red-400 tabular-nums">
                      {absentCount}
                    </div>
                  </div>
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {studentAttendance.slice(0, 10).map((att) => (
                    <div key={att.id} className="py-2 flex items-center justify-between">
                      <span className="font-mono">{att.date}</span>
                      <span
                        className={`font-semibold ${
                          att.status === 'Present'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : att.status === 'Absent'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600'
                        }`}
                      >
                        {att.status} {att.checkInTime ? `(${att.checkInTime})` : ''}
                      </span>
                    </div>
                  ))}
                  {studentAttendance.length === 0 && (
                    <p className="text-slate-500 py-2">No attendance marked yet.</p>
                  )}
                </div>
              </div>
            )}

            {/* 5. CLASS HOMEWORK */}
            {showSection('homework') && (
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <h4 className="font-bold text-sm flex items-center gap-2 text-slate-900 dark:text-white">
                  <BookOpen className="w-4 h-4 text-amber-600" /> Class Homework
                </h4>
                <div className="space-y-2.5 text-xs">
                  {studentHomework.map((h) => (
                    <div
                      key={h.id}
                      className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        <span>{h.subject}</span>
                        <span className="font-mono text-slate-500">Due: {h.dueDate}</span>
                      </div>
                      <div dir="auto" className="font-bold text-sm text-slate-900 dark:text-white">
                        {h.title}
                      </div>
                      <div dir="auto" className="text-slate-600 dark:text-slate-300 whitespace-pre-line">
                        {h.description}
                      </div>
                    </div>
                  ))}
                  {studentHomework.length === 0 && (
                    <p className="text-slate-500">No homework assigned for {student.className} yet.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );

  if (!standalone) {
    return content;
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-40 erp-chrome-bg text-white border-b pt-safe">
        <div className="h-14 px-3 sm:px-5 flex items-center justify-between gap-2 max-w-[1280px] mx-auto">
          <div className="flex items-center gap-2.5 min-w-0">
            <SchoolLogoImg settings={data.settings} className="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <div className="font-display font-bold text-sm tracking-tight truncate">
                PAK FLAG PARENTS PORTAL
              </div>
              <div className="text-[10px] erp-accent-fg truncate">{data.settings.schoolName}</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton compact />
            <ThemePopoverButton />
            {onExitToLogin && (
              <button
                type="button"
                onClick={onExitToLogin}
                className="inline-flex items-center gap-1.5 rounded-lg erp-accent-bg px-3 py-1.5 text-xs font-semibold text-white cursor-pointer min-h-[36px]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Staff Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1280px] mx-auto p-4 sm:p-6 pb-20 md:pb-8">
        {content}
      </main>

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 erp-chrome-bg text-slate-200 border-t pb-safe">
        <div className="h-14 grid grid-cols-5">
          {(
            [
              {id: 'fee', label: 'Fee', icon: CreditCard},
              {id: 'result', label: 'Result', icon: Award},
              {id: 'attendance', label: 'Attend', icon: UserCheck},
              {id: 'homework', label: 'Homework', icon: BookOpen},
              {id: 'notices', label: 'Notices', icon: Megaphone},
            ] as Array<{id: Exclude<ParentSectionTab, 'all'>; label: string; icon: React.ComponentType<{className?: string}>}>
          ).map((item) => {
            const Icon = item.icon;
            const active = sectionTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSectionTab(active ? 'all' : item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                  active ? 'erp-accent-fg' : 'text-slate-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};

export const StandalonePublicParentsPortal: React.FC<{
  initialStudentId?: string;
  initialSampleMode?: boolean;
  onExitToLogin: () => void;
  onToast?: (type: 'success' | 'error' | 'info', text: string) => void;
}> = ({initialStudentId = '', initialSampleMode = false, onExitToLogin, onToast}) => {
  const sampleData = useMemo(() => buildSampleParentsPortalData(), []);
  const savedSession = useMemo(() => getSavedVerifiedParentSession(), []);

  const [studentUidInput, setStudentUidInput] = useState<string>(
    () => initialStudentId || savedSession?.studentUid || '',
  );
  const [verifierInput, setVerifierInput] = useState<string>('');
  const [lookingUp, setLookingUp] = useState<boolean>(false);
  const [lookupError, setLookupError] = useState<string>('');
  const [verifiedDoc, setVerifiedDoc] = useState<PublicParentPortalDoc | null>(null);
  const [activeVerifierHash, setActiveVerifierHash] = useState<string>('');
  const [viewMode, setViewMode] = useState<'lookup' | 'verified' | 'sample'>(() =>
    initialSampleMode ? 'sample' : 'lookup',
  );

  // Restore saved child session on device automatically (unless explicit different studentId link requires fresh verification)
  useEffect(() => {
    if (initialSampleMode) return;
    if (!savedSession) return;
    if (
      initialStudentId &&
      normalizeStudentUidKey(initialStudentId) !== savedSession.studentUid
    ) {
      return;
    }

    let cancelled = false;
    setLookingUp(true);
    void lookupPublicParentPortal({
      studentUid: savedSession.studentUid,
      savedVerifierHash: savedSession.verifierHash,
    }).then((res) => {
      if (cancelled) return;
      setLookingUp(false);
      if (res.status === 'verified') {
        setVerifiedDoc(res.portalDoc);
        setActiveVerifierHash(res.verifierHash);
        setViewMode('verified');
      } else {
        clearSavedVerifiedParentSession();
        setLookupError(res.message);
        setViewMode('sample');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialSampleMode, initialStudentId, savedSession]);

  // Live updates for verified child so newly posted Notices trigger the ring immediately
  useEffect(() => {
    if (viewMode !== 'verified' || !verifiedDoc?.studentUid || !activeVerifierHash) return;
    return subscribePublicParentPortal(
      verifiedDoc.studentUid,
      activeVerifierHash,
      (freshDoc) => {
        setVerifiedDoc(freshDoc);
      },
      (reason) => {
        setLookupError(reason);
      },
    );
  }, [viewMode, verifiedDoc?.studentUid, activeVerifierHash]);

  const handleLookupSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setLookupError('');
      setLookingUp(true);
      try {
        const res = await lookupPublicParentPortal({
          studentUid: studentUidInput,
          verifierInput,
        });
        if (res.status === 'verified') {
          setVerifiedDoc(res.portalDoc);
          setActiveVerifierHash(res.verifierHash);
          setViewMode('verified');
          setVerifierInput('');
          saveVerifiedParentSession({
            studentUid: res.portalDoc.studentUid,
            verifierHash: res.verifierHash,
            studentName: res.portalDoc.student.name,
            className: res.portalDoc.student.className,
            savedAt: new Date().toISOString(),
          });
          onToast?.('success', `Loaded Parents Portal for ${res.portalDoc.student.name}.`);
        } else {
          // Strict fallback: clear real state and show isolated sample data so school records stay hidden
          setVerifiedDoc(null);
          setActiveVerifierHash('');
          setViewMode('sample');
          setLookupError(
            `${res.message} Displaying isolated Sample (Farzi) Data mode below.`,
          );
          onToast?.('error', res.message);
        }
      } finally {
        setLookingUp(false);
      }
    },
    [studentUidInput, verifierInput, onToast],
  );

  const handleSwitchChild = () => {
    clearSavedVerifiedParentSession();
    setVerifiedDoc(null);
    setActiveVerifierHash('');
    setVerifierInput('');
    setLookupError('');
    setViewMode('lookup');
    onToast?.('info', 'Exited current child view. Enter a Student ID to look up another child.');
  };

  const activeData = useMemo(
    () =>
      viewMode === 'verified' && verifiedDoc
        ? portalDocToFullBackupData(verifiedDoc)
        : sampleData,
    [viewMode, verifiedDoc, sampleData],
  );

  const lookupCard = (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Search className="w-4 h-4 text-amber-600" />
            <span>Search by Student ID (بچے کا پورٹل کھولیں)</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Enter your child’s Student ID (e.g. PF-2026-0001) and registered Parent Mobile or Date of Birth.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setLookupError('');
            setViewMode('sample');
            onToast?.('info', 'Viewing isolated Demo / Sample (Farzi) Parents Portal data.');
          }}
          className="rounded-lg border border-amber-400/50 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs font-semibold text-amber-900 dark:text-amber-300 hover:bg-amber-100/70 cursor-pointer"
        >
          View Demo / Sample Data
        </button>
      </div>

      <form onSubmit={handleLookupSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
            Student ID *
          </label>
          <input
            type="text"
            required
            value={studentUidInput}
            onChange={(e) => setStudentUidInput(e.target.value)}
            placeholder="e.g. PF-2026-0001"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase min-h-[42px]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
            Parent Mobile Number or DOB *
          </label>
          <input
            type="text"
            required
            value={verifierInput}
            onChange={(e) => setVerifierInput(e.target.value)}
            placeholder="03001234567 or YYYY-MM-DD"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
          />
        </div>
        <button
          type="submit"
          disabled={lookingUp}
          className="inline-flex items-center justify-center gap-2 rounded-lg erp-accent-bg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60 cursor-pointer min-h-[42px]"
        >
          <Search className="w-4 h-4" />
          <span>{lookingUp ? 'Verifying...' : 'Open Child Portal'}</span>
        </button>
      </form>

      {lookupError && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3 py-2 text-xs font-medium text-red-800 dark:text-red-300">
          {lookupError}
        </div>
      )}
    </div>
  );

  if (viewMode === 'lookup') {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <header className="sticky top-0 z-40 erp-chrome-bg text-white border-b pt-safe">
          <div className="h-14 px-3 sm:px-5 flex items-center justify-between gap-2 max-w-[1280px] mx-auto">
            <div className="flex items-center gap-2.5 min-w-0">
              <SchoolLogoImg
                settings={{...sampleData.settings, logoDataUrl: getCachedAppIconUrl()}}
                className="w-8 h-8 shrink-0"
              />
              <div className="min-w-0">
                <div className="font-display font-bold text-sm tracking-tight truncate">
                  PAK FLAG PARENTS PORTAL
                </div>
                <div className="text-[10px] erp-accent-fg truncate">
                  {sampleData.settings.schoolName}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton compact />
              <ThemePopoverButton />
              <button
                type="button"
                onClick={onExitToLogin}
                className="inline-flex items-center gap-1.5 rounded-lg erp-accent-bg px-3 py-1.5 text-xs font-semibold text-white cursor-pointer min-h-[36px]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Staff Sign In</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[920px] mx-auto p-4 sm:p-6 space-y-5">
          {lookupCard}
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <strong>Privacy &amp; Child Data Protection:</strong> Parents can only access their own verified child’s Fee, Exam Results, Attendance, Homework, and School Notices. Full school rosters, staff profiles, and accounts remain completely locked.
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <ParentsPortalView
      data={activeData}
      isSampleMode={viewMode !== 'verified'}
      lockedStudentId={viewMode === 'verified' ? verifiedDoc?.student.id || null : null}
      examPositions={viewMode === 'verified' ? verifiedDoc?.examPositions : undefined}
      standalone
      shareStudentUid={viewMode === 'verified' ? verifiedDoc?.studentUid : undefined}
      onExitToLogin={onExitToLogin}
      onSwitchChild={handleSwitchChild}
      canToggleSampleMode
      onToggleSampleMode={(nextSample) => {
        if (nextSample) {
          setViewMode('sample');
        } else if (verifiedDoc) {
          setViewMode('verified');
        } else {
          setViewMode('lookup');
        }
      }}
      onToast={onToast}
      extraTopSlot={viewMode !== 'verified' ? lookupCard : undefined}
    />
  );
};

export const StandaloneSampleParentsPortal = StandalonePublicParentsPortal;
