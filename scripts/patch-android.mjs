#!/usr/bin/env node
/**
 * سكريبت تهيئة أندرويد لتطبيق رفيقي (يُنفَّذ تلقائياً بعد cap sync):
 * 1. إضافة الأذونات (إشعارات، منبّه، شاشة كاملة، تجاوز توفير الطاقة...) إلى AndroidManifest.xml
 * 2. تركيب كود المنبّه الأصلي (Java): استقبال + شاشة منبثقة فوق القفل + إعادة الجدولة بعد الريستارت
 * 3. نسخ صوت المنبّه alarm.wav وأيقونات التطبيق
 * 4. توقيع ثابت للـ APK (keystore واحد) حتى يتحدّث التطبيق فوق القديم بدون حذفه ولا فقد البيانات
 */
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const ANDROID = path.join(ROOT, 'android');
const MAIN = path.join(ANDROID, 'app', 'src', 'main');
const MANIFEST = path.join(MAIN, 'AndroidManifest.xml');
const RES = path.join(MAIN, 'res');
const PKG = 'app.rafeeqi.health';
const JAVA_DST = path.join(MAIN, 'java', ...PKG.split('.'));
const JAVA_SRC = path.join(ROOT, 'native-android', 'java');

const PERMISSIONS = [
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.USE_EXACT_ALARM',
  'android.permission.USE_FULL_SCREEN_INTENT',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.VIBRATE',
  'android.permission.WAKE_LOCK',
  'android.permission.DISABLE_KEYGUARD',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'android.permission.INTERNET',
];

console.log('🤖 [RAFEEQI] ضبط منصة أندرويد...');

if (!fs.existsSync(MANIFEST)) {
  console.log('  ℹ️ لم يتم العثور على مجلد android (شغّل cap add android أولاً).');
  process.exit(0);
}

// ---------- 1) الأذونات + مكوّنات المنبّه ----------
let manifest = fs.readFileSync(MANIFEST, 'utf-8');
for (const perm of PERMISSIONS) {
  if (!manifest.includes(perm)) {
    manifest = manifest.replace('<application', `    <uses-permission android:name="${perm}" />\n    <application`);
    console.log(`  ➕ إذن: ${perm}`);
  }
}

if (!manifest.includes('.AlarmActivity')) {
  const components = `
        <activity
            android:name=".AlarmActivity"
            android:exported="false"
            android:launchMode="singleTop"
            android:showWhenLocked="true"
            android:turnScreenOn="true"
            android:excludeFromRecents="true"
            android:taskAffinity=""
            android:screenOrientation="portrait"
            android:theme="@android:style/Theme.DeviceDefault.NoActionBar" />
        <receiver android:name=".AlarmReceiver" android:exported="false" />
        <receiver android:name=".BootReceiver" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.QUICKBOOT_POWERON" />
            </intent-filter>
        </receiver>
`;
  manifest = manifest.replace('</application>', `${components}    </application>`);
  console.log('  🔔 تمت إضافة مكوّنات المنبّه الأصلي إلى المانيفست');
}
fs.writeFileSync(MANIFEST, manifest, 'utf-8');

// ---------- 2) كود Java ----------
if (fs.existsSync(JAVA_SRC)) {
  fs.mkdirSync(JAVA_DST, { recursive: true });
  for (const f of fs.readdirSync(JAVA_SRC)) {
    fs.copyFileSync(path.join(JAVA_SRC, f), path.join(JAVA_DST, f));
  }
  console.log('  ☕ تم تركيب ملفات Java للمنبّه (MainActivity ضمنها لتسجيل الـ Plugin)');
}

// ---------- 3) الصوت + أيقونة الإشعار + أيقونة التطبيق ----------
const rawDir = path.join(RES, 'raw');
const sound = path.join(ROOT, 'resources', 'alarm.wav');
if (fs.existsSync(sound)) {
  fs.mkdirSync(rawDir, { recursive: true });
  fs.copyFileSync(sound, path.join(rawDir, 'alarm.wav'));
  console.log('  🔊 تم نسخ alarm.wav');
} else {
  console.log('  ⚠️ resources/alarm.wav غير موجود');
}

const drawableDir = path.join(RES, 'drawable');
const iconPath = path.join(drawableDir, 'ic_stat_icon_config_sample.xml');
if (!fs.existsSync(iconPath)) {
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.writeFileSync(
    iconPath,
    `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF" android:pathData="M12,22c1.1,0 2,-0.9 2,-2h-4c0,1.1 0.9,2 2,2zM18,16v-5c0,-3.07 -1.63,-5.64 -4.5,-6.32L13.5,4c0,-0.83 -0.67,-1.5 -1.5,-1.5s-1.5,0.67 -1.5,1.5v0.68C7.64,5.36 6,7.92 6,11v5l-2,2v1h16v-1l-2,-2z" />
</vector>
`
  );
}

const ICONS_SRC = path.join(ROOT, 'native-assets', 'android-icons');
if (fs.existsSync(ICONS_SRC) && fs.existsSync(RES)) {
  for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    const from = path.join(ICONS_SRC, `mipmap-${d}`);
    const to = path.join(RES, `mipmap-${d}`);
    if (!fs.existsSync(from)) continue;
    fs.mkdirSync(to, { recursive: true });
    for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(to, f));
  }
  fs.mkdirSync(path.join(RES, 'values'), { recursive: true });
  fs.copyFileSync(path.join(ICONS_SRC, 'ic_launcher_background.xml'), path.join(RES, 'values', 'ic_launcher_background.xml'));
  console.log('  🖼️ تم تركيب أيقونة التطبيق');
}

// ---------- 4) توقيع ثابت ----------
const gradle = path.join(ANDROID, 'app', 'build.gradle');
const keystore = path.join(ROOT, 'signing', 'rafeeqi.keystore');
if (fs.existsSync(gradle) && fs.existsSync(keystore)) {
  let g = fs.readFileSync(gradle, 'utf-8');
  if (!g.includes('signingConfigs.rafeeqi')) {
    const block = `
    signingConfigs {
        rafeeqi {
            storeFile file('../../signing/rafeeqi.keystore')
            storePassword 'rafeeqi2026'
            keyAlias 'rafeeqi'
            keyPassword 'rafeeqi2026'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.rafeeqi
        }
    }
`;
    g = g.replace(/android\s*\{/, (m) => `${m}\n${block}`);
    fs.writeFileSync(gradle, g, 'utf-8');
    console.log('  🔑 تم ضبط توقيع ثابت للـ APK');
  }
}

const gs = path.join(ROOT, 'google-services.json');
if (fs.existsSync(gs)) {
  fs.copyFileSync(gs, path.join(ANDROID, 'app', 'google-services.json'));
  console.log('  🔔 تم تركيب google-services.json (Push)');
} else {
  console.log('  ⚠️ لا يوجد google-services.json: إشعارات Push للمرافق لن تعمل (انظر README).');
}

console.log('✨ [RAFEEQI] اكتمل ضبط أندرويد.');
