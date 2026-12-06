import React, {useMemo, useState} from 'react';
import {
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import {apiRequest} from '../../lib/api';
import {exportToExcel} from '../../lib/excel';
import {computeExamResultsForClass} from '../../lib/grades';
import {formatPKR} from '../../lib/i18n';
import {downloadReportPdf} from '../../lib/pdfEngine';
import type {
  AttendanceRecord,
  Exam,
  ExamMark,
  FeeChallan,
  FeePayment,
  LedgerEntry,
  SchoolSettings,
  StaffAttendanceRecord,
  StaffMember,
  StaffSalary,
  Student,
} from '../../types/erp';
import {PrintPreviewModal, SchoolLogoImg} from '../common/UIPrimitives';

interface Props {
  activeView: 'accounts-ledger' | 'reports-hub';
  settings: SchoolSettings;
  students: Student[];
  attendance: AttendanceRecord[];
  feeChallans: FeeChallan[];
  feePayments: FeePayment[];
  staff: StaffMember[];
  staffAttendance: StaffAttendanceRecord[];
  staffSalaries: StaffSalary[];
  exams: Exam[];
  examMarks: ExamMark[];
  ledgerEntries: LedgerEntry[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

type ReportType =
  | 'student-list'
  | 'class-wise'
  | 'attendance'
  | 'absentee'
  | 'monthly-fee'
  | 'defaulter'
  | 'collection'
  | 'teacher-attendance'
  | 'salary'
  | 'examination'
  | 'result-analysis'
  | 'financial';

const REPORTS_LIST: Array<{id: ReportType; label: string}> = [
  {id: 'student-list', label: '1. Student List'},
  {id: 'class-wise', label: '2. Class-wise List'},
  {id: 'attendance', label: '3. Attendance Report'},
  {id: 'absentee', label: '4. Absentee Report'},
  {id: 'monthly-fee', label: '5. Monthly Fee Report'},
  {id: 'defaulter', label: '6. Defaulter Report'},
  {id: 'collection', label: '7. Collection Report'},
  {id: 'teacher-attendance', label: '8. Teacher Attendance'},
  {id: 'salary', label: '9. Salary Report'},
  {id: 'examination', label: '10. Examination Report'},
  {id: 'result-analysis', label: '11. Result Analysis'},
  {id: 'financial', label: '12. Financial Report'},
];

export const FinanceReportsModule: React.FC<Props> = ({
  activeView,
  settings,
  students,
  attendance,
  feeChallans,
  feePayments,
  staff,
  staffAttendance,
  staffSalaries,
  exams,
  examMarks,
  ledgerEntries,
  onRefresh,
  onToast,
}) => {
  // Ledger state
  const [entryType, setEntryType] = useState<'Income' | 'Expense'>('Expense');
  const [category, setCategory] = useState('Utilities');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState(0);
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState('');
  const [editingLedger, setEditingLedger] = useState<LedgerEntry | null>(null);
  const [savingLedger, setSavingLedger] = useState(false);

  // Reports Hub state
  const [reportType, setReportType] = useState<ReportType>('student-list');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('All');
  const [targetDate, setTargetDate] = useState(new Date().toISOString().slice(0, 10));
  const [targetMonth, setTargetMonth] = useState(new Date().toISOString().slice(0, 7));
  const [targetExamId, setTargetExamId] = useState<number>(exams[0]?.id || 0);
  const [previewOpen, setPreviewOpen] = useState(false);

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);

  const totalIncome = useMemo(
    () => ledgerEntries.filter((e) => e.entryType === 'Income').reduce((s, e) => s + e.amount, 0),
    [ledgerEntries],
  );
  const totalExpense = useMemo(
    () => ledgerEntries.filter((e) => e.entryType === 'Expense').reduce((s, e) => s + e.amount, 0),
    [ledgerEntries],
  );
  const netBalance = totalIncome - totalExpense;

  const handleAddLedger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0 || !description.trim()) {
      onToast('error', 'Description and positive amount are required.');
      return;
    }
    try {
      await apiRequest('/api/ledger', {
        method: 'POST',
        body: JSON.stringify({entryType, category, description, amount, entryDate, referenceNo}),
      });
      onToast('success', `Recorded ${entryType} entry of ${formatPKR(amount)}.`);
      setDescription('');
      setAmount(0);
      setReferenceNo('');
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleSaveLedgerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLedger) return;
    setSavingLedger(true);
    try {
      await apiRequest(`/api/ledger/${editingLedger.id}`, {
        method: 'PUT',
        body: JSON.stringify(editingLedger),
      });
      onToast('success', 'Updated ledger entry.');
      setEditingLedger(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingLedger(false);
    }
  };

  // Build active report dataset dynamically from real database records
  const activeReport = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchStudent = (s?: Student) =>
      !s ||
      ((classFilter === 'All' || s.className === classFilter) &&
        (!q ||
          s.name.toLowerCase().includes(q) ||
          s.rollNumber.toLowerCase().includes(q) ||
          s.studentUid.toLowerCase().includes(q)));

    let title = 'Report';
    let subtitle = '';
    let columns: string[] = [];
    let rows: Array<Array<string | number>> = [];
    let summaryLines: string[] = [];

    switch (reportType) {
      case 'student-list': {
        title = 'Student List Report';
        subtitle = `Class: ${classFilter} · Session ${settings.academicSession}`;
        columns = ['Student ID', 'Adm #', 'Roll #', 'Name', 'Father Name', 'Class', 'Mobile', 'Status'];
        const list = students.filter((s) => matchStudent(s));
        rows = list.map((s) => [
          s.studentUid,
          s.admissionNo,
          s.rollNumber,
          s.name,
          s.fatherName,
          `${s.className} (${s.section})`,
          s.fatherMobile,
          s.status,
        ]);
        summaryLines = [`Total Students: ${list.length}`];
        break;
      }
      case 'class-wise': {
        title = 'Class-wise Strength & Fee Report';
        subtitle = `Session ${settings.academicSession}`;
        columns = ['Class', 'Active Students', 'Boys', 'Girls', 'Monthly Tuition Potential (PKR)'];
        rows = settings.classes
          .map((cls) => {
            const list = students.filter((s) => s.status === 'Active' && s.className === cls);
            return [
              cls,
              list.length,
              list.filter((s) => s.gender === 'Male').length,
              list.filter((s) => s.gender === 'Female').length,
              list.reduce((sum, s) => sum + Math.max(0, s.monthlyFee - s.discount - s.scholarship), 0),
            ];
          })
          .filter((r) => Number(r[1]) > 0);
        summaryLines = [`Active Total: ${students.filter((s) => s.status === 'Active').length}`];
        break;
      }
      case 'attendance': {
        title = 'Daily Attendance Report';
        subtitle = `Date: ${targetDate} · Class: ${classFilter}`;
        columns = ['Roll #', 'Student Name', 'Class', 'Status', 'Check-in Time', 'Source'];
        const recs = attendance.filter((a) => {
          const st = studentMap.get(a.studentId);
          return a.date === targetDate && matchStudent(st);
        });
        rows = recs.map((r) => {
          const st = studentMap.get(r.studentId);
          return [
            st?.rollNumber || '-',
            st?.name || `#${r.studentId}`,
            st ? `${st.className} (${st.section})` : '-',
            r.status,
            r.checkInTime || '-',
            r.source.toUpperCase(),
          ];
        });
        summaryLines = [
          `Marked: ${recs.length}`,
          `Present/Late: ${recs.filter((r) => r.status === 'Present' || r.status === 'Late').length}`,
          `Absent: ${recs.filter((r) => r.status === 'Absent').length}`,
        ];
        break;
      }
      case 'absentee': {
        title = 'Absentee Report';
        subtitle = `Date: ${targetDate} · Class: ${classFilter}`;
        columns = ['Roll #', 'Student Name', 'Father Name', 'Class', 'Parent Mobile', 'SMS Dispatched'];
        const abs = attendance.filter((a) => {
          const st = studentMap.get(a.studentId);
          return a.date === targetDate && a.status === 'Absent' && matchStudent(st);
        });
        rows = abs.map((r) => {
          const st = studentMap.get(r.studentId);
          return [
            st?.rollNumber || '-',
            st?.name || `#${r.studentId}`,
            st?.fatherName || '-',
            st ? `${st.className} (${st.section})` : '-',
            st?.fatherMobile || '-',
            r.smsSent ? 'Yes' : 'Pending',
          ];
        });
        summaryLines = [`Total Absent: ${abs.length}`];
        break;
      }
      case 'monthly-fee': {
        title = 'Monthly Fee Report';
        subtitle = `Month: ${targetMonth} · Class: ${classFilter}`;
        columns = ['Challan #', 'Student', 'Class', 'Total (PKR)', 'Paid (PKR)', 'Balance (PKR)', 'Status'];
        const list = feeChallans.filter((c) => {
          const st = studentMap.get(c.studentId);
          return c.monthKey === targetMonth && matchStudent(st);
        });
        rows = list.map((c) => {
          const st = studentMap.get(c.studentId);
          return [
            c.challanNo,
            st?.name || `#${c.studentId}`,
            st?.className || '-',
            c.totalAmount,
            c.paidAmount,
            c.balanceAmount,
            c.status,
          ];
        });
        summaryLines = [
          `Billed: ${formatPKR(list.reduce((s, c) => s + c.totalAmount, 0))}`,
          `Collected: ${formatPKR(list.reduce((s, c) => s + c.paidAmount, 0))}`,
          `Balance: ${formatPKR(list.reduce((s, c) => s + c.balanceAmount, 0))}`,
        ];
        break;
      }
      case 'defaulter': {
        title = 'Fee Defaulter Report';
        subtitle = `Unpaid & Partial Challans · Class: ${classFilter}`;
        columns = ['Challan #', 'Student', 'Class', 'Father Mobile', 'Month', 'Due Date', 'Balance Due (PKR)'];
        const list = feeChallans.filter((c) => {
          const st = studentMap.get(c.studentId);
          return c.status !== 'Paid' && c.balanceAmount > 0 && matchStudent(st);
        });
        rows = list.map((c) => {
          const st = studentMap.get(c.studentId);
          return [
            c.challanNo,
            st?.name || `#${c.studentId}`,
            st?.className || '-',
            st?.fatherMobile || '-',
            c.monthKey,
            c.dueDate,
            c.balanceAmount,
          ];
        });
        summaryLines = [
          `Defaulters: ${list.length}`,
          `Total Outstanding: ${formatPKR(list.reduce((s, c) => s + c.balanceAmount, 0))}`,
        ];
        break;
      }
      case 'collection': {
        title = 'Fee Collection Report';
        subtitle = `Month: ${targetMonth} · Class: ${classFilter}`;
        columns = ['Receipt #', 'Date', 'Student', 'Class', 'Method', 'Amount Received (PKR)'];
        const list = feePayments.filter((p) => {
          const st = studentMap.get(p.studentId);
          return (p.monthKey === targetMonth || p.paymentDate.startsWith(targetMonth)) && matchStudent(st);
        });
        rows = list.map((p) => {
          const st = studentMap.get(p.studentId);
          return [
            p.receiptNo,
            p.paymentDate,
            st?.name || `#${p.studentId}`,
            st?.className || '-',
            p.paymentMethod,
            p.amountReceived,
          ];
        });
        summaryLines = [
          `Receipts: ${list.length}`,
          `Total Collected: ${formatPKR(list.reduce((s, p) => s + p.amountReceived, 0))}`,
        ];
        break;
      }
      case 'teacher-attendance': {
        title = 'Teacher & Staff Attendance Report';
        subtitle = `Date: ${targetDate}`;
        columns = ['Staff ID', 'Name', 'Designation', 'Status', 'Remarks'];
        rows = staff.map((s) => {
          const rec = staffAttendance.find((a) => a.staffId === s.id && a.date === targetDate);
          return [s.staffUid, s.name, s.designation, rec?.status || 'Not Marked', rec?.remarks || '-'];
        });
        break;
      }
      case 'salary': {
        title = 'Staff Salary Report';
        subtitle = `Month: ${targetMonth}`;
        columns = ['Receipt #', 'Staff Name', 'Month', 'Basic', 'Allowances', 'Deductions', 'Net Paid (PKR)'];
        const list = staffSalaries.filter((s) => s.monthKey === targetMonth);
        rows = list.map((s) => [
          s.receiptNo,
          staffMap.get(s.staffId)?.name || `#${s.staffId}`,
          s.monthKey,
          s.basicSalary,
          s.allowances,
          s.deductions,
          s.netSalary,
        ]);
        summaryLines = [`Total Payroll Paid: ${formatPKR(list.reduce((sum, s) => sum + s.netSalary, 0))}`];
        break;
      }
      case 'examination': {
        title = 'Examination Schedule & Marks Summary';
        subtitle = `Session ${settings.academicSession}`;
        columns = ['Exam Name', 'Class', 'Start Date', 'End Date', 'Subjects Count', 'Timings'];
        rows = exams.map((e) => [
          e.name,
          `${e.className} (${e.section})`,
          e.startDate,
          e.endDate,
          e.timetable.length,
          e.timings,
        ]);
        break;
      }
      case 'result-analysis': {
        const exam = exams.find((e) => e.id === targetExamId) || exams[0];
        title = exam ? `Result Analysis — ${exam.name}` : 'Result Analysis';
        subtitle = exam ? `${exam.className} (${exam.section})` : 'No exam selected';
        columns = ['Position', 'Roll #', 'Student Name', 'Total', 'Obtained', 'Percentage', 'Grade', 'Status'];
        if (exam) {
          const classStudents = students.filter(
            (s) => s.status === 'Active' && s.className === exam.className,
          );
          const results = computeExamResultsForClass(
            classStudents,
            exam,
            examMarks,
            settings.gradingRules,
            settings.passingPercentage,
          );
          rows = results
            .sort((a, b) => a.position - b.position)
            .map((r) => [
              r.position,
              r.student.rollNumber,
              r.student.name,
              r.totalMarks,
              r.obtainedMarks,
              `${r.percentage}%`,
              r.grade,
              r.pass ? 'PASS' : 'FAIL',
            ]);
          const passed = results.filter((r) => r.pass).length;
          summaryLines = [
            `Appeared: ${results.length}`,
            `Passed: ${passed}`,
            `Pass Rate: ${results.length > 0 ? Math.round((passed / results.length) * 100) : 0}%`,
          ];
        }
        break;
      }
      case 'financial': {
        title = 'School Financial Cashbook Report';
        subtitle = `All Recorded Income & Expense Entries`;
        columns = ['Date', 'Type', 'Category', 'Description', 'Reference', 'Amount (PKR)'];
        rows = ledgerEntries.map((e) => [
          e.entryDate,
          e.entryType,
          e.category,
          e.description,
          e.referenceNo || '-',
          e.amount,
        ]);
        summaryLines = [
          `Income: ${formatPKR(totalIncome)}`,
          `Expense: ${formatPKR(totalExpense)}`,
          `Net Balance: ${formatPKR(netBalance)}`,
        ];
        break;
      }
    }

    return {title, subtitle, columns, rows, summaryLines};
  }, [
    reportType,
    search,
    classFilter,
    targetDate,
    targetMonth,
    targetExamId,
    students,
    attendance,
    feeChallans,
    feePayments,
    staff,
    staffAttendance,
    staffSalaries,
    exams,
    examMarks,
    ledgerEntries,
    settings,
    studentMap,
    staffMap,
    totalIncome,
    totalExpense,
    netBalance,
  ]);

  const handleExportReportExcel = () => {
    const excelRows = activeReport.rows.map((r) => {
      const obj: Record<string, string | number> = {};
      activeReport.columns.forEach((col, i) => {
        obj[col] = r[i] ?? '';
      });
      return obj;
    });
    exportToExcel(`${activeReport.title.replace(/\s+/g, '_')}.xlsx`, 'Report', excelRows);
    onToast('success', `Exported ${activeReport.title} to Excel.`);
  };

  if (activeView === 'accounts-ledger') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Accounts &amp; Financial Ledger</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Automatically logs Fee Collections &amp; Staff Salaries plus custom school income/expenses.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                exportToExcel(
                  'PakFlag_Financial_Ledger.xlsx',
                  'Ledger',
                  ledgerEntries.map((e) => ({
                    Date: e.entryDate,
                    Type: e.entryType,
                    Category: e.category,
                    Description: e.description,
                    Reference: e.referenceNo,
                    Amount: e.amount,
                  })),
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Export Excel
            </button>
            <button
              type="button"
              onClick={() =>
                downloadReportPdf(
                  'School Financial Ledger',
                  `Session ${settings.academicSession}`,
                  ['Date', 'Type', 'Category', 'Description', 'Ref #', 'Amount (PKR)'],
                  ledgerEntries.map((e) => [
                    e.entryDate,
                    e.entryType,
                    e.category,
                    e.description,
                    e.referenceNo || '-',
                    e.amount,
                  ]),
                  settings,
                  [`Income: ${formatPKR(totalIncome)}`, `Expense: ${formatPKR(totalExpense)}`, `Net: ${formatPKR(netBalance)}`],
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Ledger PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
            <div className="text-xs text-slate-500">Total Income</div>
            <div className="mt-1 text-xl font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
              {formatPKR(totalIncome)}
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
            <div className="text-xs text-slate-500">Total Expenses</div>
            <div className="mt-1 text-xl font-bold font-mono text-red-600 dark:text-red-400 tabular-nums">
              {formatPKR(totalExpense)}
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
            <div className="text-xs text-slate-500">Net Cash Balance</div>
            <div className="mt-1 text-xl font-bold font-mono text-[#0B1F3A] dark:text-amber-300 tabular-nums">
              {formatPKR(netBalance)}
            </div>
          </div>
        </div>

        <form
          onSubmit={handleAddLedger}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Type</label>
            <select
              value={entryType}
              onChange={(e) => setEntryType(e.target.value as 'Income' | 'Expense')}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            >
              <option value="Expense">Expense</option>
              <option value="Income">Income</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Category</label>
            <input
              type="text"
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Description *</label>
            <input
              type="text"
              required
              placeholder="e.g. Electricity Bill, Books Purchase..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Amount (PKR) *</label>
            <input
              type="number"
              min={1}
              required
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 inline mr-1" /> Add Entry
          </button>
        </form>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold border-b border-slate-200 dark:border-slate-800">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Category &amp; Description</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {ledgerEntries.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2.5 px-4 font-mono text-xs">{e.entryDate}</td>
                    <td className="py-2.5 px-3 text-xs font-semibold">
                      <span className={e.entryType === 'Income' ? 'text-emerald-700' : 'text-red-600'}>
                        {e.entryType}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium">{e.description}</div>
                      <div className="text-xs text-slate-500">
                        {e.category} {e.referenceNo ? `· Ref: ${e.referenceNo}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs font-bold tabular-nums">
                      {formatPKR(e.amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Edit Entry"
                          onClick={() => setEditingLedger({...e})}
                          className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete Entry"
                          onClick={async () => {
                            await apiRequest(`/api/ledger/${e.id}`, {method: 'DELETE'});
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
              </tbody>
            </table>
          </div>
        </div>

        {/* Edit Ledger Entry Modal */}
        {editingLedger && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
            <form
              onSubmit={handleSaveLedgerEdit}
              className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Edit Financial Ledger Entry</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={editingLedger.entryDate}
                    onChange={(e) => setEditingLedger({...editingLedger, entryDate: e.target.value})}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Entry Type</label>
                  <select
                    value={editingLedger.entryType}
                    onChange={(e) =>
                      setEditingLedger({...editingLedger, entryType: e.target.value as 'Income' | 'Expense'})
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="Income">Income</option>
                    <option value="Expense">Expense</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Category *</label>
                  <input
                    type="text"
                    required
                    value={editingLedger.category}
                    onChange={(e) => setEditingLedger({...editingLedger, category: e.target.value})}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Amount (PKR) *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editingLedger.amount}
                    onChange={(e) => setEditingLedger({...editingLedger, amount: Number(e.target.value)})}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Description *</label>
                <input
                  type="text"
                  required
                  value={editingLedger.description}
                  onChange={(e) => setEditingLedger({...editingLedger, description: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Reference No</label>
                <input
                  type="text"
                  value={editingLedger.referenceNo || ''}
                  onChange={(e) => setEditingLedger({...editingLedger, referenceNo: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingLedger(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingLedger}
                  className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                >
                  {savingLedger ? 'Saving...' : 'Update Entry'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // REPORTS HUB
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Reports Hub (12 Live Reports)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Generated live from saved database records with Print, PDF, and Excel export.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Print Preview
          </button>
          <button
            type="button"
            onClick={() =>
              downloadReportPdf(
                activeReport.title,
                activeReport.subtitle,
                activeReport.columns,
                activeReport.rows,
                settings,
                activeReport.summaryLines,
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Download PDF
          </button>
          <button
            type="button"
            onClick={handleExportReportExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Export Excel
          </button>
        </div>
      </div>

      {/* Report Selector Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {REPORTS_LIST.map((rep) => (
          <button
            key={rep.id}
            type="button"
            onClick={() => setReportType(rep.id)}
            className={`rounded-lg px-3 py-2 text-left text-xs font-semibold border transition-colors cursor-pointer ${
              reportType === rep.id
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-amber-500'
            }`}
          >
            {rep.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by Student Name, Roll #, or ID..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
        >
          <option value="All">All Classes</option>
          {settings.classes.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <input
          type="date"
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
        />
        <input
          type="month"
          value={targetMonth}
          onChange={(e) => setTargetMonth(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
        />
        {reportType === 'result-analysis' && exams.length > 0 && (
          <select
            value={targetExamId}
            onChange={(e) => setTargetExamId(Number(e.target.value))}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} ({ex.className})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Report Data Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold">{activeReport.title}</h3>
            <p className="text-xs text-slate-500">{activeReport.subtitle}</p>
          </div>
          {activeReport.summaryLines.length > 0 && (
            <div className="text-xs font-mono font-semibold text-[#0B1F3A] dark:text-amber-300">
              {activeReport.summaryLines.join(' · ')}
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold border-b border-slate-200 dark:border-slate-800">
                {activeReport.columns.map((col) => (
                  <th key={col} className="py-3 px-4">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeReport.rows.length === 0 ? (
                <tr>
                  <td colSpan={activeReport.columns.length} className="py-10 text-center text-xs text-slate-500">
                    No matching records for the selected filters.
                  </td>
                </tr>
              ) : (
                activeReport.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="py-2.5 px-4 text-xs font-mono">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PrintPreviewModal
        open={previewOpen}
        title={activeReport.title}
        onClose={() => setPreviewOpen(false)}
        onDownloadPdf={() =>
          downloadReportPdf(
            activeReport.title,
            activeReport.subtitle,
            activeReport.columns,
            activeReport.rows,
            settings,
            activeReport.summaryLines,
          )
        }
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3 border-b-2 border-[#0B1F3A] pb-3">
            <SchoolLogoImg settings={settings} className="w-12 h-12" />
            <div>
              <h2 className="font-bold text-base text-[#0B1F3A]">{settings.schoolName}</h2>
              <p className="text-xs text-slate-600">{activeReport.title} · {activeReport.subtitle}</p>
            </div>
          </div>
          {activeReport.summaryLines.length > 0 && (
            <div className="text-xs font-mono font-bold">{activeReport.summaryLines.join(' | ')}</div>
          )}
          <table className="w-full border-collapse border border-slate-400 text-xs">
            <thead>
              <tr className="bg-[#0B1F3A] text-white">
                {activeReport.columns.map((col) => (
                  <th key={col} className="border p-1.5 text-left">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activeReport.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} className="border border-slate-300 p-1.5 font-mono">{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PrintPreviewModal>
    </div>
  );
};
