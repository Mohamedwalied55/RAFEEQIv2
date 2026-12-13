/**
 * Cloudflare Worker: رفيقي — الاستعادة بالكود (واتساب/SMS) + رسائل متابعة المرافق المدفوعة
 *
 * المسارات:
 *   POST /otp/request   { phone: "+2010...", channel: "whatsapp"|"sms" }
 *   POST /otp/reset     { phone, code, newPassword }
 *   POST /notify        (يتطلب Firebase ID token للمريض) يرسل رسالة واتساب للمرافق لو الاشتراك فعّال
 *   POST /admin/subscription  (سر الإدارة) تفعيل/إلغاء اشتراك مرافق يدوياً بعد الدفع
 *
 * المتغيرات (Settings → Variables and Secrets):
 *   FIREBASE_PROJECT_ID          = rafeeqi-c8c57
 *   FIREBASE_WEB_API_KEY         = (نفس VITE_FIREBASE_API_KEY)
 *   GOOGLE_SERVICE_ACCOUNT_JSON  = (Secret) محتوى ملف service account كاملاً
 *   WHATSAPP_TOKEN               = (Secret) Meta WhatsApp Cloud API permanent token
 *   WHATSAPP_PHONE_ID            = معرّف رقم واتساب Business
 *   WHATSAPP_OTP_TEMPLATE        = اسم قالب Authentication المعتمد (مثال: rafeeqi_otp)
 *   WHATSAPP_ALERT_TEMPLATE      = اسم قالب رسائل المتابعة المعتمد (مثال: rafeeqi_dose_alert)
 *   SMS_PROVIDER_URL / SMS_API_KEY / SMS_SENDER = مزوّد SMS (اختياري)
 *   ADMIN_SECRET                 = (Secret) كلمة سر لتفعيل الاشتراكات
 *   OTP_KV                       = KV Namespace binding (لحفظ الأكواد 10 دقائق)
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

const phoneToEmail = (phone) => `${String(phone).replace(/\D/g, '')}@phone.rafeeqi.app`;

// ---------- Google OAuth (service account) ----------
function b64url(buf) {
  const s = typeof buf === 'string' ? btoa(buf) : btoa(String.fromCharCode(...new Uint8Array(buf)));
  return s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function googleAccessToken(env, scope) {
  const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claim}`));
  const jwt = `${header}.${claim}.${b64url(sig)}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });
  const data = await res.json();
  if (!data.access_token) throw new Error('google token failed');
  return data.access_token;
}

// ---------- Firebase Auth (Admin عبر REST) ----------
async function findUidByEmail(env, email) {
  const token = await googleAccessToken(env, 'https://www.googleapis.com/auth/identitytoolkit');
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:lookup`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: [email] }),
  });
  const data = await res.json();
  return { uid: data?.users?.[0]?.localId || null, token };
}
async function setPassword(env, uid, token, newPassword) {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:update`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: uid, password: newPassword }),
  });
  return res.ok;
}
async function verifyIdToken(env, idToken) {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${env.FIREBASE_WEB_API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  const data = await res.json();
  return data?.users?.[0]?.localId || null;
}

// ---------- Firestore REST ----------
async function fsGet(env, token, path) {
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return res.json();
}
async function fsPatch(env, token, path, fields) {
  const mask = Object.keys(fields).map((k) => `updateMask.fieldPaths=${k}`).join('&');
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}?${mask}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  return res.ok;
}

// ---------- إرسال الرسائل ----------
async function sendWhatsAppTemplate(env, toPhone, template, params) {
  const res = await fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: String(toPhone).replace(/\D/g, ''),
      type: 'template',
      template: {
        name: template,
        language: { code: 'ar' },
        components: [
          { type: 'body', parameters: params.map((t) => ({ type: 'text', text: String(t) })) },
          // قالب Authentication يحتاج زر نسخ الكود بنفس القيمة
          ...(template === env.WHATSAPP_OTP_TEMPLATE
            ? [{ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(params[0]) }] }]
            : []),
        ],
      },
    }),
  });
  return res.ok;
}
async function sendSms(env, toPhone, text) {
  if (!env.SMS_PROVIDER_URL) return false;
  const res = await fetch(env.SMS_PROVIDER_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.SMS_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: toPhone, from: env.SMS_SENDER || 'Rafeeqi', message: text }),
  });
  return res.ok;
}

// ---------- المعالجات ----------
async function handleOtpRequest(req, env) {
  const { phone, channel } = await req.json();
  if (!phone || !/^\+\d{9,15}$/.test(phone)) return json({ message: 'رقم الهاتف غير صحيح.' }, 400);

  const rlKey = `rl:${phone}`;
  if (await env.OTP_KV.get(rlKey)) return json({ message: 'انتظر دقيقة قبل طلب كود جديد.' }, 429);

  const { uid } = await findUidByEmail(env, phoneToEmail(phone));
  // نفس الرد سواء الرقم مسجل أو لا (حماية الخصوصية) لكن لا نرسل إلا للمسجّل
  if (uid) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    await env.OTP_KV.put(`otp:${phone}`, JSON.stringify({ code, tries: 0 }), { expirationTtl: 600 });
    const ok =
      channel === 'sms'
        ? await sendSms(env, phone, `كود رفيقي: ${code} (صالح 10 دقائق). لا تشاركه مع أحد.`)
        : await sendWhatsAppTemplate(env, phone, env.WHATSAPP_OTP_TEMPLATE, [code]);
    if (!ok) return json({ message: 'تعذر إرسال الرسالة الآن. جرّب القناة الأخرى.' }, 502);
  }
  await env.OTP_KV.put(rlKey, '1', { expirationTtl: 60 });
  return json({ ok: true });
}

async function handleOtpReset(req, env) {
  const { phone, code, newPassword } = await req.json();
  if (!phone || !code || !newPassword || newPassword.length < 6) return json({ message: 'بيانات ناقصة.' }, 400);
  const raw = await env.OTP_KV.get(`otp:${phone}`);
  if (!raw) return json({ message: 'الكود غير صحيح أو انتهت صلاحيته.' }, 400);
  const rec = JSON.parse(raw);
  if (rec.tries >= 5) {
    await env.OTP_KV.delete(`otp:${phone}`);
    return json({ message: 'محاولات كثيرة. اطلب كوداً جديداً.' }, 429);
  }
  if (rec.code !== String(code)) {
    rec.tries += 1;
    await env.OTP_KV.put(`otp:${phone}`, JSON.stringify(rec), { expirationTtl: 600 });
    return json({ message: 'الكود غير صحيح.' }, 400);
  }
  const { uid, token } = await findUidByEmail(env, phoneToEmail(phone));
  if (!uid || !(await setPassword(env, uid, token, newPassword))) return json({ message: 'تعذر تغيير كلمة السر.' }, 500);
  await env.OTP_KV.delete(`otp:${phone}`);
  return json({ ok: true });
}

/** المريض يطلب إرسال تنبيه للمرافق: يتحقق من الاشتراك الفعّال للمرافق قبل الإرسال */
async function handleNotify(req, env) {
  const idToken = (req.headers.get('Authorization') || '').replace('Bearer ', '');
  const patientUid = await verifyIdToken(env, idToken);
  if (!patientUid) return json({ message: 'غير مصرّح.' }, 401);

  const { caregiverUid, text } = await req.json();
  if (!caregiverUid || !text) return json({ message: 'بيانات ناقصة.' }, 400);

  const token = await googleAccessToken(env, 'https://www.googleapis.com/auth/datastore');
  const sub = await fsGet(env, token, `subscriptions/${caregiverUid}`);
  const until = sub?.fields?.activeUntil?.timestampValue;
  if (!until || new Date(until).getTime() < Date.now()) {
    return json({ message: 'اشتراك رسائل المتابعة غير مفعّل لدى المرافق.', code: 'no-subscription' }, 402);
  }
  const user = await fsGet(env, token, `users/${caregiverUid}`);
  const cc = user?.fields?.countryCode?.stringValue || '';
  const ph = user?.fields?.phone?.stringValue || '';
  if (!ph) return json({ message: 'رقم المرافق غير مسجّل.' }, 404);
  const to = (cc + ph.replace(/^0/, '')).replace(/\D/g, '');
  const ok = await sendWhatsAppTemplate(env, to, env.WHATSAPP_ALERT_TEMPLATE, [text]);
  return ok ? json({ ok: true }) : json({ message: 'تعذر إرسال واتساب.' }, 502);
}

/** تفعيل اشتراك مرافق لمدة N يوم (بعد استلام الدفع) */
async function handleAdminSubscription(req, env) {
  const { secret, caregiverUid, days } = await req.json();
  if (!env.ADMIN_SECRET || secret !== env.ADMIN_SECRET) return json({ message: 'غير مصرّح.' }, 401);
  const token = await googleAccessToken(env, 'https://www.googleapis.com/auth/datastore');
  const cur = await fsGet(env, token, `subscriptions/${caregiverUid}`);
  const curUntil = cur?.fields?.activeUntil?.timestampValue ? new Date(cur.fields.activeUntil.timestampValue).getTime() : 0;
  const base = Math.max(Date.now(), curUntil);
  const next = new Date(base + Number(days || 30) * 86400000).toISOString();
  const ok = await fsPatch(env, token, `subscriptions/${caregiverUid}`, { activeUntil: { timestampValue: next } });
  return ok ? json({ ok: true, activeUntil: next }) : json({ message: 'فشل الحفظ.' }, 500);
}

// ---------- تسجيل حساب جديد بعد التحقق من الرقم ----------
async function handleRegisterRequest(req, env) {
  const { phone, channel } = await req.json();
  if (!phone || !/^\+\d{9,15}$/.test(phone)) return json({ message: 'رقم الهاتف غير صحيح.' }, 400);
  if (await env.OTP_KV.get(`rl:${phone}`)) return json({ message: 'انتظر دقيقة قبل طلب كود جديد.' }, 429);
  const { uid } = await findUidByEmail(env, phoneToEmail(phone));
  if (uid) return json({ message: 'هذا الرقم مسجل بالفعل. سجّل الدخول أو استعد كلمة السر.' }, 409);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
  await env.OTP_KV.put(`reg:${phone}`, JSON.stringify({ code, tries: 0 }), { expirationTtl: 600 });
  const ok =
    channel === 'sms'
      ? await sendSms(env, phone, `كود تفعيل رفيقي: ${code} (صالح 10 دقائق).`)
      : await sendWhatsAppTemplate(env, phone, env.WHATSAPP_OTP_TEMPLATE, [code]);
  if (!ok) return json({ message: 'تعذر إرسال الكود. جرّب القناة الأخرى.' }, 502);
  await env.OTP_KV.put(`rl:${phone}`, '1', { expirationTtl: 60 });
  return json({ ok: true });
}

async function handleRegisterConfirm(req, env) {
  const { phone, code, password } = await req.json();
  if (!phone || !code || !password || password.length < 6) return json({ message: 'بيانات ناقصة.' }, 400);
  const raw = await env.OTP_KV.get(`reg:${phone}`);
  if (!raw) return json({ message: 'الكود غير صحيح أو انتهت صلاحيته.' }, 400);
  const rec = JSON.parse(raw);
  if (rec.tries >= 5) {
    await env.OTP_KV.delete(`reg:${phone}`);
    return json({ message: 'محاولات كثيرة. اطلب كوداً جديداً.' }, 429);
  }
  if (rec.code !== String(code)) {
    rec.tries += 1;
    await env.OTP_KV.put(`reg:${phone}`, JSON.stringify(rec), { expirationTtl: 600 });
    return json({ message: 'الكود غير صحيح.' }, 400);
  }
  const token = await googleAccessToken(env, 'https://www.googleapis.com/auth/identitytoolkit');
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: phoneToEmail(phone), password, emailVerified: true }),
  });
  if (!res.ok) return json({ message: 'تعذر إنشاء الحساب (ربما الرقم مسجل).' }, 409);
  await env.OTP_KV.delete(`reg:${phone}`);
  return json({ ok: true });
}

// ---------- Push (FCM) للمرافق: مجاني وبدون اشتراك ----------
async function handlePush(req, env) {
  const idToken = (req.headers.get('Authorization') || '').replace('Bearer ', '');
  const patientUid = await verifyIdToken(env, idToken);
  if (!patientUid) return json({ message: 'غير مصرّح.' }, 401);
  const { patientCode, title, body } = await req.json();
  const dsToken = await googleAccessToken(env, 'https://www.googleapis.com/auth/datastore');
  const pat = await fsGet(env, dsToken, `patients/${patientCode}`);
  if (pat?.fields?.patientUid?.stringValue !== patientUid) return json({ message: 'غير مصرّح.' }, 403);
  const uids = (pat.fields.caregiverUids?.arrayValue?.values || []).map((v) => v.stringValue);
  const fcmToken = await googleAccessToken(env, 'https://www.googleapis.com/auth/firebase.messaging');
  let sent = 0;
  for (const uid of uids) {
    const user = await fsGet(env, dsToken, `users/${uid}`);
    const tokens = (user?.fields?.fcmTokens?.arrayValue?.values || []).map((v) => v.stringValue);
    for (const t of tokens) {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${fcmToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: { token: t, notification: { title, body }, android: { priority: 'HIGH', notification: { channel_id: 'rafeeqi_push' } } },
        }),
      });
      if (r.ok) sent++;
    }
  }
  return json({ ok: true, sent });
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const { pathname } = new URL(req.url);
    try {
      if (req.method === 'POST' && pathname === '/otp/request') return await handleOtpRequest(req, env);
      if (req.method === 'POST' && pathname === '/otp/reset') return await handleOtpReset(req, env);
      if (req.method === 'POST' && pathname === '/register/request') return await handleRegisterRequest(req, env);
      if (req.method === 'POST' && pathname === '/register/confirm') return await handleRegisterConfirm(req, env);
      if (req.method === 'POST' && pathname === '/push') return await handlePush(req, env);
      if (req.method === 'POST' && pathname === '/notify') return await handleNotify(req, env);
      if (req.method === 'POST' && pathname === '/admin/subscription') return await handleAdminSubscription(req, env);
    } catch (e) {
      return json({ message: 'خطأ في الخادم.' }, 500);
    }
    return json({ message: 'not found' }, 404);
  },
};
