package app.rafeeqi.health;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import org.json.JSONObject;

/** يستقبل وقت المنبّه ويعرض إشعاراً بشاشة كاملة (Full-Screen Intent) تفتح فوق القفل */
public class AlarmReceiver extends BroadcastReceiver {
    static final String CHANNEL_RING = "rafeeqi_ring_v3";
    static final String CHANNEL_SILENT = "rafeeqi_ring_silent_v3";

    static Uri alarmSound(Context c) {
        int resId = c.getResources().getIdentifier("alarm", "raw", c.getPackageName());
        if (resId == 0) return android.provider.Settings.System.DEFAULT_ALARM_ALERT_URI;
        return Uri.parse("android.resource://" + c.getPackageName() + "/" + resId);
    }

    static void ensureChannels(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

        NotificationChannel ring = new NotificationChannel(CHANNEL_RING, "منبّه الأدوية", NotificationManager.IMPORTANCE_HIGH);
        ring.setDescription("منبّه موعد الدواء بشاشة كاملة وصوت مستمر");
        ring.setSound(alarmSound(c), attrs);
        ring.enableVibration(true);
        ring.setVibrationPattern(new long[]{0, 700, 400, 700, 400, 700});
        ring.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ring.setBypassDnd(true);
        nm.createNotificationChannel(ring);

        NotificationChannel silent = new NotificationChannel(CHANNEL_SILENT, "منبّه الأدوية (شاشة التنبيه)", NotificationManager.IMPORTANCE_HIGH);
        silent.setSound(null, null);
        silent.enableVibration(false);
        silent.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(silent);
    }

    static Intent activityIntent(Context c, String alarmJson, int id) {
        Intent i = new Intent(c, AlarmActivity.class);
        i.putExtra("alarm", alarmJson);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        i.setData(Uri.parse("rafeeqi://alarm/" + id));
        return i;
    }

    static Notification build(Context c, JSONObject a, boolean silent) {
        int id = a.optInt("id");
        String json = a.toString();
        PendingIntent pi = PendingIntent.getActivity(
                c, id, activityIntent(c, json, id), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        String title = a.optString("title", "حان موعد الدواء");
        String body = a.optString("body", "");

        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b = new Notification.Builder(c, silent ? CHANNEL_SILENT : CHANNEL_RING);
        } else {
            b = new Notification.Builder(c);
            b.setPriority(Notification.PRIORITY_MAX);
            if (!silent) {
                b.setSound(alarmSound(c), android.media.AudioManager.STREAM_ALARM);
                b.setVibrate(new long[]{0, 700, 400, 700});
            }
        }
        b.setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(false)
                .setContentIntent(pi)
                .setFullScreenIntent(pi, true);
        Notification n = b.build();
        if (!silent) n.flags |= Notification.FLAG_INSISTENT;
        return n;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            String json = intent.getStringExtra("alarm");
            if (json == null) return;
            JSONObject a = new JSONObject(json);
            int id = a.optInt("id");

            ensureChannels(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.notify(id, build(context, a, false));

            // محاولة فتح الشاشة مباشرة (تنجح عند منح إذن "العرض فوق التطبيقات" أو والشاشة مقفلة)
            try {
                context.startActivity(activityIntent(context, json, id));
            } catch (Exception ignored) {
            }
        } catch (Exception ignored) {
        }
    }
}
