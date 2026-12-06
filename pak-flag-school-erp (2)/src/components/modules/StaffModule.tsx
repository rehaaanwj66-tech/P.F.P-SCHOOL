import React, {useMemo, useState} from 'react';
import {
  CreditCard,
  Download,
  Edit3,
  FileSpreadsheet,
  IdCard,
  Plus,
  Printer,
  Save,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {apiRequest} from '../../lib/api';
import {exportToExcel} from '../../lib/excel';
import {formatPKR} from '../../lib/i18n';
import {
  downloadReportPdf,
  downloadSalaryReceiptPdf,
  downloadStaffIdCardsPdf,
} from '../../lib/pdfEngine';
import type {
  AttendanceStatus,
  PaymentMethod,
  SchoolSettings,
  StaffAttendanceRecord,
  StaffMember,
  StaffSalary,
} from '../../types/erp';
import {
  ConfirmModal,
  PrintPreviewModal,
  SchoolLogoImg,
  StudentAvatar,
  readFileAsDataUrl,
} from '../common/UIPrimitives';

interface Props {
  activeView: 'teachers-staff' | 'staff-attendance' | 'salary-management';
  settings: SchoolSettings;
  staff: StaffMember[];
  staffAttendance: StaffAttendanceRecord[];
  staffSalaries: StaffSalary[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const StaffModule: React.FC<Props> = ({
  activeView,
  settings,
  staff,
  staffAttendance,
  staffSalaries,
  onRefresh,
  onToast,
}) => {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [name, setName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [address, setAddress] = useState('');
  const [mobile, setMobile] = useState('');
  const [qualification, setQualification] = useState('');
  const [designation, setDesignation] = useState('Teacher');
  const [joiningDate, setJoiningDate] = useState(new Date().toISOString().slice(0, 10));
  const [salary, setSalary] = useState(35000);
  const [subjectsText, setSubjectsText] = useState('');
  const [classesText, setClassesText] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<StaffMember | null>(null);

  // Staff Attendance
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attDraft, setAttDraft] = useState<Record<number, AttendanceStatus>>({});

  // Salary Payment
  const [salStaffId, setSalStaffId] = useState<number>(staff[0]?.id || 0);
  const [salMonth, setSalMonth] = useState(new Date().toISOString().slice(0, 7));
  const [salAllowances, setSalAllowances] = useState(0);
  const [salDeductions, setSalDeductions] = useState(0);
  const [salMethod, setSalMethod] = useState<PaymentMethod>('Cash');
  const [previewSalary, setPreviewSalary] = useState<StaffSalary | null>(null);
  const [editingSalary, setEditingSalary] = useState<StaffSalary | null>(null);
  const [editSalForm, setEditSalForm] = useState<{
    basicSalary: number;
    allowances: number;
    deductions: number;
    paymentDate: string;
    paymentMethod: PaymentMethod;
  }>({
    basicSalary: 0,
    allowances: 0,
    deductions: 0,
    paymentDate: '',
    paymentMethod: 'Cash',
  });
  const [savingSalary, setSavingSalary] = useState(false);

  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);

  const openEdit = (stf?: StaffMember) => {
    if (stf) {
      setEditing(stf);
      setName(stf.name);
      setFatherName(stf.fatherName || '');
      setAddress(stf.address || '');
      setMobile(stf.mobile);
      setQualification(stf.qualification);
      setDesignation(stf.designation);
      setJoiningDate(stf.joiningDate);
      setSalary(stf.salary);
      setSubjectsText(stf.subjects.join(', '));
      setClassesText(stf.assignedClasses.join(', '));
      setPhotoDataUrl(stf.photoDataUrl);
    } else {
      setEditing(null);
      setName('');
      setFatherName('');
      setAddress('');
      setMobile('');
      setQualification('');
      setDesignation('Subject Teacher');
      setJoiningDate(new Date().toISOString().slice(0, 10));
      setSalary(35000);
      setSubjectsText('');
      setClassesText('');
      setPhotoDataUrl('');
    }
    setShowForm(true);
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name,
      fatherName,
      address,
      mobile,
      qualification,
      designation,
      joiningDate,
      salary,
      photoDataUrl,
      subjects: subjectsText.split(',').map((x) => x.trim()).filter(Boolean),
      assignedClasses: classesText.split(',').map((x) => x.trim()).filter(Boolean),
      status: 'Active',
    };
    try {
      if (editing) {
        await apiRequest(`/api/staff/${editing.id}`, {method: 'PUT', body: JSON.stringify(payload)});
        onToast('success', `Updated staff profile for ${name}.`);
      } else {
        await apiRequest('/api/staff', {method: 'POST', body: JSON.stringify(payload)});
        onToast('success', `Added staff member ${name}.`);
      }
      setShowForm(false);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleDeleteStaff = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/staff/${deleteTarget.id}`, {method: 'DELETE'});
      onToast('success', `Deleted ${deleteTarget.name}.`);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleSaveStaffAttendance = async () => {
    const records = staff.map((s) => ({
      staffId: s.id,
      status:
        attDraft[s.id] ||
        staffAttendance.find((a) => a.staffId === s.id && a.date === attDate)?.status ||
        'Present',
    }));
    try {
      await apiRequest('/api/staff-attendance', {
        method: 'POST',
        body: JSON.stringify({date: attDate, records}),
      });
      onToast('success', `Saved staff attendance for ${attDate}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handlePaySalary = async (e: React.FormEvent) => {
    e.preventDefault();
    const stf = staffMap.get(salStaffId);
    if (!stf) return;
    try {
      const res = await apiRequest<{receiptNo: string; netSalary: number}>('/api/staff-salaries', {
        method: 'POST',
        body: JSON.stringify({
          staffId: stf.id,
          monthKey: salMonth,
          basicSalary: stf.salary,
          allowances: salAllowances,
          deductions: salDeductions,
          paymentDate: new Date().toISOString().slice(0, 10),
          paymentMethod: salMethod,
        }),
      });
      onToast('success', `Paid ${formatPKR(res.netSalary)} (${res.receiptNo}) to ${stf.name}.`);
      setSalAllowances(0);
      setSalDeductions(0);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const openEditSalaryModal = (sal: StaffSalary) => {
    setEditingSalary(sal);
    setEditSalForm({
      basicSalary: sal.basicSalary,
      allowances: sal.allowances,
      deductions: sal.deductions,
      paymentDate: sal.paymentDate,
      paymentMethod: sal.paymentMethod,
    });
  };

  const handleSaveSalaryEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSalary) return;
    setSavingSalary(true);
    try {
      await apiRequest(`/api/staff-salaries/${editingSalary.id}`, {
        method: 'PUT',
        body: JSON.stringify(editSalForm),
      });
      onToast('success', `Updated salary slip ${editingSalary.receiptNo}.`);
      setEditingSalary(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingSalary(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {activeView === 'staff-attendance'
              ? 'Staff Attendance & Leave Management'
              : activeView === 'salary-management'
                ? 'Staff Salary & Payroll Management'
                : 'Teachers & Staff Directory'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Faculty profiles, staff ID cards, daily attendance registers, and monthly salary slips.
          </p>
        </div>

        {activeView === 'teachers-staff' && (
          <div className="flex flex-wrap gap-2">
            {staff.length > 0 && (
              <button
                type="button"
                onClick={() => downloadStaffIdCardsPdf(staff, settings)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold cursor-pointer"
              >
                <IdCard className="w-4 h-4 text-[#0B1F3A] dark:text-amber-300" /> Staff ID Cards PDF
              </button>
            )}
            <button
              type="button"
              onClick={() => openEdit()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" /> Add Teacher / Staff
            </button>
          </div>
        )}
      </div>

      {/* Teachers & Staff Directory */}
      {activeView === 'teachers-staff' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-3 px-4">Staff Member</th>
                  <th className="py-3 px-3">Designation &amp; Qual.</th>
                  <th className="py-3 px-3">Subjects &amp; Classes</th>
                  <th className="py-3 px-3">Mobile</th>
                  <th className="py-3 px-3 text-right">Monthly Salary</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {staff.map((stf) => (
                  <tr key={stf.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <StudentAvatar photoDataUrl={stf.photoDataUrl} name={stf.name} size="sm" />
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">{stf.name}</div>
                          <div className="font-mono text-xs text-slate-500">
                            {stf.staffUid} · Joined {stf.joiningDate}
                            {stf.fatherName ? ` · S/D of ${stf.fatherName}` : ''}
                          </div>
                          {stf.address && (
                            <div className="text-[11px] text-slate-400 truncate max-w-[240px]">{stf.address}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <div className="font-semibold">{stf.designation}</div>
                      <div className="text-slate-500">{stf.qualification}</div>
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300">
                      <div>{stf.subjects.join(', ') || '-'}</div>
                      <div className="text-slate-500">{stf.assignedClasses.join(', ') || '-'}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs">{stf.mobile}</td>
                    <td className="py-3 px-3 text-right font-mono text-xs font-bold tabular-nums">
                      {formatPKR(stf.salary)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          title="Staff ID Card PDF"
                          onClick={() => downloadStaffIdCardsPdf([stf], settings)}
                          className="p-1.5 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <IdCard className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Edit Staff"
                          onClick={() => openEdit(stf)}
                          className="p-1.5 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Delete Staff"
                          onClick={() => setDeleteTarget(stf)}
                          className="p-1.5 rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Staff Attendance */}
      {activeView === 'staff-attendance' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <input
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-mono"
              />
              <button
                type="button"
                onClick={() =>
                  downloadReportPdf(
                    'Staff Monthly Attendance Report',
                    `Month: ${attDate.slice(0, 7)}`,
                    ['Staff ID', 'Name', 'Designation', 'Present Days', 'Absent', 'Leave'],
                    staff.map((stf) => {
                      const monthRecs = staffAttendance.filter(
                        (a) => a.staffId === stf.id && a.date.startsWith(attDate.slice(0, 7)),
                      );
                      return [
                        stf.staffUid,
                        stf.name,
                        stf.designation,
                        monthRecs.filter((m) => m.status === 'Present' || m.status === 'Late').length,
                        monthRecs.filter((m) => m.status === 'Absent').length,
                        monthRecs.filter((m) => m.status === 'Leave').length,
                      ];
                    }),
                    settings,
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Monthly Report PDF
              </button>
            </div>
            <button
              type="button"
              onClick={handleSaveStaffAttendance}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
            >
              <Save className="w-4 h-4" /> Save Staff Attendance
            </button>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold border-b border-slate-200 dark:border-slate-800">
                    <th className="py-3 px-4">Staff Member</th>
                    <th className="py-3 px-3">Designation</th>
                    <th className="py-3 px-4">Attendance Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {staff.map((s) => {
                    const saved = staffAttendance.find((a) => a.staffId === s.id && a.date === attDate);
                    const current = attDraft[s.id] || saved?.status || 'Present';
                    return (
                      <tr key={s.id}>
                        <td className="py-3 px-4 font-semibold">{s.name}</td>
                        <td className="py-3 px-3 text-xs text-slate-500">{s.designation}</td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1.5">
                            {(['Present', 'Absent', 'Leave', 'Late', 'Half Day'] as AttendanceStatus[]).map(
                              (opt) => (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() => setAttDraft((p) => ({...p, [s.id]: opt}))}
                                  className={`px-2.5 py-1 rounded-md border text-xs font-semibold cursor-pointer ${
                                    current === opt
                                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                                      : 'border-slate-300 dark:border-slate-700'
                                  }`}
                                >
                                  {opt}
                                </button>
                              ),
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Salary Management */}
      {activeView === 'salary-management' && (
        <div className="space-y-6">
          <form
            onSubmit={handlePaySalary}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <h3 className="text-sm font-bold">Pay Monthly Salary &amp; Issue Salary Slip</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Staff Member</label>
                <select
                  value={salStaffId}
                  onChange={(e) => setSalStaffId(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({formatPKR(s.salary)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Month</label>
                <input
                  type="month"
                  value={salMonth}
                  onChange={(e) => setSalMonth(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Allowances (+)</label>
                <input
                  type="number"
                  min={0}
                  value={salAllowances}
                  onChange={(e) => setSalAllowances(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Deductions (-)</label>
                <input
                  type="number"
                  min={0}
                  value={salDeductions}
                  onChange={(e) => setSalDeductions(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" /> Pay Salary
                </button>
              </div>
            </div>
          </form>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold">Salary Payment History ({staffSalaries.length})</h3>
              <button
                type="button"
                onClick={() =>
                  exportToExcel(
                    `PakFlag_Salary_Report_${salMonth}.xlsx`,
                    'Salaries',
                    staffSalaries.map((s) => ({
                      'Receipt No': s.receiptNo,
                      Staff: staffMap.get(s.staffId)?.name || `#${s.staffId}`,
                      Month: s.monthKey,
                      Basic: s.basicSalary,
                      Allowances: s.allowances,
                      Deductions: s.deductions,
                      'Net Paid': s.netSalary,
                      Date: s.paymentDate,
                      Method: s.paymentMethod,
                    })),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Export Excel
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold border-b border-slate-200 dark:border-slate-800">
                    <th className="py-3 px-4">Receipt #</th>
                    <th className="py-3 px-3">Staff Name</th>
                    <th className="py-3 px-3">Month</th>
                    <th className="py-3 px-3 text-right">Net Salary</th>
                    <th className="py-3 px-4 text-right">Slip Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {staffSalaries.map((sal) => {
                    const stf = staffMap.get(sal.staffId);
                    return (
                      <tr key={sal.id}>
                        <td className="py-3 px-4 font-mono text-xs font-semibold">{sal.receiptNo}</td>
                        <td className="py-3 px-3 font-medium">{stf?.name || `#${sal.staffId}`}</td>
                        <td className="py-3 px-3 font-mono text-xs">{sal.monthKey}</td>
                        <td className="py-3 px-3 text-right font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          {formatPKR(sal.netSalary)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              title="Edit Salary Slip"
                              onClick={() => openEditSalaryModal(sal)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setPreviewSalary(sal)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" /> Print
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadSalaryReceiptPdf(sal, stf, settings)}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" /> PDF
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {staffSalaries.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        No salary disbursements recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Staff Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveStaff}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
          >
            <h3 className="text-base font-bold">{editing ? 'Edit Staff Member' : 'Add New Staff Member'}</h3>
            <div className="flex items-center gap-4">
              <StudentAvatar photoDataUrl={photoDataUrl} name={name || 'Staff'} size="md" />
              <label className="cursor-pointer rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white">
                Upload Photo
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setPhotoDataUrl(await readFileAsDataUrl(f));
                  }}
                  className="hidden"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Father&apos;s Name</label>
                <input
                  type="text"
                  value={fatherName}
                  onChange={(e) => setFatherName(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Mobile *</label>
                <input
                  type="text"
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Home Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Designation *</label>
                <input
                  type="text"
                  required
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Qualification</label>
                <input
                  type="text"
                  value={qualification}
                  onChange={(e) => setQualification(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Joining Date</label>
                <input
                  type="date"
                  value={joiningDate}
                  onChange={(e) => setJoiningDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Monthly Salary (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={salary}
                  onChange={(e) => setSalary(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Subjects (comma-separated)</label>
                <input
                  type="text"
                  placeholder="English, Mathematics"
                  value={subjectsText}
                  onChange={(e) => setSubjectsText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Assigned Classes (comma-separated)</label>
                <input
                  type="text"
                  placeholder="Class 9, Class 10"
                  value={classesText}
                  onChange={(e) => setClassesText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                Save Staff
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Salary Receipt Preview */}
      <PrintPreviewModal
        open={Boolean(previewSalary)}
        title={`Salary Slip — ${previewSalary?.receiptNo || ''}`}
        onClose={() => setPreviewSalary(null)}
        onDownloadPdf={
          previewSalary
            ? () => downloadSalaryReceiptPdf(previewSalary, staffMap.get(previewSalary.staffId), settings)
            : undefined
        }
      >
        {previewSalary && (
          <div className="max-w-lg mx-auto border-2 border-[#0B1F3A] p-6 space-y-4">
            <div className="flex items-center gap-3 border-b-2 border-[#0B1F3A] pb-3">
              <SchoolLogoImg settings={settings} className="w-12 h-12" />
              <div>
                <h2 className="font-bold text-sm text-[#0B1F3A]">{settings.schoolName}</h2>
                <p className="text-xs font-bold text-amber-700">OFFICIAL SALARY PAY SLIP</p>
              </div>
            </div>
            <div className="text-xs font-mono space-y-1">
              <div>Receipt: {previewSalary.receiptNo} · Date: {previewSalary.paymentDate}</div>
              <div>Employee: {staffMap.get(previewSalary.staffId)?.name} ({staffMap.get(previewSalary.staffId)?.designation})</div>
              <div>Month: {previewSalary.monthKey} · Method: {previewSalary.paymentMethod}</div>
            </div>
            <table className="w-full border-collapse border border-slate-300 text-xs font-mono">
              <tbody>
                <tr><td className="border p-2">Basic Salary</td><td className="border p-2 text-right">{formatPKR(previewSalary.basicSalary)}</td></tr>
                <tr><td className="border p-2">Allowances</td><td className="border p-2 text-right">{formatPKR(previewSalary.allowances)}</td></tr>
                <tr><td className="border p-2">Deductions</td><td className="border p-2 text-right">-{formatPKR(previewSalary.deductions)}</td></tr>
                <tr className="font-bold bg-slate-100"><td className="border p-2">Net Paid Salary</td><td className="border p-2 text-right">{formatPKR(previewSalary.netSalary)}</td></tr>
              </tbody>
            </table>
          </div>
        )}
      </PrintPreviewModal>

      {/* Edit Salary Slip Modal */}
      {editingSalary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveSalaryEdit}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Edit Salary Slip — {editingSalary.receiptNo}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Basic Salary (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={editSalForm.basicSalary}
                  onChange={(e) => setEditSalForm({...editSalForm, basicSalary: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Allowances (+)</label>
                <input
                  type="number"
                  min={0}
                  value={editSalForm.allowances}
                  onChange={(e) => setEditSalForm({...editSalForm, allowances: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Deductions (-)</label>
                <input
                  type="number"
                  min={0}
                  value={editSalForm.deductions}
                  onChange={(e) => setEditSalForm({...editSalForm, deductions: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Payment Date</label>
                <input
                  type="date"
                  required
                  value={editSalForm.paymentDate}
                  onChange={(e) => setEditSalForm({...editSalForm, paymentDate: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Payment Method</label>
              <select
                value={editSalForm.paymentMethod}
                onChange={(e) => setEditSalForm({...editSalForm, paymentMethod: e.target.value as PaymentMethod})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="Cash">Cash</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="JazzCash">JazzCash</option>
                <option value="EasyPaisa">EasyPaisa</option>
                <option value="Cheque">Cheque</option>
              </select>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs font-mono">
              Net Payable:{' '}
              <strong>
                {formatPKR(Math.max(0, editSalForm.basicSalary + editSalForm.allowances - editSalForm.deductions))}
              </strong>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSalary(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSalary}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                {savingSalary ? 'Saving...' : 'Update Salary Slip'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Staff Member"
        message={`Permanently delete "${deleteTarget?.name}" (${deleteTarget?.staffUid})?`}
        confirmLabel="Delete"
        onConfirm={handleDeleteStaff}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
