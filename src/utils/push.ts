/**
 * إشعارات Push (FCM) للمرافق: تصله حتى والتطبيق مقفول.
 * تتطلب google-services.json (انظر README).
 */
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { doc, setDoc, arrayUnion } from 'firebase/firestore';
import { db } from '../lib/firebase';

export async function registerPush(uid: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') return;
    await PushNotifications.createChannel({ id: 'rafeeqi_push', name: 'تنبيهات المرضى', importance: 5, sound: 'default', vibration: true });
    await PushNotifications.addListener('registration', async (t) => {
      try {
        await setDoc(doc(db, 'users', uid), { fcmTokens: arrayUnion(t.value) }, { merge: true });
      } catch {
        // ignore
      }
    });
    await PushNotifications.register();
  } catch (e) {
    console.warn('Push registration failed:', e);
  }
}
