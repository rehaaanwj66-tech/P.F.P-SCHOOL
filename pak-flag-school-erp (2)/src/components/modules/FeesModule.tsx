import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  Copy,
  CreditCard,
  Download,
  Edit3,
  FileSpreadsheet,
  MessageSquare,
  Phone,
  Plus,
  Printer,
  Receipt,
  Search,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {apiRequest} from '../../lib/api';
import {exportToExcel} from '../../lib/excel';
import {formatPKR} from '../../lib/i18n';
import {
  type ChallanPrintMode,
  downloadFeeChallansPdf,
  downloadFeeReceiptsPdf,
  triggerPdfShare,
} from '../../lib/pdfEngine';
import type {
  FeeChallan,
  FeePayment,
  PaymentMethod,
  SchoolSettings,
  Student,
} from '../../types/erp';
import {ConfirmModal, PrintPreviewModal, SchoolLogoImg} from '../common/UIPrimitives';

interface Props {
  activeView: 'fee-management' | 'fee-challans' | 'payment-receipts';
  settings: SchoolSettings;
  students: Student[];
  feeChallans: FeeChallan[];
  feePayments: FeePayment[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const FeesModule: React.FC<Props> = ({
  activeView,
  settings,
  students,
  feeChallans,
  feePayments,
  onRefresh,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('All');
  const [monthKey, setMonthKey] = useState(new Date().toISOString().slice(0, 7));

  useEffect(() => {
    const onSetSearch = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (typeof detail === 'string') {
        setSearch(detail);
      }
    };
    window.addEventListener('pakflag:set-fee-search', onSetSearch);
    return () => window.removeEventListener('pakflag:set-fee-search', onSetSearch);
  }, []);

  // Challan Generator Form
  const [genScope, setGenScope] = useState<'individual' | 'class' | 'all'>('class');
  const [genStudentId, setGenStudentId] = useState<number>(students[0]?.id || 0);
  const [genClass, setGenClass] = useState(settings.classes[0] || 'Class 1');
  const [genDueDate, setGenDueDate] = useState(`${new Date().toISOString().slice(0, 7)}-10`);
  const [genExamFee, setGenExamFee] = useState(0);
  const [genAnnualFee, setGenAnnualFee] = useState(0);
  const [genOtherCharges, setGenOtherCharges] = useState(0);
  const [genLateFee, setGenLateFee] = useState(0);
  const [genApplyAutoLate, setGenApplyAutoLate] = useState(false);
  const [generating, setGenerating] = useState(false);

  // Batch Print / Selection state
  const [challanPrintMode, setChallanPrintMode] = useState<ChallanPrintMode>('individual-2copy');
  const [receiptPerPage, setReceiptPerPage] = useState<1 | 2 | 4>(2);
  const [selectedChallanIds, setSelectedChallanIds] = useState<number[]>([]);
  const [selectedReceiptIds, setSelectedReceiptIds] = useState<number[]>([]);
  const [selectedClassesBatch, setSelectedClassesBatch] = useState<string[]>([]);
  const [showMultiClassFilter, setShowMultiClassFilter] = useState(false);

  // Payment Collection Modal
  const [payChallan, setPayChallan] = useState<FeeChallan | null>(null);
  const [payStudentId, setPayStudentId] = useState<number>(students[0]?.id || 0);
  const [payAmount, setPayAmount] = useState(0);
  const [payDiscount, setPayDiscount] = useState(0);
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Cash');
  const [payRemarks, setPayRemarks] = useState('');
  const [showCollectModal, setShowCollectModal] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const payIdempotencyKeyRef = useRef<string>('');

  // Previews, Prepared Fee SMS & Delete
  const [previewChallans, setPreviewChallans] = useState<FeeChallan[] | null>(null);
  const [previewReceipts, setPreviewReceipts] = useState<FeePayment[] | null>(null);
  const [deleteChallan, setDeleteChallan] = useState<FeeChallan | null>(null);
  const [ledgerStudentId, setLedgerStudentId] = useState<number | null>(null);
  const [copiedSms, setCopiedSms] = useState(false);
  const [preparedFeeSms, setPreparedFeeSms] = useState<{
    studentId: number;
    studentName: string;
    fatherName: string;
    className: string;
    rollNumber: string;
    receiptNo: string;
    monthKey: string;
    amountReceived: number;
    remainingBalance: number;
    paymentDate: string;
    phone: string;
    lang: 'en' | 'ur';
    message: string;
  } | null>(null);

  // Edit Challan Modal
  const [editingChallan, setEditingChallan] = useState<FeeChallan | null>(null);
  const [editChallanForm, setEditChallanForm] = useState({
    dueDate: '',
    tuitionFee: 0,
    admissionFee: 0,
    examFee: 0,
    annualFee: 0,
    otherCharges: 0,
    previousBalance: 0,
    discount: 0,
    scholarship: 0,
  });
  const [savingChallan, setSavingChallan] = useState(false);

  // Edit Payment Receipt Modal
  const [editingPayment, setEditingPayment] = useState<FeePayment | null>(null);
  const [editPaymentForm, setEditPaymentForm] = useState<{
    paymentDate: string;
    paymentMethod: PaymentMethod;
    remarks: string;
  }>({
    paymentDate: '',
    paymentMethod: 'Cash',
    remarks: '',
  });
  const [savingPayment, setSavingPayment] = useState(false);

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const filteredChallans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return feeChallans
      .filter((c) => {
        const st = studentMap.get(c.studentId);
        if (selectedClassesBatch.length > 0) {
          if (!st || !selectedClassesBatch.includes(st.className)) return false;
        } else if (classFilter !== 'All' && st?.className !== classFilter) {
          return false;
        }
        if (!q) return true;
        return (
          c.challanNo.toLowerCase().includes(q) ||
          (st?.name.toLowerCase().includes(q) ?? false) ||
          (st?.rollNumber.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => b.id - a.id);
  }, [feeChallans, studentMap, classFilter, selectedClassesBatch, search]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return feePayments
      .filter((p) => {
        const st = studentMap.get(p.studentId);
        if (selectedClassesBatch.length > 0) {
          if (!st || !selectedClassesBatch.includes(st.className)) return false;
        } else if (classFilter !== 'All' && st?.className !== classFilter) {
          return false;
        }
        if (!q) return true;
        return (
          p.receiptNo.toLowerCase().includes(q) ||
          (st?.name.toLowerCase().includes(q) ?? false) ||
          (st?.rollNumber.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => b.id - a.id);
  }, [feePayments, studentMap, classFilter, selectedClassesBatch, search]);

  const targetBatchChallans = useMemo(() => {
    if (selectedChallanIds.length === 0) return filteredChallans;
    return filteredChallans.filter((c) => selectedChallanIds.includes(c.id));
  }, [filteredChallans, selectedChallanIds]);

  const targetBatchReceipts = useMemo(() => {
    if (selectedReceiptIds.length === 0) return filteredPayments;
    return filteredPayments.filter((p) => selectedReceiptIds.includes(p.id));
  }, [filteredPayments, selectedReceiptIds]);

  const defaulters = useMemo(() => {
    const byStudent = new Map<number, number>();
    for (const c of feeChallans) {
      if (c.status !== 'Paid' && c.balanceAmount > 0) {
        byStudent.set(c.studentId, (byStudent.get(c.studentId) || 0) + c.balanceAmount);
      }
    }
    return Array.from(byStudent.entries())
      .map(([studentId, balance]) => ({student: studentMap.get(studentId), studentId, balance}))
      .filter((d) => d.student);
  }, [feeChallans, studentMap]);

  const handleGenerateChallans = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    try {
      const res = await apiRequest<{created: number}>('/api/fee-challans/generate', {
        method: 'POST',
        body: JSON.stringify({
          scope: genScope,
          studentId: genStudentId,
          className: genClass,
          monthKey,
          dueDate: genDueDate,
          examFee: genExamFee,
          annualFee: genAnnualFee,
          otherCharges: genOtherCharges,
          lateFee: genLateFee,
          applyAutoLateFee: genApplyAutoLate,
        }),
      });
      onToast('success', `Generated ${res.created} monthly fee challans for ${monthKey}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  const openCollectModal = (challan: FeeChallan | null, fallbackStudentId?: number) => {
    payIdempotencyKeyRef.current =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setPayChallan(challan);
    setPayStudentId(challan?.studentId || fallbackStudentId || students[0]?.id || 0);
    setPayAmount(challan?.balanceAmount || 0);
    setPayDiscount(0);
    setPayRemarks(challan ? `Payment for ${challan.challanNo}` : 'Advance / Direct Fee Payment');
    setShowCollectModal(true);
  };

  const buildFeeReceiptSmsMessage = (
    lang: 'en' | 'ur',
    details: {
      studentName: string;
      className: string;
      rollNumber: string;
      receiptNo: string;
      monthKey: string;
      amountReceived: number;
      remainingBalance: number;
    },
  ) => {
    if (lang === 'ur') {
      return `السلام علیکم! ${details.studentName} (${details.className}، رول نمبر ${details.rollNumber}) کی ماہ ${details.monthKey} کی فیس مبلغ ${details.amountReceived.toLocaleString()} روپے وصول ہو گئی ہے (رسید نمبر ${details.receiptNo})۔ بقایا رقم: ${details.remainingBalance.toLocaleString()} روپے۔ شکریہ — ${settings.schoolName}`;
    }
    return `Assalam-o-Alaikum, Fee of PKR ${details.amountReceived.toLocaleString()} received for ${details.studentName} (${details.className}, Roll ${details.rollNumber}) — Receipt #${details.receiptNo} (${details.monthKey}). Remaining Balance: PKR ${details.remainingBalance.toLocaleString()}. Thank you — ${settings.schoolName}.`;
  };

  const openPreparedFeeSms = (details: {
    student: Student | undefined;
    studentId: number;
    receiptNo: string;
    monthKey: string;
    amountReceived: number;
    remainingBalance: number;
    paymentDate: string;
  }) => {
    const st = details.student;
    const studentName = st?.name || `Student #${details.studentId}`;
    const className = st?.className || '-';
    const rollNumber = st?.rollNumber || '-';
    const defaultLang: 'en' | 'ur' = 'en';
    const message = buildFeeReceiptSmsMessage(defaultLang, {
      studentName,
      className,
      rollNumber,
      receiptNo: details.receiptNo,
      monthKey: details.monthKey,
      amountReceived: details.amountReceived,
      remainingBalance: details.remainingBalance,
    });
    setCopiedSms(false);
    setPreparedFeeSms({
      studentId: details.studentId,
      studentName,
      fatherName: st?.fatherName || 'Parent',
      className,
      rollNumber,
      receiptNo: details.receiptNo,
      monthKey: details.monthKey,
      amountReceived: details.amountReceived,
      remainingBalance: details.remainingBalance,
      paymentDate: details.paymentDate,
      phone: st?.fatherMobile || st?.whatsappNumber || '',
      lang: defaultLang,
      message,
    });
  };

  const logPreparedFeeSmsDispatch = async (channel: 'SMS' | 'WhatsApp') => {
    if (!preparedFeeSms) return;
    try {
      await apiRequest('/api/sms', {
        method: 'POST',
        body: JSON.stringify({
          recipients: [
            {
              name: preparedFeeSms.fatherName,
              phone: preparedFeeSms.phone,
              message: preparedFeeSms.message,
              channel,
              studentId: preparedFeeSms.studentId,
            },
          ],
        }),
      });
    } catch {
      // manual SMS/WhatsApp link should still proceed smoothly
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (collecting) return;
    if (payAmount <= 0) {
      onToast('error', 'Amount received must be greater than zero.');
      return;
    }
    setCollecting(true);
    try {
      const targetMonthKey = payChallan?.monthKey || monthKey;
      const res = await apiRequest<{id: number; receiptNo: string; remainingBalance: number}>('/api/fee-payments', {
        method: 'POST',
        body: JSON.stringify({
          challanId: payChallan?.id ?? null,
          studentId: payStudentId,
          monthKey: targetMonthKey,
          amountReceived: payAmount,
          discountGiven: payDiscount,
          paymentDate: payDate,
          paymentMethod: payMethod,
          remarks: payRemarks,
          idempotencyKey: payIdempotencyKeyRef.current,
        }),
      });
      payIdempotencyKeyRef.current = '';
      const st = studentMap.get(payStudentId);
      onToast(
        'success',
        `Receipt ${res.receiptNo} created! SMS & WhatsApp receipt ready on screen.`,
      );
      setShowCollectModal(false);
      openPreparedFeeSms({
        student: st,
        studentId: payStudentId,
        receiptNo: res.receiptNo,
        monthKey: targetMonthKey,
        amountReceived: payAmount,
        remainingBalance: res.remainingBalance,
        paymentDate: payDate,
      });
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setCollecting(false);
    }
  };

  const handleDeleteChallanConfirmed = async () => {
    if (!deleteChallan) return;
    try {
      await apiRequest(`/api/fee-challans/${deleteChallan.id}`, {method: 'DELETE'});
      onToast('success', `Deleted challan ${deleteChallan.challanNo}.`);
      setDeleteChallan(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const openEditChallanModal = (ch: FeeChallan) => {
    setEditingChallan(ch);
    setEditChallanForm({
      dueDate: ch.dueDate,
      tuitionFee: ch.tuitionFee,
      admissionFee: ch.admissionFee,
      examFee: ch.examFee,
      annualFee: ch.annualFee,
      otherCharges: ch.otherCharges,
      previousBalance: ch.previousBalance,
      discount: ch.discount,
      scholarship: ch.scholarship,
    });
  };

  const handleSaveChallanEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingChallan) return;
    setSavingChallan(true);
    try {
      await apiRequest(`/api/fee-challans/${editingChallan.id}`, {
        method: 'PUT',
        body: JSON.stringify(editChallanForm),
      });
      onToast('success', `Updated fee challan ${editingChallan.challanNo}.`);
      setEditingChallan(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingChallan(false);
    }
  };

  const openEditPaymentModal = (p: FeePayment) => {
    setEditingPayment(p);
    setEditPaymentForm({
      paymentDate: p.paymentDate,
      paymentMethod: p.paymentMethod,
      remarks: p.remarks || '',
    });
  };

  const handleSavePaymentEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPayment) return;
    setSavingPayment(true);
    try {
      await apiRequest(`/api/fee-payments/${editingPayment.id}`, {
        method: 'PUT',
        body: JSON.stringify(editPaymentForm),
      });
      onToast('success', `Updated receipt ${editingPayment.receiptNo}.`);
      setEditingPayment(null);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingPayment(false);
    }
  };

  const handleSendWhatsAppReminder = async (
    st: Student | undefined,
    balance: number,
    monthStr: string,
    dueDateStr: string,
  ) => {
    if (!st) return;
    const rawPhone = (st.whatsappNumber || st.fatherMobile || '').replace(/[^\d+]/g, '');
    if (!rawPhone) {
      onToast('error', `No mobile/WhatsApp number saved for ${st.name}.`);
      return;
    }
    const template =
      settings.smsTemplates?.feeReminderEn ||
      'Assalam-o-Alaikum, Fee Reminder for {studentName} ({month}): Balance PKR {balance} due on {dueDate}.';
    const message = template
      .replace(/\{studentName\}/g, st.name)
      .replace(/\{month\}/g, monthStr)
      .replace(/\{balance\}/g, balance.toLocaleString())
      .replace(/\{dueDate\}/g, dueDateStr);

    try {
      await apiRequest('/api/sms', {
        method: 'POST',
        body: JSON.stringify({
          recipients: [
            {
              name: st.fatherName,
              phone: rawPhone,
              message,
              channel: 'WhatsApp',
              studentId: st.id,
            },
          ],
        }),
      });
      onToast('info', `WhatsApp fee reminder logged for ${st.name}. Opening WhatsApp...`);
      window.location.href = `https://wa.me/${rawPhone.replace('+', '')}?text=${encodeURIComponent(message)}`;
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const exportFeeExcel = () => {
    exportToExcel(
      `PakFlag_Fee_Challans_${monthKey}.xlsx`,
      'Fee Challans',
      filteredChallans.map((c) => {
        const st = studentMap.get(c.studentId);
        return {
          'Challan No': c.challanNo,
          Student: st?.name || `#${c.studentId}`,
          Class: st?.className || '',
          Roll: st?.rollNumber || '',
          Month: c.monthKey,
          'Total Amount': c.totalAmount,
          'Paid Amount': c.paidAmount,
          Balance: c.balanceAmount,
          Status: c.status,
          'Due Date': c.dueDate,
        };
      }),
    );
    onToast('success', 'Exported Fee Challans to Excel.');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {activeView === 'fee-challans'
              ? 'Fee Challans Generator'
              : activeView === 'payment-receipts'
                ? 'Official Payment Receipts'
                : 'Fee Management & Collection'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Monthly tuition, admission, examination &amp; annual fee tracking with automatic receipts and ledger.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportFeeExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Export Excel
          </button>
          <button
            type="button"
            onClick={() => openCollectModal(null)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Collect Fee / Advance
          </button>
        </div>
      </div>

      {/* Challan Generator Card (Shown on Fee Challans and Fee Management) */}
      {activeView !== 'payment-receipts' && (
        <form
          onSubmit={handleGenerateChallans}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Generate Monthly Fee Challans
            </h3>
            {filteredChallans.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={challanPrintMode}
                  onChange={(e) => setChallanPrintMode(e.target.value as ChallanPrintMode)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="individual-2copy">A4 Portrait — 2-Copy (Parent + School)</option>
                  <option value="2-per-page">A4 — 2 Challans Per Page</option>
                  <option value="4-per-page">A4 — 4 Challans Per Page</option>
                  <option value="1-per-page">A4 — 1 Full Challan Per Page</option>
                  <option value="3copy-landscape">A4 Landscape — 3 Copies (Bank/School/Student)</option>
                </select>
                {selectedChallanIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedChallanIds([])}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    Clear ({selectedChallanIds.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewChallans(targetBatchChallans)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Preview ({targetBatchChallans.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void downloadFeeChallansPdf(targetBatchChallans, studentMap, settings, {mode: challanPrintMode})
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF ({targetBatchChallans.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void triggerPdfShare(() =>
                      downloadFeeChallansPdf(targetBatchChallans, studentMap, settings, {mode: challanPrintMode}),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" /> Share
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Generation Scope</label>
              <select
                value={genScope}
                onChange={(e) => setGenScope(e.target.value as 'individual' | 'class' | 'all')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="individual">Individual Student</option>
                <option value="class">Entire Class</option>
                <option value="all">All Active Students</option>
              </select>
            </div>

            {genScope === 'individual' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Student</label>
                <select
                  value={genStudentId}
                  onChange={(e) => setGenStudentId(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.className})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {genScope === 'class' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Target Class</label>
                <select
                  value={genClass}
                  onChange={(e) => setGenClass(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {settings.classes.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Month</label>
              <input
                type="month"
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Due Date</label>
              <input
                type="date"
                value={genDueDate}
                onChange={(e) => setGenDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Exam / Annual / Other</label>
              <div className="flex gap-1">
                <input
                  type="number"
                  min={0}
                  placeholder="Exam"
                  value={genExamFee}
                  onChange={(e) => setGenExamFee(Number(e.target.value))}
                  className="w-1/3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-xs font-mono"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Annual"
                  value={genAnnualFee}
                  onChange={(e) => setGenAnnualFee(Number(e.target.value))}
                  className="w-1/3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-xs font-mono"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Other"
                  value={genOtherCharges}
                  onChange={(e) => setGenOtherCharges(Number(e.target.value))}
                  className="w-1/3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={generating}
                className="w-full rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
              >
                {generating ? 'Generating...' : 'Generate Challans'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
            <div className="flex items-center gap-2">
              <label className="font-semibold text-slate-500">Late Fee Fine (PKR):</label>
              <input
                type="number"
                min={0}
                value={genLateFee}
                onChange={(e) => setGenLateFee(Number(e.target.value))}
                className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs font-mono"
              />
            </div>
            <label className="inline-flex items-center gap-2 font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={genApplyAutoLate}
                onChange={(e) => setGenApplyAutoLate(e.target.checked)}
              />
              Auto-Apply Overdue Late Fee ({formatPKR(settings.lateFeePerDay || 0)}/day if unpaid past due date)
            </label>
          </div>
        </form>
      )}

      {/* Search & Class Filter */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              data-shortcut-target="fee-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Student Name, Challan #, Receipt #, or Roll Number..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-16 py-2 text-sm"
            />
            <kbd className="hidden sm:inline-flex items-center rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
              Ctrl+F
            </kbd>
          </div>
          <select
            value={classFilter}
            disabled={selectedClassesBatch.length > 0}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-50"
          >
            <option value="All">All Classes</option>
            {settings.classes.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowMultiClassFilter((v) => !v)}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
              selectedClassesBatch.length > 0
                ? 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          >
            Multi-Class {selectedClassesBatch.length > 0 ? `(${selectedClassesBatch.length})` : ''}
          </button>
        </div>

        {showMultiClassFilter && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <span className="font-semibold text-slate-500 mr-1">Filter Classes:</span>
            {settings.classes.map((cls) => {
              const checked = selectedClassesBatch.includes(cls);
              return (
                <label
                  key={cls}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 cursor-pointer ${
                    checked
                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelectedClassesBatch((prev) =>
                        e.target.checked ? [...prev, cls] : prev.filter((c) => c !== cls),
                      )
                    }
                  />
                  <span>{cls}</span>
                </label>
              );
            })}
            {selectedClassesBatch.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedClassesBatch([])}
                className="text-red-600 font-semibold hover:underline ml-2 cursor-pointer"
              >
                Clear Classes
              </button>
            )}
          </div>
        )}
      </div>

      {/* Challans Table */}
      {activeView !== 'payment-receipts' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-3 px-3 w-10">
                    <input
                      type="checkbox"
                      title="Select all visible challans"
                      checked={
                        filteredChallans.length > 0 &&
                        filteredChallans.every((c) => selectedChallanIds.includes(c.id))
                      }
                      onChange={(e) =>
                        setSelectedChallanIds(
                          e.target.checked ? filteredChallans.map((c) => c.id) : [],
                        )
                      }
                    />
                  </th>
                  <th className="py-3 px-4">Challan #</th>
                  <th className="py-3 px-3">Student</th>
                  <th className="py-3 px-3">Month / Due</th>
                  <th className="py-3 px-3 text-right">Total</th>
                  <th className="py-3 px-3 text-right">Paid</th>
                  <th className="py-3 px-3 text-right">Balance</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredChallans.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500">
                      No fee challans found. Use the generator above to create monthly challans.
                    </td>
                  </tr>
                ) : (
                  filteredChallans.map((ch) => {
                    const st = studentMap.get(ch.studentId);
                    return (
                      <tr key={ch.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-3">
                          <input
                            type="checkbox"
                            checked={selectedChallanIds.includes(ch.id)}
                            onChange={(e) =>
                              setSelectedChallanIds((prev) =>
                                e.target.checked ? [...prev, ch.id] : prev.filter((id) => id !== ch.id),
                              )
                            }
                          />
                        </td>
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-[#0B1F3A] dark:text-amber-300">
                          {ch.challanNo}
                        </td>
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => setLedgerStudentId(ch.studentId)}
                            className="text-left font-semibold text-slate-900 dark:text-white hover:underline cursor-pointer"
                          >
                            {st?.name || `Student #${ch.studentId}`}
                          </button>
                          <div className="text-xs text-slate-500">
                            {st?.className} · Roll {st?.rollNumber}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs">
                          <div>{ch.monthKey}</div>
                          <div className="text-slate-500">Due: {ch.dueDate}</div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                          {formatPKR(ch.totalAmount)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatPKR(ch.paidAmount)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs font-bold text-red-600 dark:text-red-400 tabular-nums">
                          {formatPKR(ch.balanceAmount)}
                        </td>
                        <td className="py-3 px-3 text-xs font-semibold">
                          <span
                            className={
                              ch.status === 'Paid'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : ch.status === 'Partial'
                                  ? 'text-amber-600'
                                  : 'text-red-600 dark:text-red-400'
                            }
                          >
                            {ch.status}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            {ch.status !== 'Paid' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openCollectModal(ch)}
                                  className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                                >
                                  <CreditCard className="w-3 h-3" /> Receive
                                </button>
                                <button
                                  type="button"
                                  title="Send WhatsApp Fee Reminder"
                                  onClick={() =>
                                    void handleSendWhatsAppReminder(st, ch.balanceAmount, ch.monthKey, ch.dueDate)
                                  }
                                  className="p-1.5 rounded-md border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              title="Edit Fee Challan"
                              onClick={() => openEditChallanModal(ch)}
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Print Challan"
                              onClick={() => setPreviewChallans([ch])}
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Download Challan PDF"
                              onClick={() =>
                                downloadFeeChallansPdf([ch], studentMap, settings, {mode: challanPrintMode})
                              }
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete Challan"
                              onClick={() => setDeleteChallan(ch)}
                              className="p-1.5 rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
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

      {/* Defaulters Section on Fee Management */}
      {activeView === 'fee-management' && defaulters.length > 0 && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <h3 className="text-base font-bold text-red-700 dark:text-red-400 mb-3">
            Outstanding Fee Defaulters ({defaulters.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {defaulters.map((d) => (
              <div
                key={d.studentId}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between"
              >
                <div>
                  <div className="font-semibold text-sm">{d.student?.name}</div>
                  <div className="text-xs text-slate-500">
                    {d.student?.className} · {d.student?.fatherMobile}
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <div className="font-mono text-sm font-bold text-red-600 tabular-nums">
                    {formatPKR(d.balance)}
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleSendWhatsAppReminder(d.student, d.balance, monthKey, `${monthKey}-10`)
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      <MessageSquare className="w-3 h-3" /> WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={() => setLedgerStudentId(d.studentId)}
                      className="text-xs font-semibold text-amber-600 hover:underline cursor-pointer"
                    >
                      View Ledger
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Payment Receipts Table */}
      {(activeView === 'payment-receipts' || activeView === 'fee-management') && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-600" />
              Payment Receipts History ({filteredPayments.length})
            </h3>
            {filteredPayments.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={receiptPerPage}
                  onChange={(e) => setReceiptPerPage(Number(e.target.value) as 1 | 2 | 4)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value={1}>A4 — 1 Slip Per Page</option>
                  <option value={2}>A4 — 2 Slips Per Page</option>
                  <option value={4}>A4 — 4 Slips Per Page</option>
                </select>
                {selectedReceiptIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedReceiptIds([])}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    Clear ({selectedReceiptIds.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewReceipts(targetBatchReceipts)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Preview ({targetBatchReceipts.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void downloadFeeReceiptsPdf(targetBatchReceipts, studentMap, settings, {
                      perPage: receiptPerPage,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Batch PDF ({targetBatchReceipts.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void triggerPdfShare(() =>
                      downloadFeeReceiptsPdf(targetBatchReceipts, studentMap, settings, {
                        perPage: receiptPerPage,
                      }),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" /> Share
                </button>
              </div>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-left text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-3 px-3 w-10">
                    <input
                      type="checkbox"
                      title="Select all visible receipts"
                      checked={
                        filteredPayments.length > 0 &&
                        filteredPayments.every((p) => selectedReceiptIds.includes(p.id))
                      }
                      onChange={(e) =>
                        setSelectedReceiptIds(
                          e.target.checked ? filteredPayments.map((p) => p.id) : [],
                        )
                      }
                    />
                  </th>
                  <th className="py-3 px-4">Receipt #</th>
                  <th className="py-3 px-3">Student</th>
                  <th className="py-3 px-3">Date / Month</th>
                  <th className="py-3 px-3">Method</th>
                  <th className="py-3 px-3 text-right">Received</th>
                  <th className="py-3 px-3 text-right">Remaining</th>
                  <th className="py-3 px-4 text-right">Receipt Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPayments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      No payment receipts generated yet.
                    </td>
                  </tr>
                ) : (
                  filteredPayments.map((p) => {
                    const st = studentMap.get(p.studentId);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-3">
                          <input
                            type="checkbox"
                            checked={selectedReceiptIds.includes(p.id)}
                            onChange={(e) =>
                              setSelectedReceiptIds((prev) =>
                                e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                              )
                            }
                          />
                        </td>
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          {p.receiptNo}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {st?.name || `Student #${p.studentId}`}
                          </div>
                          <div className="text-xs text-slate-500">
                            {st?.className} · Roll {st?.rollNumber}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs">
                          <div>{p.paymentDate}</div>
                          <div className="text-slate-500">Month: {p.monthKey}</div>
                        </td>
                        <td className="py-3 px-3 text-xs">{p.paymentMethod}</td>
                        <td className="py-3 px-3 text-right font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatPKR(p.amountReceived)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                          {formatPKR(p.remainingBalance)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              title="Prepare Fee Receipt SMS / WhatsApp"
                              onClick={() =>
                                openPreparedFeeSms({
                                  student: st,
                                  studentId: p.studentId,
                                  receiptNo: p.receiptNo,
                                  monthKey: p.monthKey,
                                  amountReceived: p.amountReceived,
                                  remainingBalance: p.remainingBalance,
                                  paymentDate: p.paymentDate,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" /> SMS
                            </button>
                            <button
                              type="button"
                              title="Edit Receipt Details"
                              onClick={() => openEditPaymentModal(p)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setPreviewReceipts([p])}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" /> Print
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void downloadFeeReceiptsPdf([p], studentMap, settings, {
                                  perPage: receiptPerPage,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" /> PDF
                            </button>
                          </div>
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

      {/* Collect Fee Modal */}
      {showCollectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSubmitPayment}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {payChallan ? `Receive Fee — ${payChallan.challanNo}` : 'Collect Fee / Advance Payment'}
            </h3>

            <div>
              <label className="block text-xs font-semibold mb-1">Student</label>
              <select
                disabled={Boolean(payChallan)}
                value={payStudentId}
                onChange={(e) => setPayStudentId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.className} · Roll {s.rollNumber})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Amount Received (PKR) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Extra Discount (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={payDiscount}
                  onChange={(e) => setPayDiscount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Payment Date</label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Payment Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="JazzCash">JazzCash</option>
                  <option value="EasyPaisa">EasyPaisa</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Remarks</label>
              <input
                type="text"
                value={payRemarks}
                onChange={(e) => setPayRemarks(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCollectModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={collecting}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                {collecting ? 'Recording...' : 'Confirm & Generate Receipt'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Student Fee Ledger Modal */}
      {ledgerStudentId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold">
                  Student Fee Ledger — {studentMap.get(ledgerStudentId)?.name}
                </h3>
                <p className="text-xs text-slate-500">
                  {studentMap.get(ledgerStudentId)?.className} · Roll {studentMap.get(ledgerStudentId)?.rollNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLedgerStudentId(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {feeChallans
                .filter((c) => c.studentId === ledgerStudentId)
                .map((c) => (
                  <div key={c.id} className="flex justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 font-mono">
                    <span>{c.challanNo} ({c.monthKey})</span>
                    <span>
                      Total {formatPKR(c.totalAmount)} · Paid {formatPKR(c.paidAmount)} · Bal {formatPKR(c.balanceAmount)}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Print Preview: Fee Challan (True A4 Multi-Slip Layout) */}
      <PrintPreviewModal
        open={Boolean(previewChallans)}
        title={`Fee Challans Preview (${challanPrintMode})`}
        onClose={() => setPreviewChallans(null)}
        toolbarExtra={
          <select
            value={challanPrintMode}
            onChange={(e) => setChallanPrintMode(e.target.value as ChallanPrintMode)}
            aria-label="Fee slips per A4 page"
            className="rounded-lg bg-white/15 border border-white/25 px-2.5 py-1.5 text-xs font-semibold text-white min-h-[38px]"
          >
            <option value="individual-2copy" className="text-slate-900">A4: 2-Copy (Parent+School)</option>
            <option value="1-per-page" className="text-slate-900">A4: 1 Slip / Page</option>
            <option value="2-per-page" className="text-slate-900">A4: 2 Slips / Page</option>
            <option value="4-per-page" className="text-slate-900">A4: 4 Slips / Page</option>
            <option value="3copy-landscape" className="text-slate-900">A4: 3-Copy Landscape</option>
          </select>
        }
        onDownloadPdf={
          previewChallans
            ? () => downloadFeeChallansPdf(previewChallans, studentMap, settings, {mode: challanPrintMode})
            : undefined
        }
      >
        {previewChallans && (() => {
          const perA4 =
            challanPrintMode === '4-per-page' ? 4 : challanPrintMode === '2-per-page' ? 2 : 1;
          const pages: FeeChallan[][] = [];
          for (let i = 0; i < previewChallans.length; i += perA4) {
            pages.push(previewChallans.slice(i, i + perA4));
          }

          const renderChallanCard = (ch: FeeChallan, copyLabel: string, compact: boolean) => {
            const st = studentMap.get(ch.studentId);
            return (
              <div
                className={`border-2 border-[#0B1F3A] bg-white ${
                  compact ? 'p-2.5 text-[10px] space-y-1.5' : 'p-3 text-xs space-y-2'
                }`}
              >
                <div className="flex items-center gap-2 bg-[#0B1F3A] text-white p-2 border-b-2 border-amber-500">
                  <SchoolLogoImg
                    settings={settings}
                    className={compact ? 'w-6 h-6 bg-white rounded-full p-0.5' : 'w-8 h-8 bg-white rounded-full p-0.5'}
                  />
                  <div className="flex-1 min-w-0">
                    <div className={`font-bold truncate ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
                      {settings.schoolName}
                    </div>
                    <div className={`font-bold text-amber-300 ${compact ? 'text-[8.5px]' : 'text-[9.5px]'}`}>
                      OFFICIAL FEE CHALLAN — {copyLabel}
                    </div>
                  </div>
                </div>
                <div className={`font-mono grid grid-cols-2 gap-1 ${compact ? 'text-[9.5px]' : 'text-[11px]'}`}>
                  <div>Challan: <strong>{ch.challanNo}</strong></div>
                  <div className="text-right">{ch.monthKey} · Due {ch.dueDate}</div>
                  <div className="truncate">Student: <strong>{st?.name}</strong></div>
                  <div className="text-right truncate">Father: {st?.fatherName}</div>
                  <div>{st?.className} ({st?.section}) · Roll {st?.rollNumber}</div>
                  <div className="text-right">Status: <strong>{ch.status}</strong></div>
                </div>
                <table className={`w-full border-collapse border border-slate-300 font-mono ${compact ? 'text-[9.5px]' : 'text-[11px]'}`}>
                  <tbody>
                    <tr><td className="border p-1">Tuition Fee</td><td className="border p-1 text-right">{formatPKR(ch.tuitionFee)}</td></tr>
                    {(ch.admissionFee + ch.examFee + ch.annualFee + ch.otherCharges) > 0 && (
                      <tr>
                        <td className="border p-1">Exam / Annual / Other</td>
                        <td className="border p-1 text-right">
                          {formatPKR(ch.admissionFee + ch.examFee + ch.annualFee + ch.otherCharges)}
                        </td>
                      </tr>
                    )}
                    <tr><td className="border p-1">Prev Balance</td><td className="border p-1 text-right">{formatPKR(ch.previousBalance)}</td></tr>
                    {(ch.discount + ch.scholarship) > 0 && (
                      <tr><td className="border p-1">Discount / Scholarship (-)</td><td className="border p-1 text-right">-{formatPKR(ch.discount + ch.scholarship)}</td></tr>
                    )}
                    <tr className="font-bold bg-slate-100"><td className="border p-1">Total Payable</td><td className="border p-1 text-right">{formatPKR(ch.totalAmount)}</td></tr>
                    <tr><td className="border p-1">Paid Amount</td><td className="border p-1 text-right">{formatPKR(ch.paidAmount)}</td></tr>
                    <tr className="font-bold"><td className="border p-1">Balance Due</td><td className="border p-1 text-right">{formatPKR(ch.balanceAmount)}</td></tr>
                  </tbody>
                </table>
                <div className={`flex justify-between pt-3 text-slate-600 ${compact ? 'text-[9px]' : 'text-[10px]'}`}>
                  <span className="border-t border-slate-500 px-2.5 pt-0.5">Cashier Sign</span>
                  <span className="border-t border-slate-500 px-2.5 pt-0.5">Parent Sign</span>
                </div>
              </div>
            );
          };

          return (
            <div className="space-y-8">
              {pages.map((pageGroup, pageIdx) => {
                if (challanPrintMode === '4-per-page') {
                  return (
                    <div
                      key={`ch-page-${pageIdx}`}
                      className="grid grid-cols-1 sm:grid-cols-2 gap-3 print:grid-cols-2 print-page-break border-b border-dashed pb-6"
                    >
                      {pageGroup.map((ch) => (
                        <React.Fragment key={ch.id}>
                          {renderChallanCard(ch, 'STUDENT FEE CHALLAN', true)}
                        </React.Fragment>
                      ))}
                    </div>
                  );
                }

                if (challanPrintMode === '2-per-page') {
                  return (
                    <div
                      key={`ch-page-${pageIdx}`}
                      className="space-y-4 print-page-break border-b border-dashed pb-6"
                    >
                      {pageGroup.map((ch, idxInPage) => (
                        <React.Fragment key={ch.id}>
                          {idxInPage === 1 && (
                            <div className="border-t-2 border-dashed border-slate-400 my-2 text-center text-[10px] font-mono text-slate-500 pt-1">
                              CUT HERE
                            </div>
                          )}
                          {renderChallanCard(ch, 'STUDENT FEE CHALLAN', false)}
                        </React.Fragment>
                      ))}
                    </div>
                  );
                }

                const ch = pageGroup[0];
                const copyLabels =
                  challanPrintMode === '3copy-landscape'
                    ? ['BANK COPY', 'SCHOOL COPY', 'STUDENT COPY']
                    : challanPrintMode === 'individual-2copy'
                      ? ['PARENT COPY', 'SCHOOL OFFICE COPY']
                      : ['OFFICIAL FEE CHALLAN'];

                return (
                  <div
                    key={ch.id}
                    className={
                      challanPrintMode === '3copy-landscape'
                        ? 'grid grid-cols-1 sm:grid-cols-3 gap-3 print:grid-cols-3 print-page-break border-b pb-6'
                        : 'space-y-4 print-page-break border-b pb-6'
                    }
                  >
                    {copyLabels.map((copyLabel, cIdx) => (
                      <React.Fragment key={copyLabel}>
                        {challanPrintMode === 'individual-2copy' && cIdx === 1 && (
                          <div className="border-t-2 border-dashed border-slate-400 my-2 text-center text-[10px] font-mono text-slate-500 pt-1">
                            CUT HERE FOR SCHOOL OFFICE COPY
                          </div>
                        )}
                        {renderChallanCard(ch, copyLabel, challanPrintMode === '3copy-landscape')}
                      </React.Fragment>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </PrintPreviewModal>

      {/* Print Preview: Payment Receipts (True 1 / 2 / 4 Slips Per A4 Page) */}
      <PrintPreviewModal
        open={Boolean(previewReceipts)}
        title={`Payment Receipts Preview (${receiptPerPage} per A4 Page)`}
        onClose={() => setPreviewReceipts(null)}
        toolbarExtra={
          <select
            value={receiptPerPage}
            onChange={(e) => setReceiptPerPage(Number(e.target.value) as 1 | 2 | 4)}
            aria-label="Receipts per A4 page"
            className="rounded-lg bg-white/15 border border-white/25 px-2.5 py-1.5 text-xs font-semibold text-white min-h-[38px]"
          >
            <option value={1} className="text-slate-900">A4: 1 Slip / Page</option>
            <option value={2} className="text-slate-900">A4: 2 Slips / Page</option>
            <option value={4} className="text-slate-900">A4: 4 Slips / Page</option>
          </select>
        }
        onDownloadPdf={
          previewReceipts
            ? () => downloadFeeReceiptsPdf(previewReceipts, studentMap, settings, {perPage: receiptPerPage})
            : undefined
        }
      >
        {previewReceipts && (() => {
          const pages: FeePayment[][] = [];
          for (let i = 0; i < previewReceipts.length; i += receiptPerPage) {
            pages.push(previewReceipts.slice(i, i + receiptPerPage));
          }
          const compact = receiptPerPage === 4;

          return (
            <div className="space-y-8">
              {pages.map((pageGroup, pageIdx) => (
                <div
                  key={`rcpt-page-${pageIdx}`}
                  className={
                    receiptPerPage === 4
                      ? 'grid grid-cols-1 sm:grid-cols-2 gap-3 print:grid-cols-2 print-page-break border-b border-dashed pb-6'
                      : 'space-y-4 print-page-break border-b border-dashed pb-6'
                  }
                >
                  {pageGroup.map((rcpt, idxInPage) => {
                    const st = studentMap.get(rcpt.studentId);
                    return (
                      <React.Fragment key={rcpt.id}>
                        {receiptPerPage === 2 && idxInPage === 1 && (
                          <div className="border-t-2 border-dashed border-slate-400 my-2 text-center text-[10px] font-mono text-slate-500 pt-1">
                            CUT HERE
                          </div>
                        )}
                        <div
                          className={`border-2 border-[#0B1F3A] bg-white ${
                            compact ? 'p-3 space-y-2 text-[10px]' : 'p-5 space-y-3 text-xs'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 border-b-2 border-[#0B1F3A] pb-2">
                            <SchoolLogoImg
                              settings={settings}
                              className={compact ? 'w-8 h-8' : 'w-11 h-11'}
                            />
                            <div className="min-w-0 flex-1">
                              <h2 className={`font-bold text-[#0B1F3A] truncate ${compact ? 'text-xs' : 'text-sm'}`}>
                                {settings.schoolName}
                              </h2>
                              {!compact && (
                                <p className="text-[11px] text-slate-600 truncate">
                                  {settings.address} · {settings.campusPhone}
                                </p>
                              )}
                              <p className={`font-bold text-emerald-700 ${compact ? 'text-[9.5px]' : 'text-xs'}`}>
                                OFFICIAL FEE PAYMENT RECEIPT
                              </p>
                            </div>
                          </div>
                          <div className={`grid grid-cols-2 gap-1 font-mono ${compact ? 'text-[10px]' : 'text-xs'}`}>
                            <div>Receipt: <strong>{rcpt.receiptNo}</strong></div>
                            <div className="text-right">Date: {rcpt.paymentDate}</div>
                            <div className="truncate">Student: <strong>{st?.name || `#${rcpt.studentId}`}</strong></div>
                            <div className="text-right truncate">Father: {st?.fatherName || '-'}</div>
                            <div>{st?.className || '-'} · Roll {st?.rollNumber || '-'}</div>
                            <div className="text-right">{rcpt.monthKey} · {rcpt.paymentMethod}</div>
                          </div>
                          <table className={`w-full border-collapse border border-slate-300 font-mono ${compact ? 'text-[10px]' : 'text-xs'}`}>
                            <tbody>
                              <tr><td className="border p-1.5">Previous / Total Fee</td><td className="border p-1.5 text-right">{formatPKR(rcpt.previousBalance)}</td></tr>
                              <tr><td className="border p-1.5">Discount Applied</td><td className="border p-1.5 text-right">{formatPKR(rcpt.discountGiven)}</td></tr>
                              <tr className="font-bold bg-emerald-50"><td className="border p-1.5">Amount Received</td><td className="border p-1.5 text-right">{formatPKR(rcpt.amountReceived)}</td></tr>
                              <tr><td className="border p-1.5">Remaining Balance</td><td className="border p-1.5 text-right">{formatPKR(rcpt.remainingBalance)}</td></tr>
                            </tbody>
                          </table>
                          <div className={`flex items-end justify-between gap-2 pt-3 ${compact ? 'text-[9.5px]' : 'text-[11px]'}`}>
                            <p className="text-slate-600 flex-1">{settings.templates.feeReceiptFooter}</p>
                            <div className="border-t border-slate-800 px-3 pt-1 shrink-0">
                              Signed ({rcpt.receivedBy})
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              ))}
            </div>
          );
        })()}
      </PrintPreviewModal>

      {/* Prepared Fee Receipt SMS / WhatsApp Modal (User taps Send manually) */}
      {preparedFeeSms && (() => {
        const cleanPhone = preparedFeeSms.phone.replace(/[^\d+]/g, '');
        const encodedMsg = encodeURIComponent(preparedFeeSms.message);
        const smsHref = cleanPhone ? `sms:${cleanPhone}?body=${encodedMsg}` : `sms:?body=${encodedMsg}`;
        const waHref = cleanPhone
          ? `https://wa.me/${cleanPhone.replace('+', '')}?text=${encodedMsg}`
          : `https://wa.me/?text=${encodedMsg}`;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 no-print">
            <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
              <div className="erp-chrome-bg px-5 py-3.5 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 erp-accent-fg" />
                  <div>
                    <h3 className="text-sm font-bold">Fee Receipt SMS Ready</h3>
                    <p className="text-[11px] text-white/75">
                      Review phone &amp; message below, then tap Send manually
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPreparedFeeSms(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                  aria-label="Close SMS dialog"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 text-xs">
                  <div>
                    <div className="text-[10px] font-semibold text-slate-500">Receipt #</div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white truncate">
                      {preparedFeeSms.receiptNo}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold text-slate-500">Paid</div>
                    <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatPKR(preparedFeeSms.amountReceived)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold text-slate-500">Balance</div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white">
                      {formatPKR(preparedFeeSms.remainingBalance)}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Parent Mobile Number ({preparedFeeSms.studentName})
                    </label>
                    <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() =>
                          setPreparedFeeSms((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  lang: 'en',
                                  message: buildFeeReceiptSmsMessage('en', prev),
                                }
                              : null,
                          )
                        }
                        className={`px-2.5 py-1 cursor-pointer ${
                          preparedFeeSms.lang === 'en'
                            ? 'erp-chrome-bg text-white'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        English
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPreparedFeeSms((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  lang: 'ur',
                                  message: buildFeeReceiptSmsMessage('ur', prev),
                                }
                              : null,
                          )
                        }
                        className={`px-2.5 py-1 cursor-pointer ${
                          preparedFeeSms.lang === 'ur'
                            ? 'erp-chrome-bg text-white'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        اردو
                      </button>
                    </div>
                  </div>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={preparedFeeSms.phone}
                      onChange={(e) =>
                        setPreparedFeeSms((prev) => (prev ? {...prev, phone: e.target.value} : null))
                      }
                      placeholder="e.g. 03001234567"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Prepared Fee Receipt SMS Message
                  </label>
                  <textarea
                    rows={4}
                    dir={preparedFeeSms.lang === 'ur' ? 'rtl' : 'ltr'}
                    value={preparedFeeSms.message}
                    onChange={(e) =>
                      setPreparedFeeSms((prev) => (prev ? {...prev, message: e.target.value} : null))
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm leading-relaxed"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <a
                    href={smsHref}
                    onClick={() => void logPreparedFeeSmsDispatch('SMS')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl erp-primary-btn px-4 py-2.5 text-xs font-semibold text-white min-h-[42px]"
                  >
                    <Send className="w-4 h-4" /> Send SMS
                  </a>
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => void logPreparedFeeSmsDispatch('WhatsApp')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white min-h-[42px]"
                  >
                    <MessageSquare className="w-4 h-4" /> Send WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(preparedFeeSms.message);
                      setCopiedSms(true);
                      window.setTimeout(() => setCopiedSms(false), 2000);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer min-h-[42px]"
                  >
                    {copiedSms ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    {copiedSms ? 'Copied!' : 'Copy Text'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <ConfirmModal
        open={Boolean(deleteChallan)}
        title="Delete Fee Challan"
        message={`Delete challan ${deleteChallan?.challanNo}?`}
        confirmLabel="Delete"
        onConfirm={handleDeleteChallanConfirmed}
        onCancel={() => setDeleteChallan(null)}
      />

      {/* Edit Fee Challan Modal */}
      {editingChallan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveChallanEdit}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Edit Fee Challan — {editingChallan.challanNo}
              </h3>
              <span className="text-xs font-mono text-slate-500">
                {studentMap.get(editingChallan.studentId)?.name}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Due Date</label>
                <input
                  type="date"
                  required
                  value={editChallanForm.dueDate}
                  onChange={(e) => setEditChallanForm({...editChallanForm, dueDate: e.target.value})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Tuition Fee (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={editChallanForm.tuitionFee}
                  onChange={(e) => setEditChallanForm({...editChallanForm, tuitionFee: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Admission Fee (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={editChallanForm.admissionFee}
                  onChange={(e) => setEditChallanForm({...editChallanForm, admissionFee: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Exam Fee (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={editChallanForm.examFee}
                  onChange={(e) => setEditChallanForm({...editChallanForm, examFee: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Annual Fee (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={editChallanForm.annualFee}
                  onChange={(e) => setEditChallanForm({...editChallanForm, annualFee: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Other Charges (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={editChallanForm.otherCharges}
                  onChange={(e) => setEditChallanForm({...editChallanForm, otherCharges: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Previous Balance (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={editChallanForm.previousBalance}
                  onChange={(e) => setEditChallanForm({...editChallanForm, previousBalance: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Discount (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={editChallanForm.discount}
                  onChange={(e) => setEditChallanForm({...editChallanForm, discount: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Scholarship (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={editChallanForm.scholarship}
                  onChange={(e) => setEditChallanForm({...editChallanForm, scholarship: Number(e.target.value)})}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="flex items-end">
                <div className="w-full rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs font-mono">
                  New Total:{' '}
                  <strong>
                    {formatPKR(
                      Math.max(
                        0,
                        editChallanForm.tuitionFee +
                          editChallanForm.admissionFee +
                          editChallanForm.examFee +
                          editChallanForm.annualFee +
                          editChallanForm.otherCharges +
                          editChallanForm.previousBalance -
                          editChallanForm.discount -
                          editChallanForm.scholarship,
                      ),
                    )}
                  </strong>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingChallan(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingChallan}
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                {savingChallan ? 'Saving...' : 'Update Challan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Payment Receipt Modal */}
      {editingPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSavePaymentEdit}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Edit Receipt Details — {editingPayment.receiptNo}
            </h3>
            <div>
              <label className="block text-xs font-semibold mb-1">Payment Date</label>
              <input
                type="date"
                required
                value={editPaymentForm.paymentDate}
                onChange={(e) => setEditPaymentForm({...editPaymentForm, paymentDate: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Payment Method</label>
              <select
                value={editPaymentForm.paymentMethod}
                onChange={(e) =>
                  setEditPaymentForm({...editPaymentForm, paymentMethod: e.target.value as PaymentMethod})
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="Cash">Cash</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="JazzCash">JazzCash</option>
                <option value="EasyPaisa">EasyPaisa</option>
                <option value="Cheque">Cheque</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Remarks</label>
              <input
                type="text"
                value={editPaymentForm.remarks}
                onChange={(e) => setEditPaymentForm({...editPaymentForm, remarks: e.target.value})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPayment(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPayment}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                {savingPayment ? 'Saving...' : 'Save Receipt'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
