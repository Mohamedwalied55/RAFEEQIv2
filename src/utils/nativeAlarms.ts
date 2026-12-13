/**
 * إدارة منبّه الأدوية على أندرويد عبر كود أصلي (Native) خاص برفيقي:
 *  - AlarmManager.setAlarmClock  ← منبّه حقيقي يعمل مع قفل الشاشة وإغلاق التطبيق
 *  - شاشة منبثقة بملء الشاشة (صورة الدواء + اسمه + تفاصيله + أزرار) فوق شاشة القفل
 * وعلى المتصفح يبقى إشعار Web عادي كبديل للتجربة فقط.
 */
import { registerPlugin, Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Medication, DoseLog, AppSettings } from '../types';
import { formatDateYMD } from './storage';

export const TEST_ALARM_ID = 999999;
const MAX_ALARMS = 300;
const DAYS_AHEAD = 14;

export interface NativeAlarm {
  id: number;
  at: number; // ms
  kind: 'primary' | 'repeat' | 'snooze' | 'test';
  title: string;
  body: string;
  doseKey: string;
  medId: string;
  medName: string;
  strength?: string;
  ingredient?: string;
  form: string;
  dose: number;
  food: string;
  notes?: string;
  timeStr: string;
  dateStr: string;
  snoozeMinutes: number;
}

export interface NativeAlarmAction {
  doseKey: string;
  medId: string;
  status: 'taken' | 'snoozed' | 'skipped';
  ts: number;
  dose?: number;
  minutes?: number;
  until?: number;
}

export interface NativeStatus {
  fullScreen: boolean;
  overlay: boolean;
  batteryUnrestricted: boolean;
  exact: boolean;
  scheduled: number;
}

interface RafeeqiAlarmPlugin {
  schedule(o: { alarms: NativeAlarm[]; photos: Record<string, string> }): Promise<{ count: number }>;
  addOne(o: { alarm: NativeAlarm }): Promise<void>;
  cancelAll(): Promise<void>;
  consumeActions(): Promise<{ actions: NativeAlarmAction[] }>;
  status(): Promise<NativeStatus>;
  openFullScreenSettings(): Promise<void>;
  openOverlaySettings(): Promise<void>;
  openBatterySettings(): Promise<void>;
  openExactAlarmSettings(): Promise<void>;
  addListener(event: 'alarmAction', cb: () => void): Promise<PluginListenerHandle>;
}

export const RafeeqiAlarm = registerPlugin<RafeeqiAlarmPlugin>('RafeeqiAlarm');

const isNative = () => Capacitor.isNativePlatform();

// تحويل نص المفتاح إلى رقم معرّف ثابت (32-bit موجب)
export function hashStringToNotificationId(str: string, offset = 0): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return ((Math.abs(hash) + offset) % 2147483000) + 1;
}

// ===================== الأذونات والحالة =====================
export async function getNativeStatus(): Promise<NativeStatus | null> {
  if (!isNative()) return null;
  try {
    return await RafeeqiAlarm.status();
  } catch (e) {
    console.warn('Native status unavailable:', e);
    return null;
  }
}

export async function checkAlarmPermissions(): Promise<{
  display: boolean;
  exact: boolean;
  fullScreen: boolean;
  overlay: boolean;
  battery: boolean;
}> {
  if (!isNative()) {
    const hasWebPerm = typeof Notification !== 'undefined' && Notification.permission === 'granted';
    return { display: hasWebPerm, exact: true, fullScreen: true, overlay: true, battery: true };
  }
  let display = false;
  try {
    const perm = await LocalNotifications.checkPermissions();
    display = perm.display === 'granted';
  } catch (e) {
    console.warn('Error checking permissions:', e);
  }
  const st = await getNativeStatus();
  return {
    display,
    exact: st ? st.exact : true,
    fullScreen: st ? st.fullScreen : true,
    overlay: st ? st.overlay : true,
    battery: st ? st.batteryUnrestricted : true,
  };
}

export async function requestDisplayPermission(): Promise<boolean> {
  if (!isNative()) {
    if (typeof Notification !== 'undefined') {
      const res = await Notification.requestPermission();
      return res === 'granted';
    }
    return false;
  }
  try {
    const req = await LocalNotifications.requestPermissions();
    return req.display === 'granted';
  } catch (e) {
    console.warn('Error requesting permissions:', e);
    return false;
  }
}

export const openExactAlarmSettings = async () => isNative() && RafeeqiAlarm.openExactAlarmSettings().catch(() => {});
export const openFullScreenSettings = async () => isNative() && RafeeqiAlarm.openFullScreenSettings().catch(() => {});
export const openOverlaySettings = async () => isNative() && RafeeqiAlarm.openOverlaySettings().catch(() => {});
export const openBatterySettings = async () => isNative() && RafeeqiAlarm.openBatterySettings().catch(() => {});

// ===================== إلغاء =====================
export async function cancelAllNativeAlarms(_keepTestAlarm = true): Promise<void> {
  if (!isNative()) return;
  try {
    await RafeeqiAlarm.cancelAll();
  } catch (err) {
    console.warn('Error cancelling native alarms:', err);
  }
  // تنظيف أي إشعارات قديمة من الإصدارات السابقة
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) await LocalNotifications.cancel({ notifications: pending.notifications });
  } catch {
    // ignore
  }
}

// ===================== بناء المنبّه =====================
function buildAlarm(
  med: Medication,
  doseKey: string,
  timeStr: string,
  dateStr: string,
  at: Date,
  kind: NativeAlarm['kind'],
  snoozeMinutes: number,
  idOffset: number,
  repeatInfo?: { r: number; total: number }
): NativeAlarm {
  const title =
    kind === 'repeat'
      ? `⏰ تذكير متكرر (${repeatInfo?.r}/${repeatInfo?.total}): ${med.name}`
      : kind === 'snooze'
      ? `⏰ تذكير مؤجّل: ${med.name}`
      : `💊 حان موعد دواء ${med.name}`;
  return {
    id: hashStringToNotificationId(doseKey, idOffset),
    at: at.getTime(),
    kind,
    title,
    body: `الجرعة: ${med.dose} ${med.form} | ${med.foodTiming} (الموعد: ${timeStr})`,
    doseKey,
    medId: med.id,
    medName: med.name,
    strength: med.strength,
    ingredient: med.activeIngredient,
    form: med.form,
    dose: med.dose,
    food: med.foodTiming,
    notes: med.notes,
    timeStr,
    dateStr,
    snoozeMinutes,
  };
}

// صور الأدوية: نرسل كل صورة مرة واحدة فقط (تُحفظ كملف على الجهاز)
const sentPhotos = new Map<string, string>();
function collectPhotos(meds: Medication[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of meds) {
    if (!m.photoUrl || !m.photoUrl.startsWith('data:')) continue;
    const sig = `${m.photoUrl.length}:${m.photoUrl.slice(-40)}`;
    if (sentPhotos.get(m.id) === sig) continue;
    out[m.id] = m.photoUrl;
    sentPhotos.set(m.id, sig);
  }
  return out;
}

export async function scheduleSnoozeAlarm(med: Medication, doseKey: string, untilDate: Date): Promise<void> {
  if (!isNative()) return;
  try {
    const parsed = doseKey.match(/_(\d{4}-\d{2}-\d{2})_(\d{2}:\d{2})$/);
    const alarm = buildAlarm(med, doseKey, parsed?.[2] || '', parsed?.[1] || '', untilDate, 'snooze', 10, 77);
    await RafeeqiAlarm.addOne({ alarm });
  } catch (err) {
    console.warn('Failed to schedule snooze alarm:', err);
  }
}

// سلسلة Promise لمنع تداخل عمليات الجدولة
let schedulingChain: Promise<{ count: number }> = Promise.resolve({ count: 0 });

export function rescheduleNativeAlarms(
  medications: Medication[],
  doseLogs: Record<string, DoseLog>,
  settings: AppSettings
): Promise<{ count: number }> {
  schedulingChain = schedulingChain
    .then(() => executeReschedule(medications, doseLogs, settings))
    .catch((err) => {
      console.error('Error in rescheduleNativeAlarms queue:', err);
      return { count: 0 };
    });
  return schedulingChain;
}

async function executeReschedule(
  medications: Medication[],
  doseLogs: Record<string, DoseLog>,
  settings: AppSettings
): Promise<{ count: number }> {
  if (!isNative()) return { count: 0 };

  const alarms: NativeAlarm[] = [];
  const usedIds = new Set<number>();
  const now = new Date();
  const repeatMinutes = Math.max(1, settings.repeatAlarmMinutes || 5);
  const repeatCount = Math.min(5, Math.max(0, settings.repeatAlarmCount ?? 3));
  const snoozeMinutes = Math.max(1, settings.snoozeMinutes || 10);

  const push = (a: NativeAlarm) => {
    while (usedIds.has(a.id) || a.id === TEST_ALARM_ID) a.id = (a.id % 2147483000) + 1;
    usedIds.add(a.id);
    alarms.push(a);
  };

  const realMeds = medications.filter((m) => m.active && !m.isExample && !m.id.startsWith('med_sample_'));

  for (let dayOffset = 0; dayOffset < DAYS_AHEAD; dayOffset++) {
    if (alarms.length >= MAX_ALARMS) break;
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
    const dow = target.getDay();
    const dateStr = formatDateYMD(target);

    for (const med of realMeds) {
      if (!med.days.includes(dow)) continue;
      if (med.startDate && dateStr < med.startDate) continue;
      if (med.endDate && dateStr > med.endDate) continue;

      for (const timeStr of med.times) {
        if (alarms.length >= MAX_ALARMS) break;
        const doseKey = `${med.id}_${dateStr}_${timeStr}`;
        const log = doseLogs[doseKey];
        if (log && (log.status === 'taken' || log.status === 'skipped')) continue;

        const [hh, mm] = timeStr.split(':').map((v) => parseInt(v, 10));
        const when = new Date(target.getFullYear(), target.getMonth(), target.getDate(), hh, mm, 0, 0);

        if (log?.status === 'snoozed') {
          if (log.until) {
            const until = new Date(log.until);
            if (until.getTime() > now.getTime()) {
              push(buildAlarm(med, doseKey, timeStr, dateStr, until, 'snooze', snoozeMinutes, 500));
            }
          }
          continue;
        }

        if (when.getTime() <= now.getTime() - 30 * 60 * 1000) continue;

        const isFuture = when.getTime() > now.getTime();
        const baseAt = isFuture ? when : new Date(now.getTime() + 5000);
        push(buildAlarm(med, doseKey, timeStr, dateStr, baseAt, 'primary', snoozeMinutes, 0));

        if (dayOffset <= 1 && repeatCount > 0) {
          for (let r = 1; r <= repeatCount; r++) {
            if (alarms.length >= MAX_ALARMS) break;
            const repeatAt = new Date(baseAt.getTime() + r * repeatMinutes * 60 * 1000);
            push(buildAlarm(med, doseKey, timeStr, dateStr, repeatAt, 'repeat', snoozeMinutes, r, { r, total: repeatCount }));
          }
        }
      }
    }
  }

  try {
    const res = await RafeeqiAlarm.schedule({ alarms, photos: collectPhotos(realMeds) });
    return { count: res.count };
  } catch (err) {
    console.error('Failed to schedule native alarms:', err);
    return { count: 0 };
  }
}

// ===================== اختبار المنبّه =====================
export async function scheduleTestAlarm(): Promise<{ success: boolean; message: string }> {
  if (!isNative()) {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      setTimeout(() => {
        new Notification('🔔 اختبار منبّه رفيقي', { body: 'هذا إشعار تجريبي للمنبّه.', icon: '/favicon.ico' });
      }, 10000);
      return { success: true, message: 'تم جدولة الإشعار التجريبي بعد 10 ثوانٍ في المتصفح.' };
    }
    return { success: true, message: 'المنبّه الحقيقي يعمل على أندرويد عبر تطبيق APK.' };
  }
  try {
    const test: NativeAlarm = {
      id: TEST_ALARM_ID,
      at: Date.now() + 10000,
      kind: 'test',
      title: '🔔 اختبار منبّه رفيقي',
      body: 'هذا منبّه تجريبي',
      doseKey: 'test_0000-00-00_00:00',
      medId: 'test',
      medName: 'دواء تجريبي',
      form: 'قرص',
      dose: 1,
      food: 'بعد الأكل',
      notes: 'لو شفت الشاشة دي وسمعت الرنين يبقى المنبّه شغال تمام ✅',
      timeStr: 'الآن',
      dateStr: '',
      snoozeMinutes: 1,
    };
    await RafeeqiAlarm.addOne({ alarm: test });
    return { success: true, message: 'تمت الجدولة بعد 10 ثوانٍ. اقفل الشاشة (قفل الهاتف) وانتظر المنبّه!' };
  } catch (err) {
    return { success: false, message: (err as Error)?.message || 'فشل جدولة منبّه الاختبار' };
  }
}

// ===================== استلام ما فعله المستخدم على شاشة المنبّه =====================
export async function consumeNativeActions(): Promise<NativeAlarmAction[]> {
  if (!isNative()) return [];
  try {
    const res = await RafeeqiAlarm.consumeActions();
    return (res.actions || []).filter((a) => a.doseKey && !a.doseKey.startsWith('test_'));
  } catch {
    return [];
  }
}

export function listenForNativeActions(cb: () => void): () => void {
  if (!isNative()) return () => {};
  let handle: PluginListenerHandle | null = null;
  let disposed = false;
  RafeeqiAlarm.addListener('alarmAction', cb)
    .then((h) => {
      if (disposed) h.remove();
      else handle = h;
    })
    .catch(() => {});
  return () => {
    disposed = true;
    handle?.remove();
  };
}
