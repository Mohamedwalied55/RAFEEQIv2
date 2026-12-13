/**
 * إعداد Firebase وتصدير Auth و Firestore لتطبيق رفيقي
 * مشروع: rafeeqi-c8c57
 */
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, type Auth } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentSingleTabManager } from 'firebase/firestore';

const apiKey = import.meta.env.VITE_FIREBASE_API_KEY || '';
const appId = import.meta.env.VITE_FIREBASE_APP_ID || '';

// التحقق من صحة واكتمال الإعدادات السحابية
export const isFirebaseConfigured = Boolean(apiKey.trim() && appId.trim());

const firebaseConfig = {
  apiKey: apiKey || 'unconfigured-api-key',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'rafeeqi-c8c57.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'rafeeqi-c8c57',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'rafeeqi-c8c57.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: appId || 'unconfigured-app-id',
};

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
// الجلسة تُحفظ صراحةً (IndexedDB ثم localStorage) حتى لا يُطلب الدخول من جديد بعد كل فتح للتطبيق
function createAuth(): Auth {
  try {
    return initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    });
  } catch {
    // مُهيّأ مسبقاً (مثلاً أثناء التطوير)
    return getAuth(app);
  }
}
export const auth = createAuth();
// كاش دائم على الجهاز: التطبيق يفتح ببياناته حتى بدون نت، ويرفعها تلقائياً عند عودة الاتصال
function createDb() {
  try {
    return initializeFirestore(app, {
      ignoreUndefinedProperties: true,
      localCache: persistentLocalCache({ tabManager: persistentSingleTabManager(undefined) }),
    });
  } catch {
    return initializeFirestore(app, { ignoreUndefinedProperties: true });
  }
}
export const db = createDb();
