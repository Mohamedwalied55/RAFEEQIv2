/**
 * استعادة كلمة السر بكود يصل على واتساب أو SMS.
 * التنفيذ الفعلي على الـ Worker (worker/rafeeqi-otp.js) لأن إرسال الرسائل وتغيير كلمة السر يحتاجان سراً على السيرفر.
 */
export const OTP_BASE = ((import.meta.env.VITE_OTP_BASE_URL as string) || (import.meta.env.VITE_API_BASE_URL as string) || '').replace(/\/$/, '');

export type OtpChannel = 'whatsapp' | 'sms';

async function post<T>(path: string, body: unknown): Promise<T & { ok: boolean; message?: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(`${OTP_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, message: data?.message || `خطأ ${res.status}`, ...data };
    return { ok: true, ...data };
  } catch (e) {
    return { ok: false, message: 'تعذر الاتصال بالخادم. تأكد من الإنترنت.' } as never;
  } finally {
    clearTimeout(timer);
  }
}

export const requestResetCode = (phone: string, channel: OtpChannel) =>
  post<{ retryAfter?: number }>('/otp/request', { phone, channel });

export const confirmReset = (phone: string, code: string, newPassword: string) =>
  post<object>('/otp/reset', { phone, code, newPassword });

export const requestRegisterCode = (phone: string, channel: OtpChannel) =>
  post<object>('/register/request', { phone, channel });

export const confirmRegister = (phone: string, code: string, password: string) =>
  post<object>('/register/confirm', { phone, code, password });
