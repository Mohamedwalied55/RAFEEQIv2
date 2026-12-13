/**
 * شاشة التعريف بعد أول دخول: تشرح الفكرة وتجعل المريض يفعّل أذونات المنبّه (وإلا لن يرن)
 */
import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  checkAlarmPermissions,
  requestDisplayPermission,
  openFullScreenSettings,
  openOverlaySettings,
  openBatterySettings,
  openExactAlarmSettings,
} from '../utils/nativeAlarms';
import { UserRole } from '../types';

const KEY = 'rafeeqi_onboarded_v1';
export const isOnboarded = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
};

export const Onboarding: React.FC<{ role: UserRole; onDone: () => void }> = ({ role, onDone }) => {
  const [step, setStep] = useState(0);
  const [perms, setPerms] = useState({ display: false, exact: true, fullScreen: true, overlay: true, battery: true });
  const native = Capacitor.isNativePlatform();

  const refresh = async () => setPerms(await checkAlarmPermissions());
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, []);

  const finish = () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      // ignore
    }
    onDone();
  };

  const slides =
    role === 'patient'
      ? [
          { icon: '💊', title: 'أهلاً بك في رفيقي', text: 'أضف أدويتك بمواعيدها وصورها، وهنفكّرك بكل جرعة بمنبّه حقيقي.' },
          { icon: '👨‍👩‍👧', title: 'اربط مرافقك', text: 'شارك كود الربط مع ابنك أو ممرضك ليتابع التزامك لحظة بلحظة.' },
          { icon: '⏰', title: 'فعّل الأذونات عشان المنبّه يرن', text: 'من غيرها المنبّه ممكن ما يرنش والموبايل مقفول.' },
        ]
      : [
          { icon: '🤝', title: 'أهلاً بك كمرافق', text: 'اربط حسابك بكود المريض لتتابع أدويته وقياساته.' },
          { icon: '🔔', title: 'إشعارات فورية', text: 'هتوصلك إشعارات لما المريض ياخد الدواء أو يتخطاه حتى والتطبيق مقفول.' },
        ];

  const last = step === slides.length - 1;
  const permRows = [
    { ok: perms.display, label: 'عرض الإشعارات', fn: requestDisplayPermission },
    { ok: perms.fullScreen, label: 'شاشة المنبّه فوق القفل', fn: openFullScreenSettings },
    { ok: perms.overlay, label: 'العرض فوق التطبيقات', fn: openOverlaySettings },
    { ok: perms.battery, label: 'تجاهل توفير البطارية', fn: openBatterySettings },
    { ok: perms.exact, label: 'المنبّهات الدقيقة', fn: openExactAlarmSettings },
  ];
  const s = slides[step];

  return (
    <div className="fixed inset-0 z-[9999] bg-teal-700 text-white flex flex-col items-center justify-center p-6 overflow-y-auto" dir="rtl">
      <div className="text-6xl mb-4">{s.icon}</div>
      <h2 className="text-2xl font-black mb-2 text-center">{s.title}</h2>
      <p className="text-sm text-teal-50 text-center max-w-sm leading-relaxed">{s.text}</p>

      {role === 'patient' && last && native && (
        <div className="mt-5 w-full max-w-sm bg-white/10 rounded-2xl p-3 space-y-2">
          {permRows.map((r) => (
            <div key={r.label} className="flex items-center justify-between text-xs gap-2">
              <span>{r.ok ? '✅' : '⚠️'} {r.label}</span>
              {!r.ok && (
                <button onClick={async () => { await r.fn(); setTimeout(refresh, 1500); }} className="px-3 py-1.5 bg-white text-teal-700 font-bold rounded-lg">
                  تفعيل
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-1.5 mt-6">
        {slides.map((_, i) => (
          <span key={i} className={`h-2 rounded-full transition-all ${i === step ? 'w-6 bg-white' : 'w-2 bg-white/40'}`} />
        ))}
      </div>

      <button
        onClick={() => (last ? finish() : setStep(step + 1))}
        className="mt-6 w-full max-w-sm h-12 bg-white text-teal-700 rounded-2xl font-black"
      >
        {last ? 'ابدأ الآن' : 'التالي'}
      </button>
      {!last && (
        <button onClick={finish} className="mt-3 text-xs text-teal-100 underline">
          تخطي
        </button>
      )}
    </div>
  );
};
