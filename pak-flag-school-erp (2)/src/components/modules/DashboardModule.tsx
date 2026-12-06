import React from 'react';
import {
  ArrowRight,
  Award,
  Calendar,
  CreditCard,
  Database,
  FileSpreadsheet,
  GraduationCap,
  Megaphone,
  QrCode,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {computeExamResultsForClass, ordinalSuffix} from '../../lib/grades';
import {formatPKR, t} from '../../lib/i18n';
import type {
  AttendanceRecord,
  CalendarEvent,
  Exam,
  ExamMark,
  FeeChallan,
  FeePayment,
  HomeworkItem,
  NavModuleId,
  SchoolSettings,
  StaffMember,
  Student,
} from '../../types/erp';

interface Props {
  settings: SchoolSettings;
  students: Student[];
  staff: StaffMember[];
  attendance: AttendanceRecord[];
  feeChallans: FeeChallan[];
  feePayments: FeePayment[];
  exams: Exam[];
  examMarks: ExamMark[];
  homework?: HomeworkItem[];
  calendarEvents: CalendarEvent[];
  onNavigate: (module: NavModuleId) => void;
}

export const DashboardModule: React.FC<Props> = ({
  settings,
  students,
  staff,
  attendance,
  feeChallans,
  feePayments,
  exams,
  examMarks,
  homework = [],
  calendarEvents,
  onNavigate,
}) => {
  const lang = settings.language;
  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);

  const activeStudents = students.filter((s) => s.status === 'Active');
  const boysCount = activeStudents.filter((s) => s.gender === 'Male').length;
  const girlsCount = activeStudents.filter((s) => s.gender === 'Female').length;
  const activeStaff = staff.filter((s) => s.status === 'Active');

  const todayAtt = attendance.filter((a) => a.date === today);
  const onTimePresentToday = todayAtt.filter((a) => a.status === 'Present').length;
  const lateToday = todayAtt.filter((a) => a.status === 'Late').length;
  const presentToday = onTimePresentToday + lateToday;
  const absentToday = todayAtt.filter((a) => a.status === 'Absent').length;
  const leaveToday = todayAtt.filter((a) => a.status === 'Leave' || a.status === 'Half Day').length;
  const attPct = activeStudents.length > 0 ? Math.round((presentToday / activeStudents.length) * 100) : 0;

  const todayCollected = feePayments
    .filter((p) => p.paymentDate === today)
    .reduce((sum, p) => sum + Number(p.amountReceived || 0), 0);

  const monthCollected = feePayments
    .filter((p) => p.monthKey === currentMonth || p.paymentDate.startsWith(currentMonth))
    .reduce((sum, p) => sum + Number(p.amountReceived || 0), 0);

  const monthChallans = feeChallans.filter((c) => c.monthKey === currentMonth);
  const monthChallanBilled = monthChallans.reduce((sum, c) => sum + Number(c.totalAmount || 0), 0);
  const monthChallanPaid = monthChallans.reduce((sum, c) => sum + Number(c.paidAmount || 0), 0);
  const recoveryPct =
    monthChallanBilled > 0
      ? Math.min(100, Math.round((monthChallanPaid / monthChallanBilled) * 100))
      : monthCollected > 0
        ? 100
        : 0;

  const totalPendingDues = feeChallans
    .filter((c) => c.status !== 'Paid')
    .reduce((sum, c) => sum + Number(c.balanceAmount || 0), 0);

  const recentReceipts = [...feePayments].sort((a, b) => b.id - a.id).slice(0, 6);
  const recentAdmissions = [...activeStudents].sort((a, b) => b.id - a.id).slice(0, 5);
  const upcomingExams = [...exams]
    .filter((e) => (e.endDate || e.startDate) >= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(0, 4);
  const studentMap = new Map(students.map((s) => [s.id, s]));

  // Real DB 7-day attendance series
  const last7DaysAttendance = Array.from({length: 7}, (_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - idx));
    const dateKey = d.toISOString().slice(0, 10);
    const dayRows = attendance.filter((a) => a.date === dateKey);
    return {
      dateKey,
      label: dateKey.slice(5),
      present: dayRows.filter((a) => a.status === 'Present' || a.status === 'Late' || a.status === 'Half Day').length,
      absent: dayRows.filter((a) => a.status === 'Absent').length,
    };
  });
  const maxAttBar = Math.max(1, ...last7DaysAttendance.map((d) => d.present + d.absent));

  // Real DB 6-month fee collection series
  const last6MonthsFees = Array.from({length: 6}, (_, idx) => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - (5 - idx));
    const ym = d.toISOString().slice(0, 7);
    const total = feePayments
      .filter((p) => p.monthKey === ym || p.paymentDate.startsWith(ym))
      .reduce((sum, p) => sum + Number(p.amountReceived || 0), 0);
    return {
      monthKey: ym,
      label: ym.slice(2),
      total,
    };
  });
  const maxFeeBar = Math.max(1, ...last6MonthsFees.map((m) => m.total));

  const latestExam = [...exams].sort((a, b) => b.id - a.id)[0] || null;
  const topHolders = latestExam
    ? computeExamResultsForClass(
        activeStudents.filter((s) => s.className === latestExam.className),
        latestExam,
        examMarks,
        settings.gradingRules,
        settings.passingPercentage,
      )
        .filter((r) => r.obtainedMarks > 0)
        .sort((a, b) => a.position - b.position)
        .slice(0, 3)
    : [];

  const classStrength = settings.classes
    .map((cls) => ({
      className: cls,
      count: activeStudents.filter((s) => s.className === cls).length,
    }))
    .filter((c) => c.count > 0);

  const activeNotices = [...homework]
    .filter((h) => h.itemType === 'notice')
    .sort((a, b) => b.id - a.id)
    .slice(0, 3);

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-xl bg-[#0B1F3A] text-white p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-amber-300">
            {t(lang, 'Academic Session', 'تعلیمی سال')} {settings.academicSession} · {settings.timezone}
          </div>
          <h2 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight">{settings.schoolName}</h2>
          <p className="mt-1 text-sm text-slate-300">
            {t(lang, 'Principal', 'پرنسپل')}: {settings.principalName} · {settings.campusPhone}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('new-admission')}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            {t(lang, 'New Admission', 'نیا داخلہ')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="inline-flex items-center gap-2 rounded-lg bg-white/10 border border-white/20 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20 transition-colors cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-amber-300" />
            {t(lang, 'QR Attendance', 'کیو آر حاضری')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('fee-management')}
            className="inline-flex items-center gap-2 rounded-lg bg-white/10 border border-white/20 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20 transition-colors cursor-pointer"
          >
            <CreditCard className="w-4 h-4 text-emerald-400" />
            {t(lang, 'Collect Fee', 'فیس وصولی')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('id-cards')}
            className="inline-flex items-center gap-2 rounded-lg bg-white/10 border border-white/20 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20 transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-sky-300" />
            {t(lang, 'Verify ID / Docs', 'تصدیق کارڈ')}
          </button>
        </div>
      </div>

      {activeNotices.length > 0 && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
              <Megaphone className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{t(lang, 'Student & Parent Notice Board', 'طلباء و والدین نوٹس بورڈ')}</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('homework')}
              className="text-xs font-semibold text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
            >
              {t(lang, 'Manage Notices', 'نوٹس دیکھیں / شامل کریں')}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {activeNotices.map((n) => (
              <div
                key={n.id}
                className="rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/60 p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                  <span>{n.className}{n.section && n.section !== 'All' ? ` (${n.section})` : ''} · {n.subject}</span>
                  <span className="font-mono text-slate-500">{n.dueDate}</span>
                </div>
                <div dir="auto" className="text-sm font-bold text-slate-900 dark:text-white">
                  {n.title}
                </div>
                {n.description && (
                  <p dir="auto" className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2">
                    {n.description}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('students')}
          className="text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 hover:border-amber-500 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {t(lang, 'Active Students', 'فعال طلباء')}
            </span>
            <GraduationCap className="w-5 h-5 text-[#0B1F3A] dark:text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {activeStudents.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Boys: <span className="font-semibold text-slate-800 dark:text-slate-200">{boysCount}</span> · Girls:{' '}
            <span className="font-semibold text-slate-800 dark:text-slate-200">{girlsCount}</span> · {classStrength.length} classes
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('attendance')}
          className="text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 hover:border-amber-500 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {t(lang, "Today's Attendance", 'آج کی حاضری')}
            </span>
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {attPct}%
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {presentToday} / {activeStudents.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">{onTimePresentToday} present</span>
            {' · '}
            <span className="text-sky-600 dark:text-sky-400 font-medium">{lateToday} late</span>
            {' · '}
            <span className="text-red-600 dark:text-red-400 font-medium">{absentToday} absent</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('payment-receipts')}
          className="text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 hover:border-amber-500 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {t(lang, 'Monthly Collection', 'ماہانہ فیس وصولی')}
            </span>
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{currentMonth}</span>
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatPKR(monthCollected)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Today: <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatPKR(todayCollected)}</span> · Dues:{' '}
            <span className="text-red-600 dark:text-red-400 font-semibold tabular-nums">{formatPKR(totalPendingDues)}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('teachers-staff')}
          className="text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 hover:border-amber-500 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {t(lang, 'Teachers & Exams', 'اساتذہ و امتحانات')}
            </span>
            <Users className="w-5 h-5 text-[#0B1F3A] dark:text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {activeStaff.length} {t(lang, 'Staff', 'عملہ')}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {upcomingExams.length} upcoming · {exams.length} total exams
          </div>
        </button>
      </div>

      {/* Live Campus Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {t(lang, 'Monthly Fee Recovery', 'ماہانہ فیس ریکوری')} ({currentMonth})
            </span>
            <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
              {recoveryPct}%
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full transition-all"
              style={{width: `${recoveryPct}%`}}
            />
          </div>
          <div className="flex justify-between text-[11px] font-mono text-slate-500">
            <span>Collected: {formatPKR(monthChallanPaid || monthCollected)}</span>
            <span>Billed: {formatPKR(monthChallanBilled)}</span>
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {t(lang, "Today's Attendance Breakdown", 'آج کی حاضری کا خلاصہ')}
            </span>
            <span className="font-mono text-xs font-bold text-slate-600 dark:text-slate-300">
              {todayAtt.length} / {activeStudents.length} Marked
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
            {activeStudents.length > 0 && (
              <>
                <div
                  className="h-full bg-emerald-600"
                  style={{width: `${Math.round((onTimePresentToday / activeStudents.length) * 100)}%`}}
                />
                <div
                  className="h-full bg-sky-500"
                  style={{width: `${Math.round((lateToday / activeStudents.length) * 100)}%`}}
                />
                <div
                  className="h-full bg-amber-500"
                  style={{width: `${Math.round((leaveToday / activeStudents.length) * 100)}%`}}
                />
                <div
                  className="h-full bg-red-600"
                  style={{width: `${Math.round((absentToday / activeStudents.length) * 100)}%`}}
                />
              </>
            )}
          </div>
          <div className="flex flex-wrap justify-between gap-2 text-[11px] font-mono">
            <span className="text-emerald-700 dark:text-emerald-400">Present: {onTimePresentToday}</span>
            <span className="text-sky-600 dark:text-sky-400">Late: {lateToday}</span>
            <span className="text-amber-600">Leave: {leaveToday}</span>
            <span className="text-red-600 dark:text-red-400">Absent: {absentToday}</span>
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Award className="w-4 h-4 text-amber-600" />
              {latestExam ? `Top Holders — ${latestExam.className}` : 'Exam Merit Leaderboard'}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('result-cards')}
              className="text-[11px] font-semibold text-amber-600 hover:underline cursor-pointer"
            >
              Result Cards
            </button>
          </div>
          {topHolders.length === 0 ? (
            <p className="text-xs text-slate-500 pt-1">
              Enter examination marks to display live class merit position holders here.
            </p>
          ) : (
            <div className="space-y-1.5">
              {topHolders.map((h) => (
                <div key={h.student.id} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 truncate">
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-mono font-bold text-[10px]">
                      {ordinalSuffix(h.position)}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white truncate">{h.student.name}</span>
                  </div>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                    {h.percentage}% ({h.grade})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Real-DB Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {t(lang, 'Last 7 Days Attendance Trend', 'گزشتہ 7 دنوں کی حاضری')}
            </h3>
            <span className="text-[11px] font-mono text-slate-500">
              <span className="text-emerald-600 font-semibold">Present</span> ·{' '}
              <span className="text-red-600 font-semibold">Absent</span>
            </span>
          </div>
          <svg viewBox="0 0 320 120" className="w-full h-32">
            {last7DaysAttendance.map((d, i) => {
              const barW = 14;
              const xBase = 14 + i * 44;
              const pH = Math.round((d.present / maxAttBar) * 82);
              const aH = Math.round((d.absent / maxAttBar) * 82);
              return (
                <g key={d.dateKey}>
                  <rect x={xBase} y={92 - pH} width={barW} height={Math.max(2, pH)} rx={3} fill="#059669" />
                  <rect x={xBase + barW + 3} y={92 - aH} width={barW} height={Math.max(2, aH)} rx={3} fill="#dc2626" />
                  <text x={xBase + barW} y={110} textAnchor="middle" fontSize="9" fill="#64748b">
                    {d.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {t(lang, 'Monthly Fee Collection (Last 6 Months)', 'ماہانہ فیس وصولی گراف')}
            </h3>
            <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
              Today: {formatPKR(todayCollected)}
            </span>
          </div>
          <svg viewBox="0 0 320 120" className="w-full h-32">
            {last6MonthsFees.map((m, i) => {
              const barW = 28;
              const xBase = 18 + i * 50;
              const h = Math.round((m.total / maxFeeBar) * 82);
              return (
                <g key={m.monthKey}>
                  <rect x={xBase} y={92 - h} width={barW} height={Math.max(3, h)} rx={4} fill="#0B1F3A" />
                  <text x={xBase + barW / 2} y={Math.max(12, 88 - h)} textAnchor="middle" fontSize="8" fill="#d97706">
                    {m.total > 0 ? Math.round(m.total / 1000) + 'k' : '0'}
                  </text>
                  <text x={xBase + barW / 2} y={110} textAnchor="middle" fontSize="9" fill="#64748b">
                    {m.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Fee Receipts & Recent Admissions */}
        <div className="lg:col-span-2 space-y-6">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t(lang, 'Recent Fee Receipts', 'حالیہ فیس رسیدیں')}
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('payment-receipts')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 hover:text-amber-700 cursor-pointer"
              >
                View All <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {recentReceipts.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                No fee payments recorded yet. Go to Fee Management to collect fees.
              </div>
            ) : (
              <div className="overflow-x-auto mt-2">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                      <th className="py-2.5 pr-3 font-semibold">Receipt #</th>
                      <th className="py-2.5 pr-3 font-semibold">Student</th>
                      <th className="py-2.5 pr-3 font-semibold">Month</th>
                      <th className="py-2.5 pr-3 font-semibold">Method</th>
                      <th className="py-2.5 text-right font-semibold">Received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {recentReceipts.map((r) => {
                      const st = studentMap.get(r.studentId);
                      return (
                        <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                          <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-[#0B1F3A] dark:text-amber-300">
                            {r.receiptNo}
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {st?.name || `Student #${r.studentId}`}
                            </div>
                            <div className="text-xs text-slate-500">
                              {st?.className} · Roll {st?.rollNumber}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                            {r.monthKey}
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-slate-300">
                            {r.paymentMethod}
                          </td>
                          <td className="py-2.5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatPKR(r.amountReceived)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t(lang, 'Recent Admissions', 'حالیہ داخلے')}
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('students')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 hover:text-amber-700 cursor-pointer"
              >
                Directory <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {recentAdmissions.length === 0 ? (
              <p className="py-6 text-xs text-slate-500 text-center">No recent admissions recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 mt-1">
                {recentAdmissions.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onNavigate('students')}
                    className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 px-1 rounded cursor-pointer"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">{st.name}</div>
                      <div className="text-xs text-slate-500">
                        S/D of {st.fatherName} · {st.className} ({st.section}) · Roll {st.rollNumber}
                      </div>
                    </div>
                    <span className="font-mono text-xs text-slate-500">{st.admissionDate}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Class Strength + Upcoming Exams & Events */}
        <div className="space-y-6">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t(lang, 'Class Strength', 'جماعت وار تعداد')}
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('reports-hub')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 hover:text-amber-700 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Reports
              </button>
            </div>
            {classStrength.length === 0 ? (
              <p className="py-6 text-xs text-slate-500 text-center">No active students enrolled yet.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {classStrength.map((c) => (
                  <div key={c.className} className="flex items-center justify-between text-sm">
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{c.className}</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      {c.count}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t(lang, 'Upcoming Exams & Events', 'آنے والے امتحانات و ایونٹس')}
              </h3>
              <button
                type="button"
                onClick={() => onNavigate(upcomingExams.length > 0 ? 'examinations' : 'school-calendar')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 hover:text-amber-700 cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5" /> View
              </button>
            </div>
            <div className="mt-3 space-y-3">
              {upcomingExams.map((ex) => (
                <div key={`ex-${ex.id}`} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2">
                  <div className="font-semibold text-[#0B1F3A] dark:text-amber-300">{ex.name} ({ex.className})</div>
                  <div className="mt-0.5 text-slate-500 tabular-nums font-mono">
                    Exam: {ex.startDate} &ndash; {ex.endDate}
                  </div>
                </div>
              ))}
              {calendarEvents.slice(0, 3).map((ev) => (
                <div key={ev.id} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2.5 last:border-0 last:pb-0">
                  <div className="font-semibold text-slate-900 dark:text-white">{ev.title}</div>
                  <div className="mt-0.5 text-slate-500 tabular-nums">
                    {ev.eventDate} · {ev.category}
                  </div>
                </div>
              ))}
              {upcomingExams.length === 0 && calendarEvents.length === 0 && (
                <p className="text-xs text-slate-500 py-3">No upcoming exams or calendar events.</p>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">Data Safety &amp; Backups</h4>
                <p className="text-xs text-slate-500 mt-0.5">Download full JSON or SQLite snapshot anytime.</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('backup-restore')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-amber-400" /> Backup
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
