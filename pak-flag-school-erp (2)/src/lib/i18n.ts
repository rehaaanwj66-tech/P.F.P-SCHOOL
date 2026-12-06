import type {LanguageMode, NavModuleId} from '../types/erp';

export const NAV_ITEMS: Array<{
  id: NavModuleId;
  labelEn: string;
  labelUr: string;
  group: 'Core' | 'Finance' | 'Academics' | 'Operations' | 'System';
}> = [
  {id: 'dashboard', labelEn: 'Dashboard', labelUr: 'ڈیش بورڈ', group: 'Core'},
  {id: 'students', labelEn: 'Students', labelUr: 'طلباء', group: 'Core'},
  {id: 'new-admission', labelEn: 'New Admission', labelUr: 'نیا داخلہ', group: 'Core'},
  {id: 'attendance', labelEn: 'Attendance', labelUr: 'حاضری', group: 'Core'},
  {id: 'fee-management', labelEn: 'Fee Management', labelUr: 'فیس مینجمنٹ', group: 'Finance'},
  {id: 'fee-challans', labelEn: 'Fee Challans', labelUr: 'فیس چالان', group: 'Finance'},
  {id: 'payment-receipts', labelEn: 'Payment Receipts', labelUr: 'فیس رسیدیں', group: 'Finance'},
  {id: 'teachers-staff', labelEn: 'Teachers & Staff', labelUr: 'اساتذہ و عملہ', group: 'Operations'},
  {id: 'staff-attendance', labelEn: 'Staff Attendance', labelUr: 'عملے کی حاضری', group: 'Operations'},
  {id: 'salary-management', labelEn: 'Salary Management', labelUr: 'تنخواہ ریکارڈ', group: 'Finance'},
  {id: 'examinations', labelEn: 'Examinations', labelUr: 'امتحانات', group: 'Academics'},
  {id: 'marks-entry', labelEn: 'Marks Entry', labelUr: 'نمبروں کا اندراج', group: 'Academics'},
  {id: 'result-cards', labelEn: 'Result Cards', labelUr: 'رزلٹ کارڈ', group: 'Academics'},
  {id: 'roll-number-slips', labelEn: 'Roll Number Slips', labelUr: 'رول نمبر سلپ', group: 'Academics'},
  {id: 'id-cards', labelEn: 'ID Cards', labelUr: 'شناختی کارڈ', group: 'Core'},
  {id: 'certificates', labelEn: 'Certificates', labelUr: 'سرٹیفکیٹس', group: 'Academics'},
  {id: 'timetable', labelEn: 'Timetable', labelUr: 'ٹائم ٹیبل', group: 'Academics'},
  {id: 'homework', labelEn: 'Homework & Notices', labelUr: 'ہوم ورک اور نوٹس', group: 'Academics'},
  {id: 'sms-notifications', labelEn: 'SMS & Notifications', labelUr: 'ایس ایم ایس اور اطلاعات', group: 'Operations'},
  {id: 'parents-portal', labelEn: 'Parents Portal', labelUr: 'والدین پورٹل', group: 'Operations'},
  {id: 'accounts-ledger', labelEn: 'Accounts & Ledger', labelUr: 'اکاؤنٹس اور کھاتہ', group: 'Finance'},
  {id: 'reports-hub', labelEn: 'Reports Hub', labelUr: 'رپورٹس ہب', group: 'System'},
  {id: 'school-calendar', labelEn: 'School Calendar', labelUr: 'اسکول کیلنڈر', group: 'Operations'},
  {id: 'backup-restore', labelEn: 'Backup & Restore', labelUr: 'بیک اپ اور بحالی', group: 'System'},
  {id: 'school-settings', labelEn: 'School Settings', labelUr: 'اسکول سیٹنگز', group: 'System'},
];

export function t(lang: LanguageMode, en: string, ur: string): string {
  return lang === 'ur' ? ur : en;
}

export function formatPKR(amount: number): string {
  return `PKR ${Number(amount || 0).toLocaleString('en-PK')}`;
}
