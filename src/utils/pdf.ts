/**
 * توليد التقارير الصحية، العرض الداخلي بملء الشاشة، وتصدير الـ PDF عبر Canvas و jsPDF
 */
import { jsPDF } from 'jspdf';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';
import { Medication, DoseLog, VitalMeasurement } from '../types';

import { calculateAdherence, formatDateYMD } from './storage';

export interface ReportStats {
  periodDays: number;
  totalScheduled: number;
  taken: number;
  skipped: number;
  missed: number;
  adherenceRate: number | null;
  avgSystolic: number | null;
  avgDiastolic: number | null;
  avgSugar: number | null;
  avgPulse: number | null;
}

export function calculateReportStats(
  periodDays: number,
  medications: Medication[],
  doseLogs: Record<string, DoseLog>,
  vitals: VitalMeasurement[]
): ReportStats {
  const now = new Date();
  const startDate = new Date();
  startDate.setDate(now.getDate() - (periodDays - 1));
  const startStr = formatDateYMD(startDate);
  const endStr = formatDateYMD(now);

  const adherence = calculateAdherence(
    { medications, doseLogs },
    startStr,
    endStr,
    now
  );

  // حساب متوسط القياسات في الفترة
  const periodVitals = vitals.filter((v) => {
    const vDate = v.dateTime.split('T')[0];
    return vDate >= startStr && vDate <= endStr;
  });

  const bpReadings = periodVitals.filter((v) => v.type === 'bp' && v.systolic && v.diastolic);
  const avgSystolic = bpReadings.length
    ? Math.round(bpReadings.reduce((acc, curr) => acc + (curr.systolic || 0), 0) / bpReadings.length)
    : null;
  const avgDiastolic = bpReadings.length
    ? Math.round(bpReadings.reduce((acc, curr) => acc + (curr.diastolic || 0), 0) / bpReadings.length)
    : null;

  const sugarReadings = periodVitals.filter((v) => v.type === 'sugar' && v.value);
  const avgSugar = sugarReadings.length
    ? Math.round(sugarReadings.reduce((acc, curr) => acc + (curr.value || 0), 0) / sugarReadings.length)
    : null;

  const pulseReadings = periodVitals.filter((v) => v.type === 'pulse' && v.value);
  const avgPulse = pulseReadings.length
    ? Math.round(pulseReadings.reduce((acc, curr) => acc + (curr.value || 0), 0) / pulseReadings.length)
    : null;

  return {
    periodDays,
    totalScheduled: adherence.due,
    taken: adherence.taken,
    skipped: adherence.skipped,
    missed: adherence.missed,
    adherenceRate: adherence.percent,
    avgSystolic,
    avgDiastolic,
    avgSugar,
    avgPulse,
  };
}

export interface DoseRow {
  date: string;
  time: string;
  med: string;
  dose: string;
  status: 'taken' | 'skipped' | 'snoozed' | 'missed';
}

const STATUS_AR: Record<DoseRow['status'], string> = {
  taken: 'تم أخذها ✔',
  skipped: 'تم تخطيها',
  snoozed: 'مؤجّلة',
  missed: 'فائتة ✖',
};

/** سجل الجرعات التفصيلي للفترة (الأحدث أولاً) */
export function buildDoseRows(
  periodDays: number,
  medications: Medication[],
  doseLogs: Record<string, DoseLog>
): DoseRow[] {
  const now = new Date();
  const rows: DoseRow[] = [];
  const meds = (medications || []).filter((m) => m.active && !m.isExample && !m.id.startsWith('med_sample_'));
  for (let i = 0; i < periodDays; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const dateStr = formatDateYMD(d);
    for (const med of meds) {
      if (!med.days.includes(d.getDay())) continue;
      if (med.startDate && dateStr < med.startDate) continue;
      if (med.endDate && dateStr > med.endDate) continue;
      for (const t of med.times) {
        const [h, m] = t.split(':').map(Number);
        const when = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
        if (when.getTime() > now.getTime()) continue;
        const log = doseLogs[`${med.id}_${dateStr}_${t}`];
        const status: DoseRow['status'] =
          log?.status === 'taken' ? 'taken' : log?.status === 'skipped' ? 'skipped' : log?.status === 'snoozed' ? 'snoozed' : 'missed';
        rows.push({
          date: dateStr,
          time: t,
          med: med.name,
          dose: `${log?.takenDose ?? med.dose} ${med.form}`,
          status,
        });
      }
    }
  }
  rows.sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));
  return rows.slice(0, 400);
}

export function escapeHtml(str: string | undefined | null): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * بناء كود HTML نظيف ومتجاوب لعرض التقرير داخل iframe مع حماية كاملة من XSS
 */
export function generateReportHtml(params: {
  patientName: string;
  stats: ReportStats;
  medications: Medication[];
  vitals: VitalMeasurement[];
  doseRows?: DoseRow[];
}): string {
  const { patientName, stats, medications, vitals } = params;
  const doseRows = params.doseRows || [];
  const doseRowsHtml = doseRows
    .slice(0, 150)
    .map(
      (r) => `<tr style="border-bottom: 1px solid #E2E8F0;"><td style="padding:6px 10px;">${escapeHtml(r.date)}</td><td style="padding:6px 10px;">${escapeHtml(r.time)}</td><td style="padding:6px 10px;font-weight:bold;">${escapeHtml(r.med)}</td><td style="padding:6px 10px;">${escapeHtml(r.dose)}</td><td style="padding:6px 10px;color:${r.status === 'taken' ? '#059669' : r.status === 'missed' ? '#DC2626' : '#D97706'};font-weight:bold;">${escapeHtml(STATUS_AR[r.status])}</td></tr>`
    )
    .join('');
  const todayStr = new Date().toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const safePatientName = escapeHtml(patientName || 'المستخدم');

  const medRows = medications
    .map(
      (m) => `
    <tr style="border-bottom: 1px solid #E2E8F0;">
      <td style="padding: 10px; font-weight: bold; color: #0F172A;">${escapeHtml(m.name)}</td>
      <td style="padding: 10px; color: #475569;">${Number(m.dose)} ${escapeHtml(m.form)}</td>
      <td style="padding: 10px; color: #475569;">${escapeHtml(m.times.join('، '))}</td>
      <td style="padding: 10px; color: #475569;">${escapeHtml(m.foodTiming)}</td>
      <td style="padding: 10px; color: #0F9D8A; font-weight: bold;">${Number(m.stock)} متبقي</td>
    </tr>
  `
    )
    .join('');

  const recentVitals = vitals
    .slice(0, 8)
    .map((v) => {
      const typeLabel =
        v.type === 'bp'
          ? `ضغط دم: ${Number(v.systolic)}/${Number(v.diastolic)} ملم زئبق`
          : v.type === 'sugar'
          ? `سكر: ${Number(v.value)} مجم/دل (${v.sugarContext === 'fasting' ? 'صائم' : 'بعد الأكل'})`
          : v.type === 'pulse'
          ? `نبض: ${Number(v.value)} نبضة/د`
          : `حرارة: ${Number(v.value)}°م`;
      const dateStr = new Date(v.dateTime).toLocaleDateString('ar-EG', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      return `<li style="padding: 6px 0; border-bottom: 1px dashed #E2E8F0; color: #334155;"><strong>${escapeHtml(dateStr)}:</strong> ${escapeHtml(typeLabel)}</li>`;
    })
    .join('');

  return `
<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <style>
    body {
      font-family: 'Cairo', system-ui, -apple-system, sans-serif;
      margin: 0;
      padding: 24px;
      background-color: #FFFFFF;
      color: #0F172A;
      line-height: 1.6;
    }
    .header {
      border-bottom: 2px solid #0F9D8A;
      padding-bottom: 16px;
      margin-bottom: 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .logo {
      font-size: 24px;
      font-weight: 700;
      color: #0F9D8A;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: 12px;
      margin-bottom: 24px;
    }
    .card {
      background: #F8FAF9;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 12px;
      text-align: center;
    }
    .card-val {
      font-size: 22px;
      font-weight: 700;
      color: #0F9D8A;
    }
    .card-lbl {
      font-size: 12px;
      color: #64748B;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 24px;
      font-size: 13px;
    }
    th {
      background-color: #F1F5F9;
      padding: 10px;
      text-align: start;
      color: #475569;
    }
    .disclaimer {
      margin-top: 30px;
      padding: 14px;
      background: #FEF3C7;
      border-radius: 8px;
      font-size: 12px;
      color: #92400E;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="logo">💊 رفيقي | تقرير المتابعة الصحية</div>
      <div style="font-size: 13px; color: #64748B;">المريض: <strong>${safePatientName}</strong> | التاريخ: ${todayStr}</div>
    </div>
    <div style="text-align: end; font-size: 13px; color: #64748B;">
      الفترة: آخر <strong>${stats.periodDays}</strong> يوماً
    </div>
  </div>

  <div class="grid">
    <div class="card">
      <div class="card-val">${stats.adherenceRate !== null ? `${stats.adherenceRate}%` : '<span style="font-size: 13px; color: #94A3B8;">لا توجد بيانات كافية</span>'}</div>
      <div class="card-lbl">نسبة الالتزام</div>
    </div>
    <div class="card">
      <div class="card-val" style="color: #10B981;">${stats.taken}</div>
      <div class="card-lbl">جرعات مأخوذة</div>
    </div>
    <div class="card">
      <div class="card-val" style="color: #EF4444;">${stats.missed}</div>
      <div class="card-lbl">جرعات فائتة</div>
    </div>
    <div class="card">
      <div class="card-val" style="color: #F59E0B;">${stats.skipped}</div>
      <div class="card-lbl">جرعات متخطاة</div>
    </div>
  </div>

  <h3 style="color: #0F172A; border-bottom: 1px solid #CBD5E1; padding-bottom: 6px; font-size: 15px;">📊 متوسط المؤشرات الحيوية</h3>
  <div class="grid">
    <div class="card">
      <div class="card-val">${stats.avgSystolic && stats.avgDiastolic ? `${stats.avgSystolic}/${stats.avgDiastolic}` : '—'}</div>
      <div class="card-lbl">متوسط الضغط (ملم زئبق)</div>
    </div>
    <div class="card">
      <div class="card-val">${stats.avgSugar ? `${stats.avgSugar}` : '—'}</div>
      <div class="card-lbl">متوسط السكر (مجم/دل)</div>
    </div>
    <div class="card">
      <div class="card-val">${stats.avgPulse ? `${stats.avgPulse}` : '—'}</div>
      <div class="card-lbl">متوسط النبض (نبضة/د)</div>
    </div>
  </div>

  <h3 style="color: #0F172A; border-bottom: 1px solid #CBD5E1; padding-bottom: 6px; font-size: 15px;">💊 جدول الأدوية الحالية</h3>
  <table>
    <thead>
      <tr>
        <th>الدواء</th>
        <th>الجرعة</th>
        <th>المواعيد</th>
        <th>التوقيت</th>
        <th>المخزون</th>
      </tr>
    </thead>
    <tbody>
      ${medRows || '<tr><td colspan="5" style="text-align: center; padding: 12px; color: #94A3B8;">لا توجد أدوية مسجلة</td></tr>'}
    </tbody>
  </table>
  ${medications.length > 10 ? '<div style="font-size: 12px; color: #64748B; margin-top: -12px; margin-bottom: 16px;">* تم إدراج جميع الأدوية المسجلة.</div>' : ''}

  <h3 style="color: #0F172A; border-bottom: 1px solid #CBD5E1; padding-bottom: 6px; font-size: 15px;">📋 سجل الجرعات خلال الفترة</h3>
  <table>
    <thead><tr><th>التاريخ</th><th>الوقت</th><th>الدواء</th><th>الجرعة</th><th>الحالة</th></tr></thead>
    <tbody>${doseRowsHtml || '<tr><td colspan="5" style="text-align:center;padding:12px;color:#94A3B8;">لا توجد جرعات مستحقة في هذه الفترة بعد</td></tr>'}</tbody>
  </table>

  ${
    recentVitals
      ? `<h3 style="color: #0F172A; border-bottom: 1px solid #CBD5E1; padding-bottom: 6px; font-size: 15px;">🩺 آخر القياسات المسجلة</h3>
         <ul style="list-style: none; padding: 0; font-size: 13px;">${recentVitals}</ul>`
      : ''
  }

  <div class="disclaimer">
    ⚠️ <strong>تنبيه طبي:</strong> هذا التقرير للإرشاد والمتابعة المنزلية ولا يغني عن مراجعة الطبيب المعالج أو استشارة الصيدلي. لا تقم بتعديل جرعاتك الطبية دون مشورة طبية مباشرة.
  </div>
</body>
</html>
  `;
}

const PAGE_W = 1190;
const PAGE_H = 1684;
const MARGIN = 60;

async function ensureArabicFont() {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.load('400 24px Cairo');
      await document.fonts.load('700 24px Cairo');
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }
}

function newPage(title: string, sub: string): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('فشل إنشاء سياق الرسم للتقرير');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#0F9D8A';
  ctx.fillRect(0, 0, PAGE_W, 130);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 34px Cairo, sans-serif';
  ctx.fillText(title, PAGE_W - MARGIN, 62);
  ctx.font = '20px Cairo, sans-serif';
  ctx.fillText(sub, PAGE_W - MARGIN, 104);
  return { canvas, ctx };
}

function footer(ctx: CanvasRenderingContext2D, pageNo: number, total: number) {
  ctx.fillStyle = '#92400E';
  ctx.font = '16px Cairo, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('⚠️ هذا التقرير للمتابعة المنزلية ولا يغني عن استشارة الطبيب أو الصيدلي.', PAGE_W - MARGIN, PAGE_H - 50);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.fillText(`صفحة ${pageNo} / ${total}`, MARGIN, PAGE_H - 50);
  ctx.textAlign = 'right';
}

type Col = { label: string; x: number }; // x = الحافة اليمنى للعمود

function drawTableHeader(ctx: CanvasRenderingContext2D, y: number, cols: Col[]): number {
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(MARGIN, y, PAGE_W - MARGIN * 2, 46);
  ctx.fillStyle = '#1E293B';
  ctx.font = 'bold 20px Cairo, sans-serif';
  cols.forEach((c) => ctx.fillText(c.label, c.x, y + 31));
  return y + 50;
}

/**
 * تقرير PDF متعدد الصفحات: ملخص الالتزام + المؤشرات + جدول الأدوية كاملاً + سجل الجرعات + القياسات
 */
async function renderReportPages(params: {
  patientName: string;
  stats: ReportStats;
  medications: Medication[];
  vitals: VitalMeasurement[];
  doseRows: DoseRow[];
}): Promise<HTMLCanvasElement[]> {
  await ensureArabicFont();
  const { patientName, stats, medications, vitals, doseRows } = params;
  const realMeds = medications.filter((m) => !m.isExample && !m.id.startsWith('med_sample_'));
  const title = 'رفيقي — تقرير المتابعة الصحية';
  const sub = `المريض: ${patientName || 'المستخدم'}  |  التاريخ: ${formatDateYMD()}  |  الفترة: آخر ${stats.periodDays} يوماً`;

  const pages: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }[] = [];
  let cur = newPage(title, sub);
  pages.push(cur);
  let y = 180;
  const bottom = PAGE_H - 110;

  const ensure = (need: number) => {
    if (y + need > bottom) {
      cur = newPage(title, sub);
      pages.push(cur);
      y = 180;
    }
  };

  // ---- ملخص الالتزام ----
  let ctx = cur.ctx;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 26px Cairo, sans-serif';
  ctx.fillText('ملخص الالتزام بالدواء', PAGE_W - MARGIN, y);
  y += 24;
  ctx.fillStyle = '#F0FDFA';
  ctx.strokeStyle = '#0F9D8A';
  ctx.lineWidth = 2;
  ctx.fillRect(MARGIN, y, PAGE_W - MARGIN * 2, 130);
  ctx.strokeRect(MARGIN, y, PAGE_W - MARGIN * 2, 130);
  ctx.fillStyle = '#0F9D8A';
  ctx.font = 'bold 32px Cairo, sans-serif';
  ctx.fillText(
    stats.adherenceRate !== null ? `نسبة الالتزام: ${stats.adherenceRate}%` : 'نسبة الالتزام: لا توجد بيانات كافية بعد',
    PAGE_W - MARGIN - 30,
    y + 58
  );
  ctx.fillStyle = '#334155';
  ctx.font = '23px Cairo, sans-serif';
  ctx.fillText(
    `المأخوذة: ${stats.taken}   |   المتخطاة: ${stats.skipped}   |   الفائتة: ${stats.missed}   |   إجمالي المستحق: ${stats.totalScheduled}`,
    PAGE_W - MARGIN - 30,
    y + 104
  );
  y += 170;

  // ---- المؤشرات ----
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 26px Cairo, sans-serif';
  ctx.fillText('متوسط المؤشرات الحيوية', PAGE_W - MARGIN, y);
  y += 38;
  ctx.fillStyle = '#334155';
  ctx.font = '22px Cairo, sans-serif';
  ctx.fillText(
    `الضغط: ${stats.avgSystolic && stats.avgDiastolic ? `${stats.avgSystolic}/${stats.avgDiastolic}` : '—'}    |    السكر: ${
      stats.avgSugar ?? '—'
    }    |    النبض: ${stats.avgPulse ?? '—'}`,
    PAGE_W - MARGIN,
    y
  );
  y += 56;

  // ---- جدول الأدوية (كل الأدوية) ----
  const medCols: Col[] = [
    { label: 'اسم الدواء', x: PAGE_W - MARGIN - 20 },
    { label: 'الجرعة', x: PAGE_W - MARGIN - 380 },
    { label: 'المواعيد', x: PAGE_W - MARGIN - 600 },
    { label: 'توقيت الأكل', x: PAGE_W - MARGIN - 850 },
    { label: 'المخزون', x: PAGE_W - MARGIN - 1010 },
  ];
  ensure(150);
  ctx = cur.ctx;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 26px Cairo, sans-serif';
  ctx.fillText('الأدوية الحالية', PAGE_W - MARGIN, y);
  y += 18;
  y = drawTableHeader(ctx, y, medCols);
  if (realMeds.length === 0) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '20px Cairo, sans-serif';
    ctx.fillText('لا توجد أدوية مسجلة', PAGE_W - MARGIN - 20, y + 30);
    y += 50;
  }
  realMeds.forEach((m, idx) => {
    ensure(52);
    ctx = cur.ctx;
    ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    ctx.fillRect(MARGIN, y, PAGE_W - MARGIN * 2, 46);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 19px Cairo, sans-serif';
    ctx.fillText(m.name, medCols[0].x, y + 31);
    ctx.font = '19px Cairo, sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText(`${m.dose} ${m.form}`, medCols[1].x, y + 31);
    ctx.fillText(m.times.join('، '), medCols[2].x, y + 31);
    ctx.fillText(m.foodTiming, medCols[3].x, y + 31);
    ctx.fillText(`${m.stock}`, medCols[4].x, y + 31);
    y += 48;
  });
  y += 30;

  // ---- سجل الجرعات ----
  const doseCols: Col[] = [
    { label: 'التاريخ', x: PAGE_W - MARGIN - 20 },
    { label: 'الوقت', x: PAGE_W - MARGIN - 230 },
    { label: 'الدواء', x: PAGE_W - MARGIN - 380 },
    { label: 'الجرعة', x: PAGE_W - MARGIN - 740 },
    { label: 'الحالة', x: PAGE_W - MARGIN - 930 },
  ];
  ensure(160);
  ctx = cur.ctx;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 26px Cairo, sans-serif';
  ctx.fillText(`سجل الجرعات (${doseRows.length})`, PAGE_W - MARGIN, y);
  y += 18;
  y = drawTableHeader(ctx, y, doseCols);
  if (doseRows.length === 0) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '20px Cairo, sans-serif';
    ctx.fillText('لا توجد جرعات مستحقة في هذه الفترة بعد', PAGE_W - MARGIN - 20, y + 30);
    y += 50;
  }
  doseRows.forEach((r, idx) => {
    if (y + 46 > bottom) {
      cur = newPage(title, sub);
      pages.push(cur);
      y = 180;
      y = drawTableHeader(cur.ctx, y, doseCols);
    }
    ctx = cur.ctx;
    ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    ctx.fillRect(MARGIN, y, PAGE_W - MARGIN * 2, 42);
    ctx.font = '18px Cairo, sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText(r.date, doseCols[0].x, y + 28);
    ctx.fillText(r.time, doseCols[1].x, y + 28);
    ctx.fillStyle = '#0F172A';
    ctx.fillText(r.med, doseCols[2].x, y + 28);
    ctx.fillStyle = '#475569';
    ctx.fillText(r.dose, doseCols[3].x, y + 28);
    ctx.fillStyle = r.status === 'taken' ? '#059669' : r.status === 'missed' ? '#DC2626' : '#D97706';
    ctx.font = 'bold 18px Cairo, sans-serif';
    ctx.fillText(STATUS_AR[r.status], doseCols[4].x, y + 28);
    y += 44;
  });
  y += 30;

  // ---- آخر القياسات ----
  const recent = (vitals || []).filter((v) => !v.id.startsWith('vit_sample_')).slice(0, 25);
  if (recent.length) {
    ensure(120);
    ctx = cur.ctx;
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 26px Cairo, sans-serif';
    ctx.fillText('آخر القياسات المسجلة', PAGE_W - MARGIN, y);
    y += 40;
    recent.forEach((v) => {
      ensure(40);
      ctx = cur.ctx;
      const label =
        v.type === 'bp'
          ? `ضغط الدم: ${v.systolic}/${v.diastolic} ملم زئبق`
          : v.type === 'sugar'
          ? `السكر: ${v.value} مجم/دل (${v.sugarContext === 'fasting' ? 'صائم' : v.sugarContext === 'post_prandial' ? 'بعد الأكل' : 'عشوائي'})`
          : v.type === 'pulse'
          ? `النبض: ${v.value} نبضة/د`
          : `الحرارة: ${v.value}°م`;
      const dt = new Date(v.dateTime).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
      ctx.fillStyle = '#334155';
      ctx.font = '19px Cairo, sans-serif';
      ctx.fillText(`${dt}  —  ${label}`, PAGE_W - MARGIN - 10, y);
      y += 36;
    });
  }

  pages.forEach((p, i) => footer(p.ctx, i + 1, pages.length));
  return pages.map((p) => p.canvas);
}

/**
 * تصدير التقرير ومشاركته:
 * على أندرويد: حفظ الملف وفتح قائمة المشاركة/الحفظ — وعلى المتصفح: تنزيل مباشر
 */
export async function exportReportPdf(params: {
  patientName: string;
  stats: ReportStats;
  medications: Medication[];
  vitals?: VitalMeasurement[];
  doseLogs?: Record<string, DoseLog>;
}): Promise<{ success: boolean; message: string }> {
  try {
    const doseRows = buildDoseRows(params.stats.periodDays, params.medications, params.doseLogs || {});
    const canvases = await renderReportPages({
      patientName: params.patientName,
      stats: params.stats,
      medications: params.medications,
      vitals: params.vitals || [],
      doseRows,
    });

    const pdf = new jsPDF('p', 'mm', 'a4');
    const w = pdf.internal.pageSize.getWidth();
    const h = pdf.internal.pageSize.getHeight();
    canvases.forEach((c, i) => {
      if (i > 0) pdf.addPage();
      pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, w, h);
    });

    const fileName = `Rafeeqi_Report_${formatDateYMD()}.pdf`;

    if (Capacitor.isNativePlatform()) {
      const pdfBase64 = pdf.output('datauristring').split(',')[1];
      // 1) نسخة في الكاش للمشاركة (الطريقة المضمونة مع قائمة المشاركة)
      const cached = await Filesystem.writeFile({
        path: fileName,
        data: pdfBase64,
        directory: Directory.Cache,
      });
      // 2) نسخة دائمة في مجلد المستندات (إن سمح النظام)
      let savedInDocs = false;
      try {
        await Filesystem.writeFile({ path: `Rafeeqi/${fileName}`, data: pdfBase64, directory: Directory.Documents, recursive: true });
        savedInDocs = true;
      } catch {
        // ignore
      }
      try {
        await Share.share({
          title: 'تقرير رفيقي الصحي',
          text: `تقرير المتابعة الصحية للمريض ${params.patientName || ''}`,
          url: cached.uri,
          dialogTitle: 'مشاركة أو حفظ التقرير الصحي',
        });
      } catch {
        // المستخدم أغلق قائمة المشاركة
      }
      return {
        success: true,
        message: savedInDocs
          ? `تم إنشاء التقرير (${canvases.length} صفحة) وحفظه في المستندات/Rafeeqi.`
          : `تم إنشاء التقرير (${canvases.length} صفحة). اختر حفظ أو إرسال من القائمة.`,
      };
    }
    pdf.save(fileName);
    return { success: true, message: `تم تنزيل التقرير (${canvases.length} صفحة).` };
  } catch (err) {
    console.error('PDF generation or sharing failed:', err);
    return { success: false, message: (err as Error)?.message || 'فشل توليد التقرير أو مشاركته.' };
  }
}
