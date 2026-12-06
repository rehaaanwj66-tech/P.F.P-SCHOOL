import React, {useEffect, useMemo, useState} from 'react';
import {
  Bell,
  BookOpen,
  Calendar as CalendarIcon,
  Clock,
  Download,
  Edit3,
  Megaphone,
  MessageSquare,
  Plus,
  Send,
  Share2,
  Smartphone,
  Trash2,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {apiRequest} from '../../lib/api';
import {computeExamResultsForClass, ordinalSuffix} from '../../lib/grades';
import {formatPKR} from '../../lib/i18n';
import {
  detectAndRingNewNotices,
  getNotificationSoundEnabled,
  playNotificationRing,
  setNotificationSoundEnabled,
  subscribeNotificationSoundPreference,
} from '../../lib/notificationSound';
import {buildParentPortalShareUrl} from '../../lib/parentPortalService';
import {
  downloadResultCardsPdf,
  downloadTimetablePdf,
} from '../../lib/pdfEngine';
import {buildSampleParentsPortalData} from '../../lib/sampleData';
import type {
  AttendanceRecord,
  AuthUser,
  CalendarEvent,
  Exam,
  ExamMark,
  FeeChallan,
  FeePayment,
  HomeworkItem,
  SchoolSettings,
  SmsLog,
  StaffMember,
  Student,
  TimetableSlot,
} from '../../types/erp';
import {ParentsPortalView} from './PublicParentsPortal';
import {StudentAvatar} from '../common/UIPrimitives';

interface Props {
  activeView:
    | 'timetable'
    | 'homework'
    | 'sms-notifications'
    | 'parents-portal'
    | 'school-calendar';
  settings: SchoolSettings;
  authUser: AuthUser;
  students: Student[];
  staff: StaffMember[];
  attendance: AttendanceRecord[];
  feeChallans: FeeChallan[];
  feePayments: FeePayment[];
  exams: Exam[];
  examMarks: ExamMark[];
  timetable: TimetableSlot[];
  homework: HomeworkItem[];
  smsLogs: SmsLog[];
  calendarEvents: CalendarEvent[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NOTICE_CATEGORIES = [
  'Holiday Notice (چھٹی کا نوٹس)',
  'School Timing (اوقات کار)',
  'Exam Notice (امتحانی اطلاع)',
  'PTM Notice',
  'General Notice (عام اطلاع)',
];

export const AcademicsOpsModule: React.FC<Props> = ({
  activeView,
  settings,
  authUser,
  students,
  staff,
  attendance,
  feeChallans,
  feePayments,
  exams,
  examMarks,
  timetable,
  homework,
  smsLogs,
  calendarEvents,
  onRefresh,
  onToast,
}) => {
  // Timetable state
  const [ttClass, setTtClass] = useState(settings.classes[11] || settings.classes[0] || 'Class 9');
  const [ttSection, setTtSection] = useState(settings.sections[0] || 'A');
  const [ttDay, setTtDay] = useState('Monday');
  const [ttPeriod, setTtPeriod] = useState(1);
  const [ttStart, setTtStart] = useState('08:00');
  const [ttEnd, setTtEnd] = useState('08:45');
  const [ttSubject, setTtSubject] = useState(settings.subjects[0] || 'English');
  const [ttTeacherId, setTtTeacherId] = useState<number>(staff[0]?.id || 0);
  const [ttRoom, setTtRoom] = useState('Room 1');

  // Homework & Student Notice state
  const [hwComposerMode, setHwComposerMode] = useState<'homework' | 'notice'>('homework');
  const [hwClass, setHwClass] = useState(settings.classes[11] || settings.classes[0] || 'Class 9');
  const [hwSection, setHwSection] = useState(settings.sections[0] || 'A');
  const [hwSubject, setHwSubject] = useState(settings.subjects[0] || 'English');
  const [hwTitle, setHwTitle] = useState('');
  const [hwDesc, setHwDesc] = useState('');
  const [hwDue, setHwDue] = useState(new Date().toISOString().slice(0, 10));

  const [noticeClass, setNoticeClass] = useState('All Classes');
  const [noticeSection, setNoticeSection] = useState('All');
  const [noticeCategory, setNoticeCategory] = useState(NOTICE_CATEGORIES[0]);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeDesc, setNoticeDesc] = useState('');
  const [noticeDate, setNoticeDate] = useState(new Date().toISOString().slice(0, 10));

  // SMS state
  const [smsClass, setSmsClass] = useState('All');
  const [smsChannel, setSmsChannel] = useState<'SMS' | 'WhatsApp'>('SMS');
  const [smsBody, setSmsBody] = useState(
    'Dear Parent, kindly note school timings from 08:00 AM to 01:30 PM. Pak Flag Public School Saleem Khel Mianwali.',
  );

  // Parents Portal state (non-admin / unlinked parents default to Sample Mode)
  const [parentLookup, setParentLookup] = useState('');
  const [selectedParentStudentId, setSelectedParentStudentId] = useState<number>(
    authUser.linkedStudentId || students[0]?.id || 0,
  );
  const [parentSampleMode, setParentSampleMode] = useState<boolean>(
    authUser.role === 'parent' && !authUser.linkedStudentId,
  );
  const samplePortalData = useMemo(() => buildSampleParentsPortalData(), []);

  // Calendar state
  const [evTitle, setEvTitle] = useState('');
  const [evStart, setEvStart] = useState(new Date().toISOString().slice(0, 10));
  const [evEnd, setEvEnd] = useState(new Date().toISOString().slice(0, 10));
  const [evCategory, setEvCategory] = useState<CalendarEvent['category']>('Academic');
  const [evDesc, setEvDesc] = useState('');

  // Edit modals state
  const [editingSlot, setEditingSlot] = useState<TimetableSlot | null>(null);
  const [editingHomework, setEditingHomework] = useState<HomeworkItem | null>(null);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getNotificationSoundEnabled());

  useEffect(() => {
    return subscribeNotificationSoundPreference(setSoundEnabled);
  }, []);

  useEffect(() => {
    const noticeRows = [...homework]
      .filter((h) => h.itemType === 'notice')
      .sort((a, b) => b.id - a.id);
    if (noticeRows.length === 0) return;
    const latest = noticeRows[0];
    void detectAndRingNewNotices(
      'staff-notices',
      noticeRows.map((n) => n.id),
      {
        title: latest.title,
        body: latest.description || `${latest.subject} (${latest.dueDate})`,
      },
    );
  }, [homework]);

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setNotificationSoundEnabled(next);
    setSoundEnabled(next);
    onToast('info', next ? 'Notification sound enabled.' : 'Notification sound muted.');
  };

  const handleTestRing = async () => {
    const ok = await playNotificationRing({
      forceTest: true,
      title: 'Pak Flag School Alert Ring',
      body: 'Notification chime test succeeded.',
    });
    onToast(ok ? 'success' : 'info', ok ? 'Notification ring played!' : 'Tap again or check volume to hear the ring.');
  };

  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);

  // Timetable filtered
  const classTimetable = useMemo(
    () =>
      timetable
        .filter((t) => t.className === ttClass && t.section === ttSection)
        .sort((a, b) => DAYS.indexOf(a.dayOfWeek) - DAYS.indexOf(b.dayOfWeek) || a.periodNo - b.periodNo),
    [timetable, ttClass, ttSection],
  );

  const handleAddTimetableSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/timetable', {
        method: 'POST',
        body: JSON.stringify({
          className: ttClass,
          section: ttSection,
          dayOfWeek: ttDay,
          periodNo: ttPeriod,
          startTime: ttStart,
          endTime: ttEnd,
          subject: ttSubject,
          teacherId: ttTeacherId || null,
          room: ttRoom,
        }),
      });
      onToast('success', 'Added timetable period.');
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleAddHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/homework', {
        method: 'POST',
        body: JSON.stringify({
          itemType: 'homework',
          className: hwClass,
          section: hwSection,
          subject: hwSubject,
          title: hwTitle,
          description: hwDesc,
          dueDate: hwDue,
        }),
      });
      onToast('success', `Assigned homework for ${hwClass} (${hwSection}).`);
      setHwTitle('');
      setHwDesc('');
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleAddNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/homework', {
        method: 'POST',
        body: JSON.stringify({
          itemType: 'notice',
          className: noticeClass,
          section: noticeSection,
          subject: noticeCategory,
          title: noticeTitle,
          description: noticeDesc,
          dueDate: noticeDate,
        }),
      });
      onToast('success', `Published student notice for ${noticeClass}.`);
      setNoticeTitle('');
      setNoticeDesc('');
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleBroadcastSms = async (e: React.FormEvent) => {
    e.preventDefault();
    const targets = students.filter(
      (s) => s.status === 'Active' && (smsClass === 'All' || s.className === smsClass),
    );
    if (targets.length === 0) {
      onToast('error', 'No active students in selected class.');
      return;
    }
    try {
      const res = await apiRequest<{count: number; hasGateway: boolean; sentViaGateway: number}>('/api/sms', {
        method: 'POST',
        body: JSON.stringify({
          recipients: targets.map((s) => ({
            name: s.fatherName,
            phone: smsChannel === 'WhatsApp' ? s.whatsappNumber || s.fatherMobile : s.fatherMobile,
            message: smsBody.replace(/\{studentName\}/g, s.name).replace(/\{className\}/g, s.className),
            channel: smsChannel,
            studentId: s.id,
          })),
        }),
      });
      onToast(
        'success',
        res.hasGateway
          ? `Dispatched ${res.sentViaGateway}/${res.count} messages via SMS gateway.`
          : `Prepared & logged ${res.count} ${smsChannel} notifications.`,
      );
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/calendar', {
        method: 'POST',
        body: JSON.stringify({
          title: evTitle,
          eventDate: evStart,
          endDate: evEnd,
          category: evCategory,
          description: evDesc,
        }),
      });
      onToast('success', `Added event "${evTitle}" to School Calendar.`);
      setEvTitle('');
      setEvDesc('');
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleSaveSlotEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSlot) return;
    try {
      await apiRequest(`/api/timetable/${editingSlot.id}`, {
        method: 'PUT',
        body: JSON.stringify(editingSlot),
      });
      onToast('success', 'Updated timetable period.');
      setEditingSlot(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleSaveHomeworkEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingHomework) return;
    try {
      await apiRequest(`/api/homework/${editingHomework.id}`, {
        method: 'PUT',
        body: JSON.stringify(editingHomework),
      });
      onToast(
        'success',
        editingHomework.itemType === 'notice'
          ? 'Updated student notice.'
          : 'Updated homework assignment.',
      );
      setEditingHomework(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleSaveEventEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent) return;
    try {
      await apiRequest(`/api/calendar/${editingEvent.id}`, {
        method: 'PUT',
        body: JSON.stringify(editingEvent),
      });
      onToast('success', 'Updated school calendar event.');
      setEditingEvent(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  // Parents Portal resolved student
  const parentStudents = useMemo(() => {
    const q = parentLookup.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.studentUid.toLowerCase().includes(q) ||
        s.admissionNo.toLowerCase().includes(q) ||
        s.fatherMobile.toLowerCase().includes(q),
    );
  }, [students, parentLookup]);

  const portalStudent = useMemo(
    () =>
      students.find((s) => s.id === selectedParentStudentId) ||
      parentStudents[0] ||
      null,
    [students, parentStudents, selectedParentStudentId],
  );

  return (
    <div className="space-y-6">
      {/* TIMETABLE */}
      {activeView === 'timetable' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">Class Timetable Builder</h2>
              <p className="text-xs text-slate-500 mt-0.5">Assign weekly periods, teachers, and rooms.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={ttClass}
                onChange={(e) => setTtClass(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
              >
                {settings.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                value={ttSection}
                onChange={(e) => setTtSection(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
              >
                {settings.sections.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => downloadTimetablePdf(ttClass, ttSection, classTimetable, staffMap, settings)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download Timetable PDF
              </button>
            </div>
          </div>

          <form
            onSubmit={handleAddTimetableSlot}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 items-end"
          >
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Day</label>
              <select
                value={ttDay}
                onChange={(e) => setTtDay(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
              >
                {DAYS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Period</label>
              <input
                type="number"
                min={1}
                max={10}
                value={ttPeriod}
                onChange={(e) => setTtPeriod(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Start</label>
              <input
                type="time"
                value={ttStart}
                onChange={(e) => setTtStart(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">End</label>
              <input
                type="time"
                value={ttEnd}
                onChange={(e) => setTtEnd(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Subject</label>
              <select
                value={ttSubject}
                onChange={(e) => setTtSubject(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
              >
                {settings.subjects.map((sub) => (
                  <option key={sub} value={sub}>{sub}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Teacher</label>
              <select
                value={ttTeacherId}
                onChange={(e) => setTtTeacherId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
              >
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Room</label>
              <input
                type="text"
                value={ttRoom}
                onChange={(e) => setTtRoom(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 inline mr-1" /> Add Period
            </button>
          </form>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold border-b border-slate-200 dark:border-slate-800">
                    <th className="py-3 px-4">Day</th>
                    <th className="py-3 px-3">Period</th>
                    <th className="py-3 px-3">Time</th>
                    <th className="py-3 px-3">Subject</th>
                    <th className="py-3 px-3">Teacher</th>
                    <th className="py-3 px-3">Room</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {classTimetable.map((slot) => (
                    <tr key={slot.id}>
                      <td className="py-2.5 px-4 font-semibold">{slot.dayOfWeek}</td>
                      <td className="py-2.5 px-3 font-mono text-xs">Period {slot.periodNo}</td>
                      <td className="py-2.5 px-3 font-mono text-xs">
                        <Clock className="w-3.5 h-3.5 inline mr-1 text-slate-400" />
                        {slot.startTime} - {slot.endTime}
                      </td>
                      <td className="py-2.5 px-3 font-medium">{slot.subject}</td>
                      <td className="py-2.5 px-3 text-xs">
                        {slot.teacherId ? staffMap.get(slot.teacherId)?.name || '-' : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-xs">{slot.room}</td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Edit Period"
                            onClick={() => setEditingSlot({...slot})}
                            className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Delete Period"
                            onClick={async () => {
                              await apiRequest(`/api/timetable/${slot.id}`, {method: 'DELETE'});
                              await onRefresh();
                            }}
                            className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {classTimetable.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                        No timetable periods configured for {ttClass} ({ttSection}) yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* HOMEWORK & STUDENT NOTICES */}
      {activeView === 'homework' && (() => {
        const canEditDiary = authUser.role !== 'parent';
        const noticeItems = [...homework]
          .filter((h) => h.itemType === 'notice')
          .sort((a, b) => b.id - a.id);
        const homeworkTasks = [...homework]
          .filter((h) => h.itemType !== 'notice')
          .sort((a, b) => b.id - a.id);

        return (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Homework &amp; Student Notice Board
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assign class homework tasks or publish separate student notices (e.g. tomorrow&apos;s holiday / اہم اطلاع) so children and parents can read them clearly.
                </p>
              </div>
              {canEditDiary && (
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 self-start">
                  <button
                    type="button"
                    onClick={() => setHwComposerMode('homework')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                      hwComposerMode === 'homework'
                        ? 'bg-[#0B1F3A] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" /> Homework Task
                  </button>
                  <button
                    type="button"
                    onClick={() => setHwComposerMode('notice')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                      hwComposerMode === 'notice'
                        ? 'bg-amber-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Megaphone className="w-3.5 h-3.5" /> Student Notice (چھٹی / اطلاع)
                  </button>
                </div>
              )}
            </div>

            {canEditDiary && hwComposerMode === 'homework' && (
              <form
                onSubmit={handleAddHomework}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A] dark:text-amber-300">
                  <BookOpen className="w-4 h-4" />
                  <span>New Class Homework Assignment</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <select
                    value={hwClass}
                    onChange={(e) => setHwClass(e.target.value)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    {settings.classes.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    value={hwSection}
                    onChange={(e) => setHwSection(e.target.value)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    {settings.sections.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                  <select
                    value={hwSubject}
                    onChange={(e) => setHwSubject(e.target.value)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    {settings.subjects.map((sub) => (
                      <option key={sub} value={sub}>{sub}</option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={hwDue}
                    onChange={(e) => setHwDue(e.target.value)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <input
                  type="text"
                  required
                  dir="auto"
                  placeholder="Homework Title (e.g., Chapter 4 Exercise 4.2)"
                  value={hwTitle}
                  onChange={(e) => setHwTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <textarea
                  rows={2}
                  dir="auto"
                  placeholder="Homework instructions (English or Urdu)..."
                  value={hwDesc}
                  onChange={(e) => setHwDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" /> Assign Homework
                  </button>
                </div>
              </form>
            )}

            {canEditDiary && hwComposerMode === 'notice' && (
              <form
                onSubmit={handleAddNotice}
                className="rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border-2 border-amber-300 dark:border-amber-800 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                    <Megaphone className="w-4 h-4 text-amber-600" />
                    <span>New Student Notice / Holiday Announcement (طلباء کے لیے الگ نوٹس)</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setNoticeCategory(NOTICE_CATEGORIES[0]);
                        setNoticeTitle('Tomorrow School Holiday — کل اسکول میں چھٹی ہوگی');
                        setNoticeDesc(
                          'All students are informed that tomorrow the school will remain closed. تمام طلباء کو مطلع کیا جاتا ہے کہ کل اسکول میں چھٹی ہوگی۔',
                        );
                      }}
                      className="rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
                    >
                      + Preset: Tomorrow Holiday (کل چھٹی)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNoticeCategory(NOTICE_CATEGORIES[1]);
                        setNoticeTitle('School Timing Notice — اوقات کار کی اطلاع');
                        setNoticeDesc(
                          `School timings are ${settings.schoolStartTime} to ${settings.schoolEndTime}. All students must arrive on time in proper uniform.`,
                        );
                      }}
                      className="rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
                    >
                      + Preset: School Timing
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Target Class
                    </label>
                    <select
                      value={noticeClass}
                      onChange={(e) => setNoticeClass(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                    >
                      <option value="All Classes">All Classes (تمام کلاسز)</option>
                      {settings.classes.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Section
                    </label>
                    <select
                      value={noticeSection}
                      onChange={(e) => setNoticeSection(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                    >
                      <option value="All">All Sections</option>
                      {settings.sections.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Notice Type
                    </label>
                    <select
                      value={noticeCategory}
                      onChange={(e) => setNoticeCategory(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                    >
                      {NOTICE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Notice / Effective Date
                    </label>
                    <input
                      type="date"
                      value={noticeDate}
                      onChange={(e) => setNoticeDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>
                <input
                  type="text"
                  required
                  dir="auto"
                  placeholder="Notice Heading (e.g., Tomorrow School Holiday / کل اسکول میں چھٹی ہوگی)"
                  value={noticeTitle}
                  onChange={(e) => setNoticeTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-semibold"
                />
                <textarea
                  rows={3}
                  required
                  dir="auto"
                  placeholder="Write clear message in Urdu or English so students can read it easily..."
                  value={noticeDesc}
                  onChange={(e) => setNoticeDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                  >
                    <Megaphone className="w-4 h-4" /> Publish Notice to Notice Board
                  </button>
                </div>
              </form>
            )}

            {/* Separate Student & Parent Notice Board */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-amber-600" />
                  <span>Student &amp; Parent Notice Board (طلباء کے لیے اہم نوٹس)</span>
                  <span className="font-mono text-xs text-slate-500">({noticeItems.length})</span>
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleSound}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                  >
                    {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-600" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
                    <span>Sound: {soundEnabled ? 'On' : 'Off'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTestRing()}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300 cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>Test Ring</span>
                  </button>
                  {canEditDiary && hwComposerMode !== 'notice' && (
                    <button
                      type="button"
                      onClick={() => setHwComposerMode('notice')}
                      className="text-xs font-semibold text-amber-600 hover:underline cursor-pointer"
                    >
                      + Post New Notice
                    </button>
                  )}
                </div>
              </div>

              {noticeItems.length === 0 ? (
                <div className="rounded-xl bg-amber-50/40 dark:bg-slate-900 border border-dashed border-amber-300 dark:border-slate-700 p-5 text-xs text-slate-600 dark:text-slate-400">
                  No student notices posted yet. Use the &ldquo;Student Notice (چھٹی / اطلاع)&rdquo; button above to announce holidays, timings, or important instructions for students.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {noticeItems.map((notice) => (
                    <div
                      key={notice.id}
                      className="rounded-xl bg-amber-50 dark:bg-amber-950/25 border-2 border-amber-300 dark:border-amber-800 p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                            <span className="px-2 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900/60">
                              {notice.subject}
                            </span>
                            <span>
                              {notice.className}
                              {notice.section && notice.section !== 'All' ? ` (${notice.section})` : ''}
                            </span>
                            <span className="font-mono text-slate-600 dark:text-slate-400">
                              · {notice.dueDate}
                            </span>
                          </div>
                          <h4 dir="auto" className="text-base font-bold text-slate-900 dark:text-white mt-1.5">
                            {notice.title}
                          </h4>
                        </div>
                        {canEditDiary && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              title="Edit Notice"
                              onClick={() => setEditingHomework({...notice, itemType: 'notice'})}
                              className="p-1 text-slate-600 dark:text-slate-300 hover:bg-amber-200/60 dark:hover:bg-slate-800 rounded cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete Notice"
                              onClick={async () => {
                                await apiRequest(`/api/homework/${notice.id}`, {method: 'DELETE'});
                                await onRefresh();
                              }}
                              className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      {notice.description && (
                        <p dir="auto" className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                          {notice.description}
                        </p>
                      )}
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                        Posted by {notice.assignedBy}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Class Homework Tasks */}
            <div className="space-y-3 pt-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#0B1F3A] dark:text-sky-400" />
                <span>Class Homework Tasks (روزانہ ہوم ورک)</span>
                <span className="font-mono text-xs text-slate-500">({homeworkTasks.length})</span>
              </h3>
              {homeworkTasks.length === 0 ? (
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
                  No class homework tasks assigned yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {homeworkTasks.map((hw) => (
                    <div
                      key={hw.id}
                      className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="text-xs font-semibold text-amber-600">
                            {hw.className} ({hw.section}) · {hw.subject} · Due {hw.dueDate}
                          </div>
                          <h4 dir="auto" className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                            {hw.title}
                          </h4>
                        </div>
                        {canEditDiary && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              title="Edit Homework"
                              onClick={() => setEditingHomework({...hw, itemType: 'homework'})}
                              className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete Homework"
                              onClick={async () => {
                                await apiRequest(`/api/homework/${hw.id}`, {method: 'DELETE'});
                                await onRefresh();
                              }}
                              className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      <p dir="auto" className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">
                        {hw.description}
                      </p>
                      <div className="text-[11px] text-slate-400">Assigned by {hw.assignedBy}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        );
      })()}

      {/* SMS & NOTIFICATIONS */}
      {activeView === 'sms-notifications' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">SMS &amp; WhatsApp Notifications</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Broadcast circulars, fee reminders, or exam schedules in English &amp; Urdu.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleSound}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-600" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
                <span>Notification Sound: {soundEnabled ? 'On' : 'Off'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleTestRing()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Test Ring / Sound</span>
              </button>
            </div>
          </div>

          <form
            onSubmit={handleBroadcastSms}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Target Audience</label>
                <select
                  value={smsClass}
                  onChange={(e) => setSmsClass(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="All">All Active Parents</option>
                  {settings.classes.map((c) => (
                    <option key={c} value={c}>{c} Parents</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Channel</label>
                <select
                  value={smsChannel}
                  onChange={(e) => setSmsChannel(e.target.value as 'SMS' | 'WhatsApp')}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="SMS">SMS (Gateway or Phone SMS App)</option>
                  <option value="WhatsApp">WhatsApp</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                Message (Supports {'{studentName}'} and {'{className}'} placeholders)
              </label>
              <textarea
                rows={3}
                required
                value={smsBody}
                onChange={(e) => setSmsBody(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500">
                {settings.smsGatewayUrl
                  ? `Gateway Active: ${settings.smsGatewayUrl}`
                  : 'No SMS gateway URL configured in Settings — messages will be logged & prepared for manual device dispatch.'}
              </span>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                <Send className="w-4 h-4" /> Send / Log Notification
              </button>
            </div>
          </form>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 font-bold text-sm">
              Notification Dispatch Log ({smsLogs.length})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
              {smsLogs.map((log) => (
                <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold">
                      {log.recipientName} (<span className="font-mono">{log.recipientPhone}</span>) · {log.channel}
                    </div>
                    <div className="text-slate-600 dark:text-slate-300 mt-1">{log.message}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                      {log.status}
                    </span>
                    <a
                      href={
                        log.channel === 'WhatsApp'
                          ? `https://wa.me/${log.recipientPhone.replace(/[^\d]/g, '')}?text=${encodeURIComponent(log.message)}`
                          : `sms:${log.recipientPhone.replace(/[^\d+]/g, '')}?body=${encodeURIComponent(log.message)}`
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 font-semibold hover:bg-slate-50"
                    >
                      {log.channel === 'WhatsApp' ? <MessageSquare className="w-3 h-3" /> : <Smartphone className="w-3 h-3" />}
                      Open App
                    </a>
                  </div>
                </div>
              ))}
              {smsLogs.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-500">No SMS/WhatsApp logs yet.</div>
              )}
            </div>
          </div>
        </>
      )}

      {/* PARENTS PORTAL */}
      {activeView === 'parents-portal' && (() => {
        const useSample =
          parentSampleMode || (authUser.role === 'parent' && !authUser.linkedStudentId);
        if (useSample) {
          return (
            <ParentsPortalView
              data={samplePortalData}
              isSampleMode
              canToggleSampleMode={Boolean(authUser.linkedStudentId) || authUser.role !== 'parent'}
              onToggleSampleMode={setParentSampleMode}
              onToast={onToast}
            />
          );
        }
        return (
          <div className="space-y-4">
            {authUser.role !== 'parent' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
                <input
                  type="text"
                  value={parentLookup}
                  onChange={(e) => setParentLookup(e.target.value)}
                  placeholder="Lookup by Student Name, ID, or Mobile..."
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={portalStudent?.id || ''}
                    onChange={(e) => setSelectedParentStudentId(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold"
                  >
                    {parentStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.className}) — {s.studentUid}
                      </option>
                    ))}
                  </select>
                  {portalStudent && (
                    <button
                      type="button"
                      onClick={async () => {
                        const url = buildParentPortalShareUrl(portalStudent.studentUid);
                        try {
                          if (navigator.share) {
                            await navigator.share({
                              title: `Parents Portal — ${portalStudent.name}`,
                              text: `Open Pak Flag Parents Portal for ${portalStudent.name} (Student ID: ${portalStudent.studentUid}).`,
                              url,
                            });
                            return;
                          }
                        } catch {
                          // fallback clipboard
                        }
                        try {
                          await navigator.clipboard?.writeText(url);
                          onToast('success', `Copied direct Parent Portal link for ${portalStudent.studentUid}`);
                        } catch {
                          onToast('info', `Parent Portal Link: ${url}`);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share Parent Link</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setParentSampleMode(true)}
                    className="rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 cursor-pointer"
                  >
                    Sample (Farzi) Mode
                  </button>
                </div>
              </div>
            )}
            <ParentsPortalView
              data={{
                version: '2.0.0',
                exportedAt: new Date().toISOString(),
                schoolName: settings.schoolName,
                settings,
                students: authUser.role === 'parent' ? students : parentStudents,
                attendance,
                feeChallans,
                feePayments,
                staff,
                staffAttendance: [],
                staffSalaries: [],
                exams,
                examMarks,
                certificates: [],
                timetable,
                homework,
                smsLogs,
                ledgerEntries: [],
                calendarEvents,
                auditLogs: [],
              }}
              isSampleMode={false}
              lockedStudentId={authUser.role === 'parent' ? authUser.linkedStudentId || null : portalStudent?.id || null}
              canToggleSampleMode={authUser.role === 'parent' || authUser.role === 'admin'}
              onToggleSampleMode={setParentSampleMode}
              onToast={onToast}
            />
          </div>
        );
      })()}

      {/* SCHOOL CALENDAR */}
      {activeView === 'school-calendar' && (
        <div className="space-y-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              School Calendar ({settings.academicSession})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Schedule holidays, examinations, parent-teacher meetings, and academic events.
            </p>
          </div>

          <form
            onSubmit={handleAddEvent}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
          >
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Event Title *</label>
              <input
                type="text"
                required
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                placeholder="e.g. Annual Sports Day"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Start Date</label>
              <input
                type="date"
                value={evStart}
                onChange={(e) => {
                  setEvStart(e.target.value);
                  setEvEnd(e.target.value);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Category</label>
              <select
                value={evCategory}
                onChange={(e) => setEvCategory(e.target.value as CalendarEvent['category'])}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="Academic">Academic</option>
                <option value="Exam">Exam</option>
                <option value="Holiday">Holiday</option>
                <option value="Parent-Teacher">Parent-Teacher</option>
                <option value="Sports">Sports</option>
                <option value="Meeting">Meeting</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Notes</label>
              <input
                type="text"
                value={evDesc}
                onChange={(e) => setEvDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
            >
              <CalendarIcon className="w-3.5 h-3.5 inline mr-1" /> Add Event
            </button>
          </form>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {calendarEvents.map((ev) => (
              <div key={ev.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="font-bold text-sm text-slate-900 dark:text-white">{ev.title}</div>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">
                    {ev.eventDate} {ev.endDate !== ev.eventDate ? `to ${ev.endDate}` : ''} · {ev.category}
                  </div>
                  {ev.description && <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{ev.description}</p>}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    title="Edit Event"
                    onClick={() => setEditingEvent({...ev})}
                    className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Delete Event"
                    onClick={async () => {
                      await apiRequest(`/api/calendar/${ev.id}`, {method: 'DELETE'});
                      await onRefresh();
                    }}
                    className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Edit Timetable Period Modal */}
      {editingSlot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveSlotEdit}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Edit Timetable Period — {editingSlot.className} ({editingSlot.section})
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Day</label>
                <select
                  value={editingSlot.dayOfWeek}
                  onChange={(e) => setEditingSlot({...editingSlot, dayOfWeek: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {DAYS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Period #</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={editingSlot.periodNo}
                  onChange={(e) => setEditingSlot({...editingSlot, periodNo: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Start Time</label>
                <input
                  type="time"
                  value={editingSlot.startTime}
                  onChange={(e) => setEditingSlot({...editingSlot, startTime: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">End Time</label>
                <input
                  type="time"
                  value={editingSlot.endTime}
                  onChange={(e) => setEditingSlot({...editingSlot, endTime: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Subject</label>
                <select
                  value={editingSlot.subject}
                  onChange={(e) => setEditingSlot({...editingSlot, subject: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {settings.subjects.map((sub) => (
                    <option key={sub} value={sub}>{sub}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Teacher</label>
                <select
                  value={editingSlot.teacherId || ''}
                  onChange={(e) =>
                    setEditingSlot({...editingSlot, teacherId: e.target.value ? Number(e.target.value) : null})
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="">Unassigned</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Room</label>
              <input
                type="text"
                value={editingSlot.room}
                onChange={(e) => setEditingSlot({...editingSlot, room: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSlot(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                Update Period
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Homework / Student Notice Modal */}
      {editingHomework && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveHomeworkEdit}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {editingHomework.itemType === 'notice' ? 'Edit Student Notice' : 'Edit Homework Assignment'}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Entry Type</label>
                <select
                  value={editingHomework.itemType === 'notice' ? 'notice' : 'homework'}
                  onChange={(e) => {
                    const nextType = e.target.value === 'notice' ? 'notice' : 'homework';
                    setEditingHomework({
                      ...editingHomework,
                      itemType: nextType,
                      className:
                        nextType === 'notice'
                          ? editingHomework.className || 'All Classes'
                          : editingHomework.className === 'All Classes'
                            ? settings.classes[0] || 'Class 9'
                            : editingHomework.className,
                      section:
                        nextType === 'notice'
                          ? editingHomework.section || 'All'
                          : editingHomework.section === 'All'
                            ? settings.sections[0] || 'A'
                            : editingHomework.section,
                      subject:
                        nextType === 'notice'
                          ? NOTICE_CATEGORIES.includes(editingHomework.subject)
                            ? editingHomework.subject
                            : NOTICE_CATEGORIES[0]
                          : settings.subjects.includes(editingHomework.subject)
                            ? editingHomework.subject
                            : settings.subjects[0] || 'English',
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="homework">Homework Task</option>
                  <option value="notice">Student Notice (چھٹی / اطلاع)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {editingHomework.itemType === 'notice' ? 'Notice Date' : 'Due Date'}
                </label>
                <input
                  type="date"
                  required
                  value={editingHomework.dueDate}
                  onChange={(e) => setEditingHomework({...editingHomework, dueDate: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Class</label>
                <select
                  value={editingHomework.className}
                  onChange={(e) => setEditingHomework({...editingHomework, className: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {editingHomework.itemType === 'notice' && (
                    <option value="All Classes">All Classes (تمام کلاسز)</option>
                  )}
                  {settings.classes.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Section</label>
                <select
                  value={editingHomework.section}
                  onChange={(e) => setEditingHomework({...editingHomework, section: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {editingHomework.itemType === 'notice' && <option value="All">All Sections</option>}
                  {settings.sections.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                {editingHomework.itemType === 'notice' ? 'Notice Category' : 'Subject'}
              </label>
              <select
                value={editingHomework.subject}
                onChange={(e) => setEditingHomework({...editingHomework, subject: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                {(editingHomework.itemType === 'notice' ? NOTICE_CATEGORIES : settings.subjects).map((sub) => (
                  <option key={sub} value={sub}>{sub}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Title *</label>
              <input
                type="text"
                required
                dir="auto"
                value={editingHomework.title}
                onChange={(e) => setEditingHomework({...editingHomework, title: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                {editingHomework.itemType === 'notice' ? 'Notice Message' : 'Description'}
              </label>
              <textarea
                rows={3}
                dir="auto"
                value={editingHomework.description}
                onChange={(e) => setEditingHomework({...editingHomework, description: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingHomework(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                {editingHomework.itemType === 'notice' ? 'Update Notice' : 'Update Homework'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Calendar Event Modal */}
      {editingEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveEventEdit}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Edit School Calendar Event</h3>
            <div>
              <label className="block text-xs font-semibold mb-1">Event Title *</label>
              <input
                type="text"
                required
                value={editingEvent.title}
                onChange={(e) => setEditingEvent({...editingEvent, title: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Start Date</label>
                <input
                  type="date"
                  required
                  value={editingEvent.eventDate}
                  onChange={(e) => setEditingEvent({...editingEvent, eventDate: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">End Date</label>
                <input
                  type="date"
                  required
                  value={editingEvent.endDate}
                  onChange={(e) => setEditingEvent({...editingEvent, endDate: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Category</label>
              <select
                value={editingEvent.category}
                onChange={(e) =>
                  setEditingEvent({...editingEvent, category: e.target.value as CalendarEvent['category']})
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="Academic">Academic</option>
                <option value="Exam">Exam</option>
                <option value="Holiday">Holiday</option>
                <option value="Parent-Teacher">Parent-Teacher</option>
                <option value="Sports">Sports</option>
                <option value="Meeting">Meeting</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Description</label>
              <textarea
                rows={2}
                value={editingEvent.description}
                onChange={(e) => setEditingEvent({...editingEvent, description: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                Update Event
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
