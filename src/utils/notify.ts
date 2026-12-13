/**
 * رسائل المتابعة التلقائية للمرافق عبر واتساب (خدمة مدفوعة باشتراك شهري).
 * الـ Worker يتحقق من اشتراك المرافق قبل الإرسال؛ بدون اشتراك لا تُرسل أي رسالة.
 */
import { auth } from '../lib/firebase';
import { OTP_BASE } from './otp';

export async function notifyCaregivers(caregiverUids: string[], text: string, patientCode?: string): Promise<void> {
  if (!caregiverUids.length || !auth.currentUser) return;
  try {
    const idToken = await auth.currentUser.getIdToken();
    if (patientCode) {
      // Push مجاني لكل المرافقين (بدون اشتراك)
      fetch(`${OTP_BASE}/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ patientCode, title: 'رفيقي', body: text }),
      }).catch(() => null);
    }
    await Promise.all(
      caregiverUids.map((uid) =>
        fetch(`${OTP_BASE}/notify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({ caregiverUid: uid, text }),
        }).catch(() => null)
      )
    );
  } catch {
    // الرسائل اختيارية ولا تعطّل التطبيق
  }
}
