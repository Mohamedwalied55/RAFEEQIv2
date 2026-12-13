package app.rafeeqi.health;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * جدولة المنبّهات عبر AlarmManager.setAlarmClock:
 * منبّه "ساعة" حقيقي يعمل حتى مع Doze وقفل الشاشة وإغلاق التطبيق، ولا يحتاج إذن المنبّه الدقيق.
 */
public class AlarmScheduler {
    static final String ACTION_FIRE = "app.rafeeqi.health.ALARM_FIRE";

    private static PendingIntent firePI(Context c, JSONObject a) {
        Intent i = new Intent(c, AlarmReceiver.class);
        i.setAction(ACTION_FIRE);
        i.putExtra("alarm", a.toString());
        return PendingIntent.getBroadcast(
                c, a.optInt("id"), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent showPI(Context c) {
        Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (launch == null) launch = new Intent();
        return PendingIntent.getActivity(c, 7, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void setOne(Context c, AlarmManager am, JSONObject a) {
        try {
            long at = a.optLong("at");
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, showPI(c)), firePI(c, a));
        } catch (Exception ignored) {
        }
    }

    public static synchronized void cancelAll(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        JSONArray old = AlarmStore.getAlarms(c);
        for (int i = 0; i < old.length(); i++) {
            JSONObject a = old.optJSONObject(i);
            if (a == null) continue;
            try {
                am.cancel(firePI(c, a));
            } catch (Exception ignored) {
            }
        }
        AlarmStore.saveAlarms(c, new JSONArray());
    }

    /** يستبدل كل المنبّهات المجدولة بالقائمة الجديدة */
    public static synchronized int scheduleAll(Context c, JSONArray alarms) {
        cancelAll(c);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        long now = System.currentTimeMillis();
        JSONArray kept = new JSONArray();
        for (int i = 0; i < alarms.length() && kept.length() < 400; i++) {
            JSONObject a = alarms.optJSONObject(i);
            if (a == null) continue;
            if (a.optLong("at") < now - 120000L) continue;
            setOne(c, am, a);
            kept.put(a);
        }
        AlarmStore.saveAlarms(c, kept);
        return kept.length();
    }

    public static synchronized void addOne(Context c, JSONObject a) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        setOne(c, am, a);
        JSONArray arr = AlarmStore.getAlarms(c);
        JSONArray out = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null && o.optInt("id") != a.optInt("id")) out.put(o);
        }
        out.put(a);
        AlarmStore.saveAlarms(c, out);
    }

    /** إلغاء كل منبّهات جرعة معيّنة (الأساسي والتكرارات) بعد أخذها أو تخطيها أو تأجيلها */
    public static synchronized void cancelForDose(Context c, String doseKey) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        JSONArray arr = AlarmStore.getAlarms(c);
        JSONArray out = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null) continue;
            if (doseKey != null && doseKey.equals(o.optString("doseKey"))) {
                try {
                    am.cancel(firePI(c, o));
                } catch (Exception ignored) {
                }
            } else {
                out.put(o);
            }
        }
        AlarmStore.saveAlarms(c, out);
    }

    /** إعادة الجدولة بعد إعادة تشغيل الهاتف أو تحديث التطبيق */
    public static void rescheduleFromStore(Context c) {
        JSONArray arr = AlarmStore.getAlarms(c);
        scheduleAll(c, arr);
    }
}
