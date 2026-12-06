import {jsPDF} from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import type {
  AttendanceRecord,
  CertificateRecord,
  Exam,
  ExamMark,
  FeeChallan,
  FeePayment,
  SchoolSettings,
  StaffMember,
  StaffSalary,
  Student,
  TimetableSlot,
} from '../types/erp';
import {computeExamResultsForClass, ordinalSuffix} from './grades';

let cachedFallbackLogo: string | null = null;
let queuedPdfExportMode: 'download' | 'share' | null = null;

function isMobileOrCapacitorEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const hasCapacitor = Boolean((window as unknown as {Capacitor?: unknown}).Capacitor);
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return hasCapacitor || mobileUa;
}

export async function exportPdfDocument(
  doc: jsPDF,
  filename: string,
  explicitMode?: 'download' | 'share',
): Promise<'shared' | 'downloaded'> {
  const mode = explicitMode || queuedPdfExportMode || 'download';
  const safeName = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  const pdfBuffer = doc.output('arraybuffer');
  const blob = new Blob([pdfBuffer], {type: 'application/pdf'});

  const tryNativeShare = async (): Promise<boolean> => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      return false;
    }
    try {
      const file = new File([blob], safeName, {type: 'application/pdf'});
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({files: [file]}) : false;
      if (!canShareFiles) return false;
      await navigator.share({
        files: [file],
        title: safeName.replace(/\.pdf$/i, '').replace(/_/g, ' '),
      });
      return true;
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return true;
      }
      return false;
    }
  };

  if (mode === 'share') {
    const shared = await tryNativeShare();
    if (shared) return 'shared';
  }

  // Standard browser Blob download with delayed cleanup so mobile browsers do not abort download
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }, 15000);

    // Inside Capacitor Android WebView where <a download> on blob: can be ignored, also trigger share sheet
    if (
      typeof window !== 'undefined' &&
      Boolean((window as unknown as {Capacitor?: unknown}).Capacitor)
    ) {
      await tryNativeShare();
    }
    return 'downloaded';
  } catch {
    if (isMobileOrCapacitorEnvironment()) {
      const shared = await tryNativeShare();
      if (shared) return 'shared';
    }
    doc.save(safeName);
    return 'downloaded';
  }
}

export async function triggerPdfShare(action: () => Promise<void> | void): Promise<void> {
  queuedPdfExportMode = 'share';
  try {
    await action();
  } finally {
    queuedPdfExportMode = null;
  }
}

async function resolveLogoDataUrl(settings: SchoolSettings): Promise<string | null> {
  if (settings.logoDataUrl && settings.logoDataUrl.startsWith('data:image/')) {
    return settings.logoDataUrl;
  }
  if (cachedFallbackLogo) return cachedFallbackLogo;
  try {
    const resp = await fetch('/school-logo.png');
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(blob);
    });
    if (dataUrl.startsWith('data:image/')) {
      cachedFallbackLogo = dataUrl;
      return dataUrl;
    }
  } catch {
    // ignore
  }
  return null;
}

function getImgFormat(dataUrl: string): 'PNG' | 'JPEG' {
  if (dataUrl.includes('image/png')) return 'PNG';
  return 'JPEG';
}

function addImageSafe(
  doc: jsPDF,
  dataUrl: string | null | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return false;
  try {
    doc.addImage(dataUrl, getImgFormat(dataUrl), x, y, w, h);
    return true;
  } catch {
    return false;
  }
}

function containsUrduOrArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function renderUrduToCanvasDataUrl(text: string, widthPx = 560, fontSizePx = 24): string {
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = Math.ceil(fontSizePx * 1.9);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = `600 ${fontSizePx}px "Noto Sans Arabic", "DM Sans", sans-serif`;
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.fillText(text, canvas.width - 6, canvas.height / 2);
  return canvas.toDataURL('image/png');
}

function hexToRgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  const clean = (hex || '').replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
  }
  return fallback;
}

function getDayName(isoDate: string): string {
  if (!isoDate) return '-';
  const dt = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return '-';
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()];
}

function getSessionExpiry(academicSession: string): string {
  const match = academicSession.match(/(\d{4})\s*-\s*(\d{4})/);
  if (match) return `Mar ${match[2]}`;
  const yr = new Date().getFullYear() + 1;
  return `Mar ${yr}`;
}

function drawWatermarkLogo(
  doc: jsPDF,
  logo: string | null,
  cx: number,
  cy: number,
  size: number,
  opacity = 0.08,
) {
  if (!logo) return;
  try {
    const anyDoc = doc as unknown as {
      saveGraphicsState?: () => void;
      restoreGraphicsState?: () => void;
      setGState?: (state: unknown) => void;
      GState?: new (opts: {opacity: number}) => unknown;
    };
    if (anyDoc.saveGraphicsState && anyDoc.setGState && anyDoc.GState && anyDoc.restoreGraphicsState) {
      anyDoc.saveGraphicsState();
      anyDoc.setGState(new anyDoc.GState({opacity}));
      addImageSafe(doc, logo, cx - size / 2, cy - size / 2, size, size);
      anyDoc.restoreGraphicsState();
      return;
    }
  } catch {
    // fallback subtle seal outline
  }
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.circle(cx, cy, size * 0.42, 'S');
}

function drawTextOrUrdu(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  options?: {align?: 'left' | 'center' | 'right'; maxWidthMm?: number},
) {
  if (!text) return;
  if (containsUrduOrArabic(text)) {
    const img = renderUrduToCanvasDataUrl(text);
    if (img) {
      const wMm = options?.maxWidthMm ?? 80;
      const hMm = 6;
      const drawX = options?.align === 'right' ? x - wMm : options?.align === 'center' ? x - wMm / 2 : x;
      addImageSafe(doc, img, drawX, y - 4.5, wMm, hMm);
      return;
    }
  }
  doc.text(text, x, y, options?.align ? {align: options.align} : undefined);
}

async function drawSchoolHeader(
  doc: jsPDF,
  settings: SchoolSettings,
  subtitle: string,
  startY = 10,
): Promise<number> {
  const pageWidth = doc.internal.pageSize.getWidth();
  const logo = await resolveLogoDataUrl(settings);

  doc.setFillColor(11, 31, 58); // Navy #0B1F3A
  doc.rect(10, startY, pageWidth - 20, 26, 'F');
  doc.setFillColor(230, 138, 0); // Gold bar
  doc.rect(10, startY + 26, pageWidth - 20, 1.5, 'F');

  if (logo) {
    doc.setFillColor(255, 255, 255);
    doc.circle(23, startY + 13, 10.5, 'F');
    addImageSafe(doc, logo, 13.5, startY + 3.5, 19, 19);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(settings.schoolName, pageWidth / 2 + 6, startY + 9.5, {align: 'center'});

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `${settings.address}  |  Phone: ${settings.campusPhone}`,
    pageWidth / 2 + 6,
    startY + 15.5,
    {align: 'center'},
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(253, 224, 71);
  doc.text(
    `${subtitle}  (Session ${settings.academicSession})`,
    pageWidth / 2 + 6,
    startY + 22,
    {align: 'center'},
  );

  doc.setTextColor(15, 23, 42);
  return startY + 32;
}

export async function downloadStudentProfilePdf(student: Student, settings: SchoolSettings) {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  let y = await drawSchoolHeader(doc, settings, 'OFFICIAL STUDENT ADMISSION PROFILE');

  // Photo box
  doc.setDrawColor(203, 213, 225);
  doc.rect(162, y, 36, 42);
  if (!addImageSafe(doc, student.photoDataUrl, 163, y + 1, 34, 40)) {
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Student Photo', 180, y + 22, {align: 'center'});
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  drawTextOrUrdu(doc, student.name, 12, y + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Student ID: ${student.studentUid}   |   Admission No: ${student.admissionNo}`, 12, y + 14);
  doc.text(`Class: ${student.className} (${student.section})   |   Roll Number: ${student.rollNumber}`, 12, y + 20);
  doc.text(`Status: ${student.status}   |   Admission Date: ${student.admissionDate}`, 12, y + 26);

  y += 48;
  autoTable(doc, {
    startY: y,
    head: [['Field', 'Record Details', 'Field', 'Record Details']],
    body: [
      ["Father's Name", student.fatherName, "Mother's Name", student.motherName || '-'],
      ['Date of Birth', student.dob || '-', 'Gender', student.gender],
      ["Father's Mobile", student.fatherMobile, "Mother's Mobile", student.motherMobile || '-'],
      ['WhatsApp No', student.whatsappNumber || '-', 'Emergency Contact', student.emergencyContact || '-'],
      ['Previous School', student.previousSchool || '-', 'Address', student.address || '-'],
      ['Monthly Fee', `PKR ${student.monthlyFee}`, 'Admission Fee', `PKR ${student.admissionFee}`],
      ['Discount', `PKR ${student.discount}`, 'Scholarship', `PKR ${student.scholarship}`],
    ],
    theme: 'grid',
    headStyles: {fillColor: [11, 31, 58], textColor: 255},
    styles: {fontSize: 9, cellPadding: 3},
  });

  const finalY = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 22;
  doc.setFontSize(9);
  doc.line(14, finalY, 64, finalY);
  doc.text('Admission Officer', 39, finalY + 5, {align: 'center'});
  doc.line(144, finalY, 196, finalY);
  doc.text(`Principal (${settings.principalName})`, 170, finalY + 5, {align: 'center'});

  await exportPdfDocument(doc, `Student_Profile_${student.studentUid}_${student.name.replace(/\s+/g, '_')}.pdf`);
}

export async function downloadIdCardsPdf(
  students: Student[],
  settings: SchoolSettings,
  options: {layout: 'card-size' | 'a4-grid'; includeBack: boolean},
) {
  const logo = await resolveLogoDataUrl(settings);
  const isCardSize = options.layout === 'card-size';
  // CR80 standard ID card: 85.6mm x 54mm
  const cardW = 85.6;
  const cardH = 54;
  const validThru = getSessionExpiry(settings.academicSession);
  const issueDate = new Date().toISOString().slice(0, 10);
  const cfg = settings.templates.idCardConfig || {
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
  const navyRgb = hexToRgb(cfg.headerBgHex, [11, 31, 58]);
  const goldRgb = hexToRgb(cfg.accentHex, [217, 119, 6]);
  const fScale = Math.min(1.2, Math.max(0.82, cfg.fontSizeScale || 1));
  const photoW = Math.min(20, Math.max(13, cfg.photoWidthMm || 16.5));
  const photoH = Math.round(photoW * 1.2 * 10) / 10;
  const qrSize = Math.min(16, Math.max(10, cfg.qrSizeMm || 13.5));

  const doc = isCardSize
    ? new jsPDF({orientation: 'landscape', unit: 'mm', format: [cardW, cardH]})
    : new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});

  const drawFront = async (st: Student, ox: number, oy: number) => {
    doc.setDrawColor(...navyRgb);
    doc.setLineWidth(0.45);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(ox, oy, cardW, cardH, 2.2, 2.2, 'FD');

    if (settings.templates.showWatermark) {
      drawWatermarkLogo(doc, logo, ox + cardW * 0.56, oy + 31, 22, 0.07);
    }

    doc.setFillColor(...navyRgb);
    doc.rect(ox + 0.4, oy + 0.4, cardW - 0.8, 12.2, 'F');
    doc.setFillColor(...goldRgb);
    doc.rect(ox + 0.4, oy + 12.6, cardW - 0.8, 1.1, 'F');

    if (logo) {
      doc.setFillColor(255, 255, 255);
      doc.circle(ox + 7.2, oy + 6.5, 4.6, 'F');
      addImageSafe(doc, logo, ox + 3.1, oy + 2.4, 8.2, 8.2);
    }

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5 * fScale);
    doc.text(settings.schoolName, ox + 13.5, oy + 4.9, {maxWidth: 70});
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(4.8 * fScale);
    doc.setTextColor(226, 232, 240);
    doc.text(settings.address, ox + 13.5, oy + 8.3, {maxWidth: 70});

    doc.setFillColor(248, 250, 252);
    doc.rect(ox + 0.4, oy + 13.7, cardW - 0.8, 4.2, 'F');
    doc.setTextColor(...navyRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.3);
    doc.text('OFFICIAL STUDENT IDENTITY CARD', ox + 3.2, oy + 16.5);
    doc.setTextColor(...goldRgb);
    doc.text(`SESSION ${settings.academicSession}`, ox + cardW - 3.2, oy + 16.5, {align: 'right'});

    doc.setDrawColor(...navyRgb);
    doc.setLineWidth(0.3);
    doc.setFillColor(241, 245, 249);
    doc.rect(ox + 3.2, oy + 19.2, photoW, photoH, 'FD');
    if (!addImageSafe(doc, st.photoDataUrl, ox + 3.6, oy + 19.6, photoW - 0.8, photoH - 0.8)) {
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(5.5);
      doc.text('PHOTO', ox + 3.2 + photoW / 2, oy + 19.2 + photoH / 2, {align: 'center'});
    }
    if (cfg.showValidity) {
      doc.setFontSize(4.3);
      doc.setTextColor(71, 85, 105);
      doc.text(`VALID: ${validThru.toUpperCase()}`, ox + 3.2 + photoW / 2, oy + 19.2 + photoH + 2.6, {align: 'center'});
    }

    const textX = ox + 3.2 + photoW + 2.4;
    const textMaxW = cardW - (textX - ox) - qrSize - 4;
    doc.setTextColor(...navyRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6 * fScale);
    if (containsUrduOrArabic(st.name)) {
      drawTextOrUrdu(doc, st.name, textX, oy + 22, {maxWidthMm: textMaxW});
    } else {
      doc.text(st.name.toUpperCase(), textX, oy + 22, {maxWidth: textMaxW});
    }

    let lineY = oy + 25.8;
    const stepY = 3.55;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(5.5 * fScale);
    if (cfg.showFatherName) {
      doc.text(`S/D of: ${st.fatherName}`, textX, lineY, {maxWidth: textMaxW});
      lineY += stepY;
    }
    doc.setFont('helvetica', 'bold');
    doc.text(`Class: ${st.className} (${st.section})  |  Roll: ${st.rollNumber}`, textX, lineY, {maxWidth: textMaxW});
    lineY += stepY;
    doc.setFont('helvetica', 'normal');
    doc.text(
      cfg.showAdmissionNo ? `ID: ${st.studentUid}  |  Adm: ${st.admissionNo}` : `ID: ${st.studentUid}`,
      textX,
      lineY,
      {maxWidth: textMaxW},
    );
    lineY += stepY;
    if (cfg.showDob) {
      doc.text(`DOB: ${st.dob || 'On Record'}`, textX, lineY, {maxWidth: textMaxW});
      lineY += stepY;
    }
    if (cfg.showPhone) {
      doc.text(`Contact: ${st.fatherMobile}`, textX, lineY, {maxWidth: textMaxW});
    }

    const qrX = ox + cardW - qrSize - 3.2;
    const qrPayload = JSON.stringify({uid: st.studentUid, id: st.id, adm: st.admissionNo});
    const qrDataUrl = await QRCode.toDataURL(qrPayload, {margin: 0, width: 160});
    doc.setDrawColor(203, 213, 225);
    doc.rect(qrX, oy + 19.2, qrSize, qrSize);
    addImageSafe(doc, qrDataUrl, qrX + 0.4, oy + 19.6, qrSize - 0.8, qrSize - 0.8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.1);
    doc.setTextColor(...navyRgb);
    doc.text('SCAN TO VERIFY', qrX + qrSize / 2, oy + 19.2 + qrSize + 2.3, {align: 'center'});

    doc.setDrawColor(100, 116, 139);
    doc.line(ox + 64, oy + 43.2, ox + 82.8, oy + 43.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(4.3);
    doc.text('Principal Sign', ox + 73.4, oy + 45.4, {align: 'center'});

    doc.setFillColor(...navyRgb);
    doc.rect(ox + 0.4, oy + 47.2, cardW - 0.8, 6.4, 'F');
    doc.setFillColor(...goldRgb);
    doc.rect(ox + 0.4, oy + 47.2, cardW - 0.8, 0.7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5);
    doc.text(
      `PRINCIPAL: ${settings.principalName.toUpperCase()}   |   OFFICE: ${settings.campusPhone}`,
      ox + cardW / 2,
      oy + 51.3,
      {align: 'center'},
    );
  };

  const drawBack = async (st: Student, ox: number, oy: number) => {
    doc.setDrawColor(...navyRgb);
    doc.setLineWidth(0.45);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(ox, oy, cardW, cardH, 2.2, 2.2, 'FD');

    if (settings.templates.showWatermark) {
      drawWatermarkLogo(doc, logo, ox + cardW / 2, oy + 29, 20, 0.06);
    }

    doc.setFillColor(...navyRgb);
    doc.rect(ox + 0.4, oy + 0.4, cardW - 0.8, 8.6, 'F');
    doc.setFillColor(...goldRgb);
    doc.rect(ox + 0.4, oy + 9, cardW - 0.8, 0.8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.text('OFFICIAL RETURN & EMERGENCY INFORMATION', ox + cardW / 2, oy + 5.8, {align: 'center'});

    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.4);
    doc.text(settings.templates.idCardBackInstructions, ox + 3.5, oy + 13.2, {maxWidth: cardW - 7});

    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(ox + 3.5, oy + 22.8, 59.5, 18.5, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.4);
    doc.setTextColor(...navyRgb);
    doc.text(`Card Serial: CARD-${st.studentUid}`, ox + 5.2, oy + 26.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(`Admission #: ${st.admissionNo}   |   Issued: ${issueDate}`, ox + 5.2, oy + 30.2);
    doc.text(`Emergency Ph: ${st.emergencyContact || st.fatherMobile}`, ox + 5.2, oy + 33.9);
    doc.text(`Address: ${st.address || 'Saleem Khel, Mianwali'}`, ox + 5.2, oy + 37.6, {maxWidth: 56});

    const qrDataUrl = await QRCode.toDataURL(st.studentUid, {margin: 0, width: 140});
    doc.setDrawColor(203, 213, 225);
    doc.rect(ox + 65.5, oy + 23.2, 16, 16);
    addImageSafe(doc, qrDataUrl, ox + 66, oy + 23.7, 15, 15);
    doc.setFontSize(4.2);
    doc.setTextColor(71, 85, 105);
    doc.text(st.studentUid, ox + 73.5, oy + 41.3, {align: 'center'});

    doc.setDrawColor(...navyRgb);
    doc.circle(ox + 12.5, oy + 46.8, 4.2, 'S');
    doc.setFontSize(3.6);
    doc.text('SCHOOL', ox + 12.5, oy + 46.3, {align: 'center'});
    doc.text('STAMP', ox + 12.5, oy + 48.1, {align: 'center'});

    doc.setDrawColor(100, 116, 139);
    doc.line(ox + 22, oy + 47.6, ox + 53, oy + 47.6);
    doc.setFontSize(5);
    doc.setTextColor(15, 23, 42);
    doc.text(`Issuing Authority (${settings.principalName})`, ox + 37.5, oy + 50.8, {align: 'center'});
    doc.setFont('helvetica', 'bold');
    doc.text(`Valid Thru: ${validThru}`, ox + cardW - 3.5, oy + 50.8, {align: 'right'});
  };

  if (isCardSize) {
    for (let i = 0; i < students.length; i++) {
      if (i > 0) doc.addPage([cardW, cardH], 'landscape');
      await drawFront(students[i], 0, 0);
      if (options.includeBack) {
        doc.addPage([cardW, cardH], 'landscape');
        await drawBack(students[i], 0, 0);
      }
    }
  } else {
    const marginX = 14;
    const marginY = 14;
    const gapX = 10;
    const gapY = 10;
    let slot = 0;
    for (let i = 0; i < students.length; i++) {
      const st = students[i];
      if (options.includeBack) {
        if (slot > 0 && slot % 4 === 0) doc.addPage('a4', 'portrait');
        const row = slot % 4;
        const y = marginY + row * (cardH + gapY);
        await drawFront(st, marginX, y);
        await drawBack(st, marginX + cardW + gapX, y);
        slot++;
      } else {
        if (slot > 0 && slot % 8 === 0) doc.addPage('a4', 'portrait');
        const localIdx = slot % 8;
        const col = localIdx % 2;
        const row = Math.floor(localIdx / 2);
        const x = marginX + col * (cardW + gapX);
        const y = marginY + row * (cardH + gapY);
        await drawFront(st, x, y);
        slot++;
      }
    }
  }

  const filename =
    students.length === 1
      ? `Official_ID_Card_${students[0].studentUid}.pdf`
      : `Official_Student_ID_Cards_${students.length}_Students.pdf`;
  await exportPdfDocument(doc, filename);
}

export async function downloadStaffIdCardsPdf(staffList: StaffMember[], settings: SchoolSettings) {
  const logo = await resolveLogoDataUrl(settings);
  const cardW = 85.6;
  const cardH = 54;
  const validThru = getSessionExpiry(settings.academicSession);
  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
  const marginX = 14;
  const marginY = 14;
  const gapX = 10;
  const gapY = 10;

  for (let i = 0; i < staffList.length; i++) {
    const stf = staffList[i];
    if (i > 0 && i % 4 === 0) doc.addPage('a4', 'portrait');
    const row = i % 4;
    const oy = marginY + row * (cardH + gapY);
    const ox = marginX;

    doc.setDrawColor(11, 31, 58);
    doc.setLineWidth(0.45);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(ox, oy, cardW, cardH, 2.2, 2.2, 'FD');

    if (settings.templates.showWatermark) {
      drawWatermarkLogo(doc, logo, ox + cardW * 0.56, oy + 31, 22, 0.07);
    }

    doc.setFillColor(11, 31, 58);
    doc.rect(ox + 0.4, oy + 0.4, cardW - 0.8, 12.2, 'F');
    doc.setFillColor(217, 119, 6);
    doc.rect(ox + 0.4, oy + 12.6, cardW - 0.8, 1.1, 'F');

    if (logo) {
      doc.setFillColor(255, 255, 255);
      doc.circle(ox + 7.2, oy + 6.5, 4.6, 'F');
      addImageSafe(doc, logo, ox + 3.1, oy + 2.4, 8.2, 8.2);
    }
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.text(settings.schoolName, ox + 13.5, oy + 4.9, {maxWidth: 70});
    doc.setTextColor(253, 224, 71);
    doc.setFontSize(5.2);
    doc.text('OFFICIAL FACULTY & STAFF IDENTITY CARD', ox + 13.5, oy + 9.5);

    doc.setFillColor(248, 250, 252);
    doc.rect(ox + 0.4, oy + 13.7, cardW - 0.8, 4.2, 'F');
    doc.setTextColor(11, 31, 58);
    doc.setFontSize(5.2);
    doc.text(`SERIAL: FAC-${stf.staffUid}`, ox + 3.2, oy + 16.5);
    doc.setTextColor(180, 83, 9);
    doc.text(`VALID: ${validThru.toUpperCase()}`, ox + cardW - 3.2, oy + 16.5, {align: 'right'});

    doc.setDrawColor(11, 31, 58);
    doc.setLineWidth(0.3);
    doc.rect(ox + 3.2, oy + 19.2, 18.5, 22);
    if (!addImageSafe(doc, stf.photoDataUrl, ox + 3.6, oy + 19.6, 17.7, 21.2)) {
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(5.5);
      doc.text('STAFF', ox + 12.4, oy + 30.5, {align: 'center'});
    }

    doc.setTextColor(11, 31, 58);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.text(stf.name.toUpperCase(), ox + 23.8, oy + 21.8, {maxWidth: 42});
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(180, 83, 9);
    doc.setFontSize(5.8);
    doc.text(stf.designation, ox + 23.8, oy + 25.3, {maxWidth: 42});
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(5.4);
    doc.text(`S/D of: ${stf.fatherName || '-'}`, ox + 23.8, oy + 28.8, {maxWidth: 42});
    doc.text(`Qual: ${stf.qualification || '-'}`, ox + 23.8, oy + 32.3, {maxWidth: 42});
    doc.text(`ID: ${stf.staffUid}  |  Join: ${stf.joiningDate}`, ox + 23.8, oy + 35.8, {maxWidth: 42});
    doc.text(`Mobile: ${stf.mobile}`, ox + 23.8, oy + 39.3, {maxWidth: 42});

    const qrUrl = await QRCode.toDataURL(stf.staffUid, {margin: 0, width: 140});
    doc.setDrawColor(203, 213, 225);
    doc.rect(ox + 67.2, oy + 19.2, 15.2, 15.2);
    addImageSafe(doc, qrUrl, ox + 67.7, oy + 19.7, 14.2, 14.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.2);
    doc.text('VERIFY ID', ox + 74.8, oy + 36.8, {align: 'center'});

    doc.setFillColor(11, 31, 58);
    doc.rect(ox + 0.4, oy + 47.2, cardW - 0.8, 6.4, 'F');
    doc.setFillColor(217, 119, 6);
    doc.rect(ox + 0.4, oy + 47.2, cardW - 0.8, 0.7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(5);
    doc.text(
      `PRINCIPAL: ${settings.principalName.toUpperCase()}   |   ${settings.campusPhone}`,
      ox + cardW / 2,
      oy + 51.3,
      {align: 'center'},
    );

    // Back side
    const bx = marginX + cardW + gapX;
    doc.setDrawColor(11, 31, 58);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(bx, oy, cardW, cardH, 2.2, 2.2, 'FD');
    doc.setFillColor(11, 31, 58);
    doc.rect(bx + 0.4, oy + 0.4, cardW - 0.8, 8.6, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    doc.text('FACULTY ASSIGNMENT & AUTHORITY SEAL', bx + cardW / 2, oy + 5.8, {align: 'center'});

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.text(`Subjects: ${stf.subjects.join(', ') || 'General Faculty'}`, bx + 4, oy + 14, {maxWidth: cardW - 8});
    doc.text(`Classes: ${stf.assignedClasses.join(', ') || 'All Assigned Classes'}`, bx + 4, oy + 20.5, {
      maxWidth: cardW - 8,
    });
    doc.text(`Address: ${stf.address || 'Saleem Khel, Mianwali'}`, bx + 4, oy + 27, {
      maxWidth: cardW - 8,
    });
    doc.setFontSize(5.1);
    doc.text(settings.templates.idCardBackInstructions, bx + 4, oy + 33.5, {maxWidth: cardW - 8});

    doc.setDrawColor(11, 31, 58);
    doc.circle(bx + 12, oy + 46.8, 4.2, 'S');
    doc.setFontSize(3.6);
    doc.text('SCHOOL', bx + 12, oy + 46.3, {align: 'center'});
    doc.text('STAMP', bx + 12, oy + 48.1, {align: 'center'});

    doc.setDrawColor(100, 116, 139);
    doc.line(bx + 24, oy + 47.6, bx + 58, oy + 47.6);
    doc.setFontSize(5);
    doc.text(`Principal (${settings.principalName})`, bx + 41, oy + 50.8, {align: 'center'});
    doc.text(settings.academicSession, bx + cardW - 4, oy + 50.8, {align: 'right'});
  }

  await exportPdfDocument(doc, `Official_Staff_ID_Cards_${staffList.length}.pdf`);
}

export async function downloadRollNumberSlipsPdf(
  students: Student[],
  exam: Exam,
  settings: SchoolSettings,
  options: {slipsPerPage: 1 | 2},
) {
  if (!exam.timetable || exam.timetable.length === 0) {
    throw new Error('Cannot generate Roll Number Slips: This examination has no date sheet / timetable.');
  }

  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const logo = await resolveLogoDataUrl(settings);
  const pageW = doc.internal.pageSize.getWidth();
  const perPage = options.slipsPerPage;

  for (let idx = 0; idx < students.length; idx++) {
    const st = students[idx];
    const slotInPage = idx % perPage;
    if (idx > 0 && slotInPage === 0) {
      doc.addPage();
    }

    const oy = perPage === 1 ? 10 : slotInPage === 0 ? 8 : 150;
    const slipH = perPage === 1 ? 265 : 136;

    // Outer frame
    doc.setDrawColor(11, 31, 58);
    doc.setLineWidth(0.5);
    doc.rect(10, oy, pageW - 20, slipH);

    // Header
    doc.setFillColor(11, 31, 58);
    doc.rect(10, oy, pageW - 20, 18, 'F');
    doc.setFillColor(230, 138, 0);
    doc.rect(10, oy + 18, pageW - 20, 1, 'F');

    if (logo) {
      doc.setFillColor(255, 255, 255);
      doc.circle(20, oy + 9, 7, 'F');
      addImageSafe(doc, logo, 13.5, oy + 2.5, 13, 13);
    }

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(settings.schoolName, pageW / 2 + 4, oy + 6.5, {align: 'center'});
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(`${settings.address}  |  Ph: ${settings.campusPhone}`, pageW / 2 + 4, oy + 11.2, {align: 'center'});
    doc.setTextColor(253, 224, 71);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(`ROLL NUMBER SLIP — ${exam.name.toUpperCase()} (${exam.academicSession})`, pageW / 2 + 4, oy + 16, {
      align: 'center',
    });

    // Student info & photo
    const infoY = oy + 22;
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`Roll Number: ${st.rollNumber}`, 14, infoY + 4);
    doc.text(`Student ID: ${st.studentUid}`, 78, infoY + 4);
    doc.text(`Class: ${st.className} (${st.section})`, 132, infoY + 4);

    doc.setFont('helvetica', 'normal');
    doc.text(`Student Name: ${st.name}`, 14, infoY + 10);
    doc.text(`Father's Name: ${st.fatherName}`, 95, infoY + 10);
    doc.text(`Admission No: ${st.admissionNo}`, 14, infoY + 16);
    doc.text(`Exam Timings: ${exam.timings}`, 95, infoY + 16);

    doc.setDrawColor(203, 213, 225);
    doc.rect(pageW - 36, infoY, 22, 24);
    if (!addImageSafe(doc, st.photoDataUrl, pageW - 35.5, infoY + 0.5, 21, 23)) {
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text('Photo', pageW - 25, infoY + 13, {align: 'center'});
    }

    // Date Sheet Table
    autoTable(doc, {
      startY: infoY + 26,
      margin: {left: 14, right: 14},
      head: [['#', 'Subject', 'Exam Date', 'Day', 'Exam Time', 'Total Marks']],
      body: exam.timetable.map((item, idx2) => [
        String(idx2 + 1),
        item.subject,
        item.examDate,
        getDayName(item.examDate),
        `${item.startTime} - ${item.endTime}`,
        String(item.totalMarks),
      ]),
      theme: 'grid',
      headStyles: {fillColor: [11, 31, 58], textColor: 255, fontSize: 7.5, cellPadding: 1.5},
      styles: {fontSize: 7.5, cellPadding: 1.5},
    });

    const tableEndY = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 4;
    const footerY = oy + slipH - 14;

    doc.setTextColor(51, 65, 85);
    doc.setFontSize(6.8);
    if (tableEndY < footerY - 6) {
      const noteText = exam.notes ? `Instructions: ${exam.notes}  |  ${settings.templates.rollSlipInstructions}` : `Instructions: ${settings.templates.rollSlipInstructions}`;
      doc.text(noteText, 14, tableEndY + 2, {
        maxWidth: pageW - 28,
      });
    }

    doc.setDrawColor(100, 116, 139);
    doc.rect(14, footerY - 6, 30, 12);
    doc.setFontSize(6.5);
    doc.text('School Stamp', 29, footerY + 1, {align: 'center'});

    doc.line(pageW - 60, footerY + 2, pageW - 15, footerY + 2);
    doc.text(`Principal (${settings.principalName})`, pageW - 37.5, footerY + 6, {align: 'center'});

    if (perPage === 2 && slotInPage === 0 && idx + 1 < students.length) {
      doc.setDrawColor(148, 163, 184);
      doc.setLineDashPattern([2, 2], 0);
      doc.line(10, 147, pageW - 10, 147);
      doc.setLineDashPattern([], 0);
    }
  }

  const fileName =
    students.length === 1
      ? `Roll_Slip_${students[0].rollNumber}_${students[0].name.replace(/\s+/g, '_')}.pdf`
      : `Roll_Number_Slips_${exam.className.replace(/\s+/g, '_')}_${students.length}.pdf`;
  await exportPdfDocument(doc, fileName);
}

export type ChallanPrintMode =
  | 'individual-2copy'
  | '1-per-page'
  | '2-per-page'
  | '4-per-page'
  | '3copy-landscape';

function drawChallanBlock(
  doc: jsPDF,
  ch: FeeChallan,
  st: Student | undefined,
  settings: SchoolSettings,
  logo: string | null,
  qrDataUrl: string | null,
  ox: number,
  oy: number,
  w: number,
  h: number,
  copyLabel: string,
  compact: boolean,
) {
  const pageW = doc.internal.pageSize.getWidth();
  const headerH = compact ? 15 : 19;
  doc.setDrawColor(11, 31, 58);
  doc.setLineWidth(0.45);
  doc.setFillColor(255, 255, 255);
  doc.rect(ox, oy, w, h, 'FD');

  doc.setFillColor(11, 31, 58);
  doc.rect(ox, oy, w, headerH, 'F');
  doc.setFillColor(217, 119, 6);
  doc.rect(ox, oy + headerH, w, 1, 'F');

  if (logo) {
    const r = compact ? 5 : 6.2;
    doc.setFillColor(255, 255, 255);
    doc.circle(ox + 3 + r, oy + headerH / 2, r, 'F');
    addImageSafe(doc, logo, ox + 3 + 0.8, oy + headerH / 2 - r + 0.8, (r - 0.8) * 2, (r - 0.8) * 2);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 7.2 : 9.5);
  doc.text(settings.schoolName, ox + (compact ? 15 : 19), oy + (compact ? 6 : 7.5), {
    maxWidth: w - (compact ? 18 : 22),
  });
  doc.setFontSize(compact ? 6.2 : 7.8);
  doc.setTextColor(253, 224, 71);
  doc.text(`OFFICIAL FEE CHALLAN  —  ${copyLabel}`, ox + (compact ? 15 : 19), oy + (compact ? 11.8 : 14.5));

  // Student & Challan Identity block
  const infoY = oy + headerH + 4.5;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 6.8 : 8.3);
  doc.text(`Challan #: ${ch.challanNo}`, ox + 3.5, infoY);
  doc.setFont('helvetica', 'normal');
  if (compact) {
    doc.text(`Month: ${ch.monthKey} | Due: ${ch.dueDate}`, ox + 3.5, infoY + 4);
    doc.text(`Student: ${st?.name || `#${ch.studentId}`} (${st?.rollNumber || '-'})`, ox + 3.5, infoY + 8);
    doc.text(`Father: ${st?.fatherName || '-'} | ${st?.className || '-'} (${st?.section || '-'})`, ox + 3.5, infoY + 12);
    doc.text(`ID: ${st?.studentUid || '-'} | Status: ${ch.status}`, ox + 3.5, infoY + 16);
  } else {
    doc.text(`Month: ${ch.monthKey}   |   Due Date: ${ch.dueDate}   |   Status: ${ch.status.toUpperCase()}`, ox + w - 3.5, infoY, {
      align: 'right',
    });
    doc.text(`Student Name: ${st?.name || `#${ch.studentId}`}`, ox + 3.5, infoY + 5.2);
    doc.text(`Father's Name: ${st?.fatherName || '-'}`, ox + w / 2, infoY + 5.2);
    doc.text(`Class & Section: ${st?.className || '-'} (${st?.section || '-'})   |   Roll No: ${st?.rollNumber || '-'}`, ox + 3.5, infoY + 10.2);
    doc.text(`Student ID: ${st?.studentUid || '-'}   |   Adm #: ${st?.admissionNo || '-'}`, ox + w / 2, infoY + 10.2);
  }

  if (qrDataUrl && !compact) {
    addImageSafe(doc, qrDataUrl, ox + w - 18, infoY + 13.5, 14, 14);
  }

  const feeRows: Array<[string, string]> = [
    ['Monthly Tuition Fee', `PKR ${ch.tuitionFee.toLocaleString()}`],
    ...(ch.admissionFee > 0 ? [['Admission Fee', `PKR ${ch.admissionFee.toLocaleString()}`] as [string, string]] : []),
    ...(ch.examFee > 0 ? [['Examination Fee', `PKR ${ch.examFee.toLocaleString()}`] as [string, string]] : []),
    ...(ch.annualFee > 0 ? [['Annual Charges', `PKR ${ch.annualFee.toLocaleString()}`] as [string, string]] : []),
    ...(ch.otherCharges > 0 ? [['Other / Late Charges', `PKR ${ch.otherCharges.toLocaleString()}`] as [string, string]] : []),
    ['Previous Arrears / Balance', `PKR ${ch.previousBalance.toLocaleString()}`],
    ...(ch.discount + ch.scholarship > 0
      ? [['Discount / Scholarship (-)', `-PKR ${(ch.discount + ch.scholarship).toLocaleString()}`] as [string, string]]
      : []),
    ['Total Payable', `PKR ${ch.totalAmount.toLocaleString()}`],
    ['Paid Amount', `PKR ${ch.paidAmount.toLocaleString()}`],
    ['Net Balance Due', `PKR ${ch.balanceAmount.toLocaleString()}`],
  ];

  autoTable(doc, {
    startY: compact ? infoY + 19 : infoY + 14,
    margin: {
      left: ox + 3.5,
      right: pageW - (ox + w - (compact ? 3.5 : 21)),
    },
    head: [['Fee Particular', 'Amount']],
    body: feeRows,
    theme: 'grid',
    headStyles: {
      fillColor: [11, 31, 58],
      textColor: 255,
      fontSize: compact ? 6.4 : 7.6,
      cellPadding: compact ? 1.1 : 1.5,
    },
    styles: {
      fontSize: compact ? 6.4 : 7.6,
      cellPadding: compact ? 1.1 : 1.5,
    },
    columnStyles: {1: {halign: 'right', fontStyle: 'bold'}},
  });

  const signY = oy + h - (compact ? 7 : 10);
  doc.setDrawColor(100, 116, 139);
  doc.setFontSize(compact ? 5.8 : 7);
  doc.setTextColor(51, 65, 85);
  doc.line(ox + 4, signY, ox + w * 0.36, signY);
  doc.text('Cashier / Office Sign', ox + 4 + (w * 0.32) / 2, signY + 3.5, {align: 'center'});
  doc.line(ox + w * 0.62, signY, ox + w - 4, signY);
  doc.text('Parent / Depositor Sign', ox + w * 0.81, signY + 3.5, {align: 'center'});
}

export async function downloadFeeChallansPdf(
  challans: FeeChallan[],
  studentsMap: Map<number, Student>,
  settings: SchoolSettings,
  options?: {mode?: ChallanPrintMode},
) {
  if (challans.length === 0) {
    throw new Error('Select at least one fee challan to generate PDF.');
  }
  const mode: ChallanPrintMode = options?.mode || 'individual-2copy';
  const logo = await resolveLogoDataUrl(settings);

  if (mode === '3copy-landscape') {
    const doc = new jsPDF({orientation: 'landscape', unit: 'mm', format: 'a4'});
    const copies = ['BANK COPY', 'SCHOOL COPY', 'STUDENT COPY'];
    const colW = 88;
    const startX = 10;
    const gap = 6.5;

    for (let i = 0; i < challans.length; i++) {
      if (i > 0) doc.addPage('a4', 'landscape');
      const ch = challans[i];
      const st = studentsMap.get(ch.studentId);
      const qr = await QRCode.toDataURL(ch.challanNo, {margin: 0, width: 120});
      for (let c = 0; c < 3; c++) {
        const ox = startX + c * (colW + gap);
        drawChallanBlock(doc, ch, st, settings, logo, qr, ox, 10, colW, 190, copies[c], true);
      }
    }
    const filename =
      challans.length === 1
        ? `Fee_Challan_${challans[0].challanNo}.pdf`
        : `Fee_Challans_${challans.length}_Students.pdf`;
    await exportPdfDocument(doc, filename);
    return;
  }

  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
  const pageW = doc.internal.pageSize.getWidth();

  if (mode === 'individual-2copy') {
    for (let i = 0; i < challans.length; i++) {
      if (i > 0) doc.addPage('a4', 'portrait');
      const ch = challans[i];
      const st = studentsMap.get(ch.studentId);
      const qr = await QRCode.toDataURL(ch.challanNo, {margin: 0, width: 120});

      drawChallanBlock(doc, ch, st, settings, logo, qr, 10, 8, pageW - 20, 132, 'PARENT COPY', false);

      doc.setDrawColor(148, 163, 184);
      doc.setLineDashPattern([2.5, 2.5], 0);
      doc.line(10, 147, pageW - 10, 147);
      doc.setLineDashPattern([], 0);
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text('CUT HERE FOR SCHOOL OFFICE COPY', pageW / 2, 145.5, {align: 'center'});

      drawChallanBlock(doc, ch, st, settings, logo, qr, 10, 154, pageW - 20, 132, 'SCHOOL OFFICE COPY', false);
    }
  } else if (mode === '1-per-page') {
    for (let i = 0; i < challans.length; i++) {
      if (i > 0) doc.addPage('a4', 'portrait');
      const ch = challans[i];
      const st = studentsMap.get(ch.studentId);
      const qr = await QRCode.toDataURL(ch.challanNo, {margin: 0, width: 120});
      drawChallanBlock(doc, ch, st, settings, logo, qr, 12, 12, pageW - 24, 270, 'OFFICIAL FEE CHALLAN', false);
    }
  } else if (mode === '2-per-page') {
    for (let i = 0; i < challans.length; i++) {
      const slot = i % 2;
      if (i > 0 && slot === 0) doc.addPage('a4', 'portrait');
      const ch = challans[i];
      const st = studentsMap.get(ch.studentId);
      const qr = await QRCode.toDataURL(ch.challanNo, {margin: 0, width: 120});
      const oy = slot === 0 ? 8 : 154;
      drawChallanBlock(doc, ch, st, settings, logo, qr, 10, oy, pageW - 20, 132, 'STUDENT FEE CHALLAN', false);
      if (slot === 0 && i + 1 < challans.length) {
        doc.setDrawColor(148, 163, 184);
        doc.setLineDashPattern([2, 2], 0);
        doc.line(10, 147, pageW - 10, 147);
        doc.setLineDashPattern([], 0);
      }
    }
  } else if (mode === '4-per-page') {
    const cardW = 91;
    const cardH = 134;
    const marginX = 10;
    const marginY = 10;
    const gapX = 8;
    const gapY = 9;
    for (let i = 0; i < challans.length; i++) {
      const slot = i % 4;
      if (i > 0 && slot === 0) doc.addPage('a4', 'portrait');
      const col = slot % 2;
      const row = Math.floor(slot / 2);
      const ch = challans[i];
      const st = studentsMap.get(ch.studentId);
      drawChallanBlock(
        doc,
        ch,
        st,
        settings,
        logo,
        null,
        marginX + col * (cardW + gapX),
        marginY + row * (cardH + gapY),
        cardW,
        cardH,
        'FEE CHALLAN',
        true,
      );
      if (slot === 0) {
        doc.setDrawColor(203, 213, 225);
        doc.setLineDashPattern([2, 2], 0);
        doc.line(pageW / 2, 8, pageW / 2, 288);
        doc.line(8, 148.5, pageW - 8, 148.5);
        doc.setLineDashPattern([], 0);
      }
    }
  }

  const filename =
    challans.length === 1
      ? `Fee_Challan_${challans[0].challanNo}.pdf`
      : `Fee_Challans_${mode}_${challans.length}.pdf`;
  await exportPdfDocument(doc, filename);
}

export async function downloadFeeReceiptsPdf(
  payments: FeePayment[],
  studentsMap: Map<number, Student>,
  settings: SchoolSettings,
  options?: {perPage?: 1 | 2 | 4},
) {
  if (payments.length === 0) {
    throw new Error('Select at least one fee payment receipt.');
  }
  const perPage = options?.perPage || 1;
  if (payments.length === 1 && perPage === 1) {
    const payment = payments[0];
    const student = studentsMap.get(payment.studentId);
    const doc = new jsPDF({unit: 'mm', format: 'a5'});
    let y = await drawSchoolHeader(doc, settings, 'OFFICIAL FEE PAYMENT RECEIPT', 8);

    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`Receipt No: ${payment.receiptNo}`, 12, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.text(`Date: ${payment.paymentDate}`, 136, y + 3, {align: 'right'});

    y += 10;
    doc.text(`Student Name: ${student?.name || `#${payment.studentId}`}`, 12, y);
    doc.text(`Father's Name: ${student?.fatherName || '-'}`, 12, y + 6);
    doc.text(`Class: ${student?.className || '-'} (${student?.section || '-'})   |   Roll No: ${student?.rollNumber || '-'}`, 12, y + 12);
    doc.text(`Fee Month: ${payment.monthKey}   |   Method: ${payment.paymentMethod}`, 12, y + 18);

    autoTable(doc, {
      startY: y + 24,
      margin: {left: 12, right: 12},
      head: [['Description', 'Amount (PKR)']],
      body: [
        ['Previous / Total Balance', `PKR ${payment.previousBalance.toLocaleString()}`],
        ['Discount Applied', `PKR ${payment.discountGiven.toLocaleString()}`],
        ['Amount Received', `PKR ${payment.amountReceived.toLocaleString()}`],
        ['Remaining Balance', `PKR ${payment.remainingBalance.toLocaleString()}`],
      ],
      theme: 'grid',
      headStyles: {fillColor: [21, 128, 61], textColor: 255},
      columnStyles: {1: {halign: 'right'}},
    });

    const endY = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 14;
    doc.setFontSize(8);
    doc.text(settings.templates.feeReceiptFooter, 12, endY, {maxWidth: 124});
    doc.line(90, endY + 18, 136, endY + 18);
    doc.text(`Authorized Signature (${payment.receivedBy})`, 113, endY + 23, {align: 'center'});

    await exportPdfDocument(doc, `Fee_Receipt_${payment.receiptNo}.pdf`);
    return;
  }

  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
  const pageW = doc.internal.pageSize.getWidth();
  const logo = await resolveLogoDataUrl(settings);

  for (let i = 0; i < payments.length; i++) {
    const payment = payments[i];
    const student = studentsMap.get(payment.studentId);
    const slot = i % perPage;
    if (i > 0 && slot === 0) doc.addPage('a4', 'portrait');

    const cardW = perPage === 4 ? 91 : pageW - 20;
    const cardH = perPage === 1 ? 265 : perPage === 2 ? 132 : 134;
    const ox = perPage === 4 ? 10 + (slot % 2) * (cardW + 8) : 10;
    const oy =
      perPage === 1
        ? 12
        : perPage === 2
          ? slot === 0
            ? 8
            : 154
          : 10 + Math.floor(slot / 2) * (cardH + 9);
    const compact = perPage === 4;

    doc.setDrawColor(21, 128, 61);
    doc.setLineWidth(0.45);
    doc.rect(ox, oy, cardW, cardH);

    doc.setFillColor(11, 31, 58);
    doc.rect(ox, oy, cardW, compact ? 14 : 18, 'F');
    if (logo) {
      doc.setFillColor(255, 255, 255);
      doc.circle(ox + 8, oy + (compact ? 7 : 9), compact ? 4.5 : 6, 'F');
      addImageSafe(doc, logo, ox + 4.2, oy + (compact ? 3.2 : 3.8), compact ? 7.6 : 10.4, compact ? 7.6 : 10.4);
    }
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 7 : 9.5);
    doc.text(settings.schoolName, ox + 15, oy + (compact ? 6 : 7.5), {maxWidth: cardW - 18});
    doc.setTextColor(134, 239, 172);
    doc.setFontSize(compact ? 6 : 7.8);
    doc.text('OFFICIAL FEE PAYMENT RECEIPT', ox + 15, oy + (compact ? 11.2 : 14));

    const infoY = oy + (compact ? 18 : 23);
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(compact ? 6.8 : 8.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`Receipt: ${payment.receiptNo}`, ox + 3.5, infoY);
    doc.setFont('helvetica', 'normal');
    doc.text(`Date: ${payment.paymentDate}`, ox + cardW - 3.5, infoY, {align: 'right'});
    doc.text(`Student: ${student?.name || `#${payment.studentId}`} (${student?.rollNumber || '-'})`, ox + 3.5, infoY + 4.8);
    doc.text(`Father: ${student?.fatherName || '-'} | ${student?.className || '-'}`, ox + 3.5, infoY + 9.4);
    doc.text(`Month: ${payment.monthKey} | Method: ${payment.paymentMethod}`, ox + 3.5, infoY + 14);

    autoTable(doc, {
      startY: infoY + 17.5,
      margin: {left: ox + 3.5, right: pageW - (ox + cardW - 3.5)},
      head: [['Description', 'Amount']],
      body: [
        ['Previous Balance', `PKR ${payment.previousBalance.toLocaleString()}`],
        ['Discount Given', `PKR ${payment.discountGiven.toLocaleString()}`],
        ['Amount Received', `PKR ${payment.amountReceived.toLocaleString()}`],
        ['Remaining Balance', `PKR ${payment.remainingBalance.toLocaleString()}`],
      ],
      theme: 'grid',
      headStyles: {fillColor: [21, 128, 61], textColor: 255, fontSize: compact ? 6.5 : 8, cellPadding: 1.4},
      styles: {fontSize: compact ? 6.5 : 8, cellPadding: 1.4},
      columnStyles: {1: {halign: 'right', fontStyle: 'bold'}},
    });

    const sigY = oy + cardH - 8;
    doc.setFontSize(compact ? 6 : 7.5);
    doc.text(settings.templates.feeReceiptFooter, ox + 3.5, sigY - 5, {maxWidth: cardW - 42});
    doc.line(ox + cardW - 44, sigY, ox + cardW - 4, sigY);
    doc.text(`Received By: ${payment.receivedBy}`, ox + cardW - 24, sigY + 4, {align: 'center'});
  }

  await exportPdfDocument(doc, `Fee_Receipts_${payments.length}_Pages.pdf`);
}

export async function downloadFeeReceiptPdf(
  payment: FeePayment,
  student: Student | undefined,
  settings: SchoolSettings,
) {
  const map = new Map<number, Student>();
  if (student) map.set(student.id, student);
  await downloadFeeReceiptsPdf([payment], map, settings, {perPage: 1});
}

export async function downloadSalaryReceiptPdf(
  salary: StaffSalary,
  staff: StaffMember | undefined,
  settings: SchoolSettings,
) {
  const doc = new jsPDF({unit: 'mm', format: 'a5'});
  let y = await drawSchoolHeader(doc, settings, 'OFFICIAL SALARY PAY SLIP', 8);

  doc.setFontSize(9.5);
  doc.text(`Receipt No: ${salary.receiptNo}`, 12, y + 3);
  doc.text(`Payment Date: ${salary.paymentDate}`, 136, y + 3, {align: 'right'});

  y += 10;
  doc.text(`Staff Name: ${staff?.name || `#${salary.staffId}`}`, 12, y);
  doc.text(`Staff ID: ${staff?.staffUid || '-'}   |   Designation: ${staff?.designation || '-'}`, 12, y + 6);
  doc.text(`Salary Month: ${salary.monthKey}   |   Method: ${salary.paymentMethod}`, 12, y + 12);

  autoTable(doc, {
    startY: y + 18,
    margin: {left: 12, right: 12},
    head: [['Salary Component', 'Amount (PKR)']],
    body: [
      ['Basic Salary', `PKR ${salary.basicSalary.toLocaleString()}`],
      ['Allowances (+)', `PKR ${salary.allowances.toLocaleString()}`],
      ['Deductions (-)', `PKR ${salary.deductions.toLocaleString()}`],
      ['Net Paid Salary', `PKR ${salary.netSalary.toLocaleString()}`],
    ],
    theme: 'grid',
    headStyles: {fillColor: [11, 31, 58], textColor: 255},
    columnStyles: {1: {halign: 'right'}},
  });

  const endY = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 22;
  doc.setFontSize(8.5);
  doc.line(12, endY, 55, endY);
  doc.text('Employee Signature', 33, endY + 5, {align: 'center'});
  doc.line(90, endY, 136, endY);
  doc.text(`Principal (${settings.principalName})`, 113, endY + 5, {align: 'center'});

  await exportPdfDocument(doc, `Salary_Slip_${salary.receiptNo}.pdf`);
}

export async function downloadResultCardsPdf(
  students: Student[],
  exam: Exam,
  allMarks: ExamMark[],
  allAttendance: AttendanceRecord[],
  settings: SchoolSettings,
  remarksByStudentId?: Record<
    number,
    {teacherRemarks?: string; principalRemarks?: string; strengths?: string; improvements?: string}
  >,
) {
  const summaries = computeExamResultsForClass(
    students,
    exam,
    allMarks,
    settings.gradingRules,
    settings.passingPercentage,
  );
  const logo = await resolveLogoDataUrl(settings);
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const pageW = doc.internal.pageSize.getWidth();
  const issueDate = new Date().toISOString().slice(0, 10);
  const cfg = settings.templates.resultCardConfig || {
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
    logoSizeMm: 22,
    photoWidthMm: 22,
  };
  const primaryRgb = hexToRgb(cfg.primaryHex, [11, 31, 58]);
  const accentRgb = hexToRgb(cfg.accentHex, [217, 119, 6]);
  const fScale = Math.min(1.15, Math.max(0.85, cfg.fontScale || 1));

  for (let i = 0; i < summaries.length; i++) {
    if (i > 0) doc.addPage();
    const res = summaries[i];
    const st = res.student;
    const dmcSerial = `DMC-${exam.id}-${st.studentUid}`;

    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(1.2);
    doc.rect(6.5, 6.5, pageW - 13, 284);
    doc.setDrawColor(...accentRgb);
    doc.setLineWidth(0.5);
    doc.rect(8.8, 8.8, pageW - 17.6, 279.4);

    if (settings.templates.showWatermark) {
      drawWatermarkLogo(doc, logo, pageW / 2, 165, 85, 0.06);
    }

    doc.setFillColor(...primaryRgb);
    doc.rect(10.5, 10.5, pageW - 21, 27, 'F');
    doc.setFillColor(...accentRgb);
    doc.rect(10.5, 37.5, pageW - 21, 1.4, 'F');

    if (logo) {
      const logoDraw = Math.min(24, Math.max(14, cfg.logoSizeMm || 20));
      doc.setFillColor(255, 255, 255);
      doc.circle(23.5, 24, logoDraw / 2 + 1, 'F');
      addImageSafe(doc, logo, 23.5 - logoDraw / 2, 24 - logoDraw / 2, logoDraw, logoDraw);
    }

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5 * fScale);
    doc.text(settings.schoolName, pageW / 2 + 7, 19.5, {align: 'center'});
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8 * fScale);
    doc.setTextColor(226, 232, 240);
    doc.text(`${settings.address}  |  Ph: ${settings.campusPhone}`, pageW / 2 + 7, 25, {align: 'center'});
    doc.setTextColor(253, 224, 71);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5 * fScale);
    doc.text(
      `DETAILED MARKS CERTIFICATE (DMC) — ${exam.name.toUpperCase()} (${exam.academicSession})`,
      pageW / 2 + 7,
      32.5,
      {align: 'center'},
    );

    doc.setFillColor(248, 250, 252);
    doc.rect(11.5, 40.5, pageW - 23, 6.5, 'F');
    doc.setTextColor(...primaryRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(`DMC Serial No: ${dmcSerial}`, 14, 44.8);
    doc.text(
      settings.templates.resultCardHeader || `Official ${cfg.preset} Academic Progress Report`,
      pageW / 2,
      44.8,
      {align: 'center'},
    );
    doc.text(`Date of Issue: ${issueDate}`, pageW - 14, 44.8, {align: 'right'});

    const infoY = 49.5;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.rect(11.5, infoY, pageW - 23, 33);

    const pW = Math.min(26, Math.max(18, cfg.photoWidthMm || 24));
    const pH = 29;
    doc.setDrawColor(...primaryRgb);
    doc.rect(pageW - 15 - pW, infoY + 2, pW, pH);
    if (!addImageSafe(doc, st.photoDataUrl, pageW - 14.5 - pW, infoY + 2.5, pW - 1, pH - 1)) {
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text('PHOTO', pageW - 15 - pW / 2, infoY + 17, {align: 'center'});
    }

    if (cfg.showQr) {
      const dmcQrPayload = JSON.stringify({
        uid: st.studentUid,
        dmc: dmcSerial,
        exam: exam.name,
        obt: res.obtainedMarks,
        tot: res.totalMarks,
        pct: res.percentage,
      });
      const dmcQr = await QRCode.toDataURL(dmcQrPayload, {margin: 0, width: 150});
      const qrLeft = pageW - 15 - pW - 25.5;
      doc.setDrawColor(203, 213, 225);
      doc.rect(qrLeft, infoY + 2, 22, 22);
      addImageSafe(doc, dmcQr, qrLeft + 0.5, infoY + 2.5, 21, 21);
      doc.setFontSize(5);
      doc.setTextColor(71, 85, 105);
      doc.text('VERIFY RESULT', qrLeft + 11, infoY + 27.5, {align: 'center'});
    }

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5 * fScale);
    if (containsUrduOrArabic(st.name)) {
      drawTextOrUrdu(doc, `Candidate Name:  ${st.name}`, 14.5, infoY + 7);
    } else {
      doc.text(`Candidate Name:  ${st.name}`, 14.5, infoY + 7);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8 * fScale);
    doc.text(`Father's Name:  ${st.fatherName}`, 14.5, infoY + 13);
    doc.text(`Class & Section:  ${st.className} (${st.section})`, 14.5, infoY + 19);
    doc.text(`Roll Number:  ${st.rollNumber}     |     Student ID:  ${st.studentUid}`, 14.5, infoY + 25);
    doc.text(`Admission No:  ${st.admissionNo}     |     DOB:  ${st.dob || 'On Record'}`, 14.5, infoY + 30.5);

    const headCols: string[] = ['#', 'Subject', 'Max Marks'];
    if (cfg.showPassMarks) headCols.push('Pass Marks');
    headCols.push('Obtained');
    if (cfg.showPercentage) headCols.push('% Age');
    if (cfg.showGrade) headCols.push('Grade');
    if (cfg.showStatus) headCols.push('Status');
    if (cfg.showRemarks) headCols.push('Remarks');

    const bodyRows = res.subjects.map((sub, idx2) => {
      const subConf = settings.subjectConfigs?.[sub.subject];
      const passMarks =
        subConf && subConf.totalMarks === sub.totalMarks
          ? subConf.passMarks
          : Math.ceil(sub.totalMarks * (settings.passingPercentage / 100));
      const row: string[] = [String(idx2 + 1), sub.subject, String(sub.totalMarks)];
      if (cfg.showPassMarks) row.push(String(passMarks));
      row.push(sub.missing ? 'Absent' : String(sub.obtainedMarks));
      if (cfg.showPercentage) row.push(sub.missing ? '-' : `${sub.percentage}%`);
      if (cfg.showGrade) row.push(sub.grade);
      if (cfg.showStatus) row.push(sub.missing ? 'Pending' : sub.pass ? 'PASS' : 'FAIL');
      if (cfg.showRemarks) row.push(sub.remarks || (sub.missing ? '-' : sub.pass ? 'Clear' : 'Re-appear'));
      return row;
    });

    autoTable(doc, {
      startY: infoY + 36,
      margin: {left: 11.5, right: 11.5},
      head: [headCols],
      body: bodyRows,
      theme: 'grid',
      headStyles: {fillColor: primaryRgb, textColor: 255, fontSize: 8.2 * fScale, cellPadding: 2.1},
      styles: {fontSize: 8.2 * fScale, cellPadding: 2.1},
      columnStyles: {
        0: {halign: 'center', cellWidth: 8},
        2: {halign: 'center'},
        3: {halign: 'center'},
        4: {halign: 'center', fontStyle: 'bold'},
        5: {halign: 'center'},
        6: {halign: 'center', fontStyle: 'bold'},
      },
    });

    const afterTableY = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 5;
    const stAtt = allAttendance.filter((a) => a.studentId === st.id);
    const presentDays = stAtt.filter((a) => a.status === 'Present' || a.status === 'Late').length;
    const totalDays = stAtt.length;

    doc.setFillColor(res.pass ? 22 : 185, res.pass ? 163 : 28, res.pass ? 74 : 28);
    doc.rect(11.5, afterTableY, pageW - 23, 8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.text(
      res.pass
        ? `RESULT DECLARED: PASSED & PROMOTED   |   CLASS POSITION: ${ordinalSuffix(res.position)}`
        : `RESULT DECLARED: NEEDS IMPROVEMENT   |   CLASS POSITION: ${ordinalSuffix(res.position)}`,
      pageW / 2,
      afterTableY + 5.3,
      {align: 'center'},
    );

    const summaryHead = ['Grand Total', 'Marks Obtained', 'Aggregate %', 'Overall Grade', 'Position'];
    const summaryVals = [
      String(res.totalMarks),
      String(res.obtainedMarks),
      `${res.percentage}%`,
      res.grade,
      ordinalSuffix(res.position),
    ];
    if (cfg.showAttendance) {
      summaryHead.push('Attendance Record');
      summaryVals.push(
        totalDays > 0 ? `${presentDays} / ${totalDays} Days (${Math.round((presentDays / totalDays) * 100)}%)` : 'On Record',
      );
    }

    autoTable(doc, {
      startY: afterTableY + 10,
      margin: {left: 11.5, right: 11.5},
      head: [summaryHead],
      body: [summaryVals],
      theme: 'grid',
      headStyles: {fillColor: accentRgb, textColor: 255, fontSize: 8.2, halign: 'center'},
      styles: {fontSize: 9, fontStyle: 'bold', halign: 'center', cellPadding: 2.5},
    });

    const afterSummaryY = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 5;

    const legendText = settings.gradingRules
      .map((r) => `${r.grade}: ${r.minPercentage}%+ (${r.remarks})`)
      .join('  |  ');
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(11.5, afterSummaryY, pageW - 23, 8, 'FD');
    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.text(`GRADING SCALE:  ${legendText}`, pageW / 2, afterSummaryY + 5, {align: 'center', maxWidth: pageW - 28});

    let remY = afterSummaryY + 13;
    const customRem = remarksByStudentId?.[st.id];
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.5);
    if (customRem?.strengths) {
      doc.setFont('helvetica', 'bold');
      doc.text('Key Strengths:', 12, remY);
      doc.setFont('helvetica', 'normal');
      drawTextOrUrdu(doc, customRem.strengths, 52, remY, {maxWidthMm: pageW - 66});
      remY += 6;
    }
    if (customRem?.improvements) {
      doc.setFont('helvetica', 'bold');
      doc.text('Areas to Improve:', 12, remY);
      doc.setFont('helvetica', 'normal');
      drawTextOrUrdu(doc, customRem.improvements, 52, remY, {maxWidthMm: pageW - 66});
      remY += 6;
    }

    doc.setFont('helvetica', 'bold');
    doc.text('Class Teacher Remarks:', 12, remY);
    doc.setFont('helvetica', 'normal');
    drawTextOrUrdu(doc, customRem?.teacherRemarks || res.remarks, 52, remY, {maxWidthMm: pageW - 66});

    doc.setFont('helvetica', 'bold');
    doc.text('Principal Remarks:', 12, remY + 6.5);
    doc.setFont('helvetica', 'normal');
    const principalNote =
      customRem?.principalRemarks ||
      (res.pass
        ? 'Commendable academic performance. Keep striving for excellence.'
        : 'Requires consistent revision and close supervision at home.');
    drawTextOrUrdu(doc, principalNote, 52, remY + 6.5, {maxWidthMm: pageW - 66});

    const sigY = 264;
    doc.setDrawColor(...primaryRgb);
    doc.circle(pageW - 26, sigY - 11, 9, 'S');
    doc.setFontSize(5.5);
    doc.setTextColor(100, 116, 139);
    doc.text('OFFICIAL', pageW - 26, sigY - 12, {align: 'center'});
    doc.text('SCHOOL SEAL', pageW - 26, sigY - 9, {align: 'center'});

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.5);
    doc.line(14, sigY, 62, sigY);
    doc.text('Class Teacher', 38, sigY + 5, {align: 'center'});
    doc.line(76, sigY, 132, sigY);
    doc.text('Controller of Examinations', 104, sigY + 5, {align: 'center'});
    doc.line(146, sigY, 196, sigY);
    doc.text(`Principal (${settings.principalName})`, 171, sigY + 5, {align: 'center'});

    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${settings.templates.resultCardFooter}   |   Serial: ${dmcSerial}`,
      pageW / 2,
      282.5,
      {align: 'center'},
    );
  }

  const filename =
    students.length === 1
      ? `Official_DMC_${students[0].rollNumber}_${exam.name.replace(/\s+/g, '_')}.pdf`
      : `Official_Class_DMCs_${exam.className.replace(/\s+/g, '_')}.pdf`;
  await exportPdfDocument(doc, filename);
}

export async function downloadCertificatePdf(
  cert: CertificateRecord,
  student: Student,
  settings: SchoolSettings,
) {
  const doc = new jsPDF({orientation: 'landscape', unit: 'mm', format: 'a4'});
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const logo = await resolveLogoDataUrl(settings);

  // Ornamental Navy & Gold double border
  doc.setDrawColor(11, 31, 58);
  doc.setLineWidth(1.8);
  doc.rect(10, 10, pageW - 20, pageH - 20);
  doc.setDrawColor(230, 138, 0);
  doc.setLineWidth(0.7);
  doc.rect(13, 13, pageW - 26, pageH - 26);

  if (logo) addImageSafe(doc, logo, 22, 18, 24, 24);

  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(settings.schoolName, pageW / 2, 28, {align: 'center'});
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`${settings.address}  |  Phone: ${settings.campusPhone}`, pageW / 2, 35, {align: 'center'});

  doc.setFillColor(11, 31, 58);
  doc.rect(75, 45, pageW - 150, 11, 'F');
  doc.setTextColor(253, 224, 71);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(cert.certType.toUpperCase(), pageW / 2, 52.5, {align: 'center'});

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Certificate No: ${cert.certNo}`, 24, 70);
  doc.text(`Date of Issue: ${cert.issueDate}`, pageW - 24, 70, {align: 'right'});

  if (student.photoDataUrl) {
    addImageSafe(doc, student.photoDataUrl, pageW - 52, 78, 28, 34);
  }

  doc.setFontSize(12);
  const bodyText =
    `This is to certify that ${student.name}, Son/Daughter of ${student.fatherName}, ` +
    `bearing Student ID ${student.studentUid} and Admission No. ${student.admissionNo}, ` +
    `is/was a bonafide student of Class ${student.className} (${student.section}) during Academic Session ${settings.academicSession}. ` +
    `Date of Birth according to school admission register is ${student.dob || 'on record'}. ` +
    `${cert.details || 'Their conduct and academic character remained exemplary during their stay at the institution.'}`;

  doc.text(bodyText, 24, 90, {maxWidth: pageW - 85, lineHeightFactor: 1.65});

  doc.setFontSize(9.5);
  doc.text(settings.templates.certificateFooter, pageW / 2, 160, {align: 'center'});

  doc.line(24, 180, 82, 180);
  doc.text('Prepared / Checked By', 53, 185, {align: 'center'});
  doc.line(pageW - 82, 180, pageW - 24, 180);
  doc.text(`Principal (${settings.principalName})`, pageW - 53, 185, {align: 'center'});

  await exportPdfDocument(doc, `${cert.certType.replace(/\s+/g, '_')}_${student.studentUid}.pdf`);
}

export async function downloadExamDateSheetPdf(exam: Exam, settings: SchoolSettings) {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const y = await drawSchoolHeader(doc, settings, `EXAMINATION DATE SHEET — ${exam.name.toUpperCase()}`);

  doc.setFontSize(10);
  doc.text(`Class: ${exam.className} (${exam.section})`, 14, y + 4);
  doc.text(`Duration: ${exam.startDate} to ${exam.endDate}  |  Timings: ${exam.timings}`, 14, y + 10);

  autoTable(doc, {
    startY: y + 16,
    head: [['#', 'Subject', 'Exam Date', 'Day', 'Start Time', 'End Time', 'Total Marks']],
    body: exam.timetable.map((t, idx) => [
      String(idx + 1),
      t.subject,
      t.examDate,
      getDayName(t.examDate),
      t.startTime,
      t.endTime,
      String(t.totalMarks),
    ]),
    theme: 'grid',
    headStyles: {fillColor: [11, 31, 58], textColor: 255},
  });

  if (exam.notes) {
    const endY = (doc as unknown as {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('Examination Notes & Instructions:', 14, endY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(exam.notes, 14, endY + 5, {maxWidth: 180});
  }

  await exportPdfDocument(doc, `Date_Sheet_${exam.name.replace(/\s+/g, '_')}_${exam.className.replace(/\s+/g, '_')}.pdf`);
}

export async function downloadTimetablePdf(
  className: string,
  section: string,
  slots: TimetableSlot[],
  staffMap: Map<number, StaffMember>,
  settings: SchoolSettings,
) {
  const doc = new jsPDF({orientation: 'landscape', unit: 'mm', format: 'a4'});
  const y = await drawSchoolHeader(doc, settings, `WEEKLY TIMETABLE — ${className} (${section})`);

  autoTable(doc, {
    startY: y + 4,
    head: [['Day', 'Period', 'Timing', 'Subject', 'Teacher', 'Room']],
    body: slots.map((s) => [
      s.dayOfWeek,
      `Period ${s.periodNo}`,
      `${s.startTime} - ${s.endTime}`,
      s.subject,
      s.teacherId ? staffMap.get(s.teacherId)?.name || '-' : '-',
      s.room || '-',
    ]),
    theme: 'grid',
    headStyles: {fillColor: [11, 31, 58], textColor: 255},
  });

  await exportPdfDocument(doc, `Timetable_${className.replace(/\s+/g, '_')}_${section}.pdf`);
}

export async function downloadReportPdf(
  title: string,
  subtitle: string,
  columns: string[],
  rows: Array<Array<string | number>>,
  settings: SchoolSettings,
  summaryLines: string[] = [],
) {
  const doc = new jsPDF({orientation: columns.length > 6 ? 'landscape' : 'portrait', unit: 'mm', format: 'a4'});
  let y = await drawSchoolHeader(doc, settings, title.toUpperCase());

  doc.setFontSize(9.5);
  doc.text(`${subtitle}   |   Generated: ${new Date().toLocaleDateString()}`, 14, y + 4);
  y += 8;

  if (summaryLines.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(summaryLines.join('   |   '), 14, y + 3);
    y += 8;
  }

  autoTable(doc, {
    startY: y,
    head: [columns],
    body: rows.map((r) => r.map((c) => String(c))),
    theme: 'grid',
    headStyles: {fillColor: [11, 31, 58], textColor: 255, fontSize: 8.5},
    styles: {fontSize: 8.2, cellPadding: 2.2},
  });

  await exportPdfDocument(doc, `${title.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function downloadMonthlyAttendanceMatrixPdf(
  className: string,
  monthKey: string,
  daysInMonth: number,
  students: Student[],
  attendance: AttendanceRecord[],
  settings: SchoolSettings,
) {
  const doc = new jsPDF({orientation: 'landscape', unit: 'mm', format: 'a4'});
  const y = await drawSchoolHeader(
    doc,
    settings,
    `MONTHLY ATTENDANCE REGISTER — ${className} (${monthKey})`,
  );

  const dayHeaders = Array.from({length: daysInMonth}, (_, idx) => String(idx + 1));
  const head = [['Roll', 'Student Name', ...dayHeaders, 'P', 'A', 'L', '%']];

  const body = students.map((st) => {
    let pCount = 0;
    let aCount = 0;
    let lCount = 0;
    const cells = dayHeaders.map((dStr) => {
      const dateStr = `${monthKey}-${dStr.padStart(2, '0')}`;
      const rec = attendance.find((a) => a.studentId === st.id && a.date === dateStr);
      if (!rec) return '-';
      if (rec.status === 'Present') {
        pCount += 1;
        return 'P';
      }
      if (rec.status === 'Late') {
        pCount += 1;
        return 'Lt';
      }
      if (rec.status === 'Half Day') {
        pCount += 1;
        return 'H';
      }
      if (rec.status === 'Absent') {
        aCount += 1;
        return 'A';
      }
      if (rec.status === 'Leave') {
        lCount += 1;
        return 'L';
      }
      return '-';
    });
    const marked = pCount + aCount + lCount;
    const pct = marked > 0 ? `${Math.round((pCount / marked) * 100)}%` : '-';
    return [st.rollNumber, st.name, ...cells, String(pCount), String(aCount), String(lCount), pct];
  });

  autoTable(doc, {
    startY: y + 2,
    margin: {left: 8, right: 8},
    head,
    body,
    theme: 'grid',
    headStyles: {fillColor: [11, 31, 58], textColor: 255, fontSize: 6.2, cellPadding: 1},
    styles: {fontSize: 6.2, cellPadding: 1, halign: 'center'},
    columnStyles: {
      1: {halign: 'left', cellWidth: 32},
    },
  });

  await exportPdfDocument(doc, `Attendance_Register_${className.replace(/\s+/g, '_')}_${monthKey}.pdf`);
}

export async function downloadBFormDocument(
  student: Student,
  settings: SchoolSettings,
  explicitMode?: 'download' | 'share',
): Promise<void> {
  const raw = student.bFormDataUrl || '';
  if (!raw) {
    throw new Error('No B-Form document attached for this student.');
  }

  const safeName = `BForm_${student.studentUid}_${student.name.replace(/\s+/g, '_')}.pdf`;

  // If uploaded directly as PDF, trigger Blob download / native share
  if (raw.startsWith('data:application/pdf')) {
    const base64 = raw.split(',')[1] || '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], {type: 'application/pdf'});

    if (explicitMode === 'share' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const file = new File([blob], safeName, {type: 'application/pdf'});
        if (typeof navigator.canShare === 'function' && navigator.canShare({files: [file]})) {
          await navigator.share({files: [file], title: `B-Form - ${student.name}`});
          return;
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
      }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 15000);
    return;
  }

  // Image scan: render onto official A4 school verification sheet
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const y = await drawSchoolHeader(doc, settings, 'CONFIDENTIAL · STUDENT B-FORM RECORD (STAFF ONLY)');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Student: ${student.name} (S/D of ${student.fatherName})`, 12, y + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Student ID: ${student.studentUid}  |  Class: ${student.className} (${student.section})  |  B-Form #: ${student.bFormNumber || 'On Record'}`,
    12,
    y + 10,
  );

  // Fit B-Form image proportionally into A4 body
  const imgDims = await new Promise<{w: number; h: number}>((resolve) => {
    const im = new Image();
    im.onload = () => resolve({w: im.naturalWidth || 1000, h: im.naturalHeight || 750});
    im.onerror = () => resolve({w: 1000, h: 750});
    im.src = raw;
  });

  const maxW = 186;
  const maxH = 210;
  const ratio = Math.min(maxW / Math.max(1, imgDims.w), maxH / Math.max(1, imgDims.h));
  const drawW = imgDims.w * ratio;
  const drawH = imgDims.h * ratio;
  const drawX = (210 - drawW) / 2;
  const drawY = y + 16;

  doc.setDrawColor(203, 213, 225);
  doc.rect(drawX - 1, drawY - 1, drawW + 2, drawH + 2);
  addImageSafe(doc, raw, drawX, drawY, drawW, drawH);

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Confidential school admission document · Stored securely for staff use only · Printed ${new Date().toISOString().slice(0, 10)}`,
    105,
    287,
    {align: 'center'},
  );

  await exportPdfDocument(doc, safeName, explicitMode);
}

