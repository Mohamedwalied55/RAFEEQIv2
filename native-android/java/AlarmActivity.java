package app.rafeeqi.health;

import android.app.Activity;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.File;
import org.json.JSONObject;

/** شاشة المنبّه المنبثقة: صورة الدواء + الاسم + التفاصيل + أزرار (أخذتها / تأجيل / تخطي)، تظهر فوق شاشة القفل */
public class AlarmActivity extends Activity {
    private MediaPlayer player;
    private Vibrator vibrator;
    private JSONObject alarm;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean finishedByAction = false;

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                        | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                        | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                        | WindowManager.LayoutParams.FLAG_ALLOW_LOCK_WHILE_SCREEN_ON);
        try {
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) km.requestDismissKeyguard(this, null);
        } catch (Exception ignored) {
        }
        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        stopRinging();
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        try {
            alarm = new JSONObject(intent.getStringExtra("alarm"));
        } catch (Exception e) {
            finish();
            return;
        }
        // نحوّل الإشعار لنسخة صامتة (الصوت سيصدر من هذه الشاشة) لتفادي تكرار الصوت
        try {
            AlarmReceiver.ensureChannels(this);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            nm.notify(alarm.optInt("id"), AlarmReceiver.build(this, alarm, true));
        } catch (Exception ignored) {
        }
        buildUi();
        startRinging();
        handler.removeCallbacksAndMessages(null);
        // يتوقف الصوت بعد دقيقتين (وتبقى التكرارات المجدولة تعمل)
        handler.postDelayed(this::stopRinging, 120000L);
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        t.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private Button button(String label, int bg, int fg, int heightDp, int sp) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(sp);
        b.setTextColor(fg);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable g = new GradientDrawable();
        g.setColor(bg);
        g.setCornerRadius(dp(18));
        b.setBackground(g);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(heightDp));
        lp.topMargin = dp(10);
        b.setLayoutParams(lp);
        return b;
    }

    private void buildUi() {
        final String doseKey = alarm.optString("doseKey");
        final String medId = alarm.optString("medId");
        final double dose = alarm.optDouble("dose", 1);
        final int snoozeMin = Math.max(1, alarm.optInt("snoozeMinutes", 10));

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(Color.parseColor("#0B6E61"));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setPadding(dp(18), dp(36), dp(18), dp(24));
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);

        TextView head = text("⏰ حان موعد الدواء  (" + alarm.optString("timeStr", "") + ")", 18, Color.WHITE, true);
        root.addView(head);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(18), dp(18), dp(18), dp(18));
        GradientDrawable cg = new GradientDrawable();
        cg.setColor(Color.WHITE);
        cg.setCornerRadius(dp(26));
        card.setBackground(cg);
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cardLp.topMargin = dp(16);
        card.setLayoutParams(cardLp);

        // صورة الدواء
        File pf = AlarmStore.photoFile(this, medId);
        if (pf.exists()) {
            try {
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inSampleSize = 2;
                Bitmap bmp = BitmapFactory.decodeFile(pf.getAbsolutePath(), o);
                if (bmp != null) {
                    ImageView iv = new ImageView(this);
                    iv.setImageBitmap(bmp);
                    iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                    GradientDrawable ig = new GradientDrawable();
                    ig.setColor(Color.parseColor("#E6F4F1"));
                    ig.setCornerRadius(dp(22));
                    iv.setBackground(ig);
                    iv.setOutlineProvider(ViewOutlineProvider.BACKGROUND);
                    iv.setClipToOutline(true);
                    LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(dp(170), dp(170));
                    ilp.bottomMargin = dp(10);
                    iv.setLayoutParams(ilp);
                    card.addView(iv);
                }
            } catch (Exception ignored) {
            }
        } else {
            TextView pill = text("💊", 54, Color.BLACK, false);
            card.addView(pill);
        }

        card.addView(text(alarm.optString("medName", "الدواء"), 28, Color.parseColor("#0F172A"), true));
        String strength = alarm.optString("strength", "");
        String ingredient = alarm.optString("ingredient", "");
        String sub = (ingredient.isEmpty() ? "" : ingredient) + ((!ingredient.isEmpty() && !strength.isEmpty()) ? " • " : "") + strength;
        if (!sub.isEmpty()) card.addView(text(sub, 14, Color.parseColor("#64748B"), false));

        String kind = alarm.optString("kind", "primary");
        if ("repeat".equals(kind)) {
            card.addView(text("⚠️ تذكير متكرر — لم يتم تأكيد الجرعة بعد", 14, Color.parseColor("#B45309"), true));
        } else if ("snooze".equals(kind)) {
            card.addView(text("⏰ تذكير مؤجّل", 14, Color.parseColor("#B45309"), true));
        }

        String doseLine = "الجرعة: " + fmt(dose) + " " + alarm.optString("form", "");
        TextView d = text(doseLine, 20, Color.parseColor("#0F9D8A"), true);
        d.setPadding(0, dp(10), 0, 0);
        card.addView(d);

        String food = alarm.optString("food", "");
        if (!food.isEmpty()) card.addView(text("🍽️ " + food, 16, Color.parseColor("#334155"), false));

        String notes = alarm.optString("notes", "");
        if (!notes.isEmpty()) {
            TextView n = text("💡 " + notes, 14, Color.parseColor("#475569"), false);
            n.setPadding(0, dp(8), 0, 0);
            card.addView(n);
        }
        root.addView(card);

        Button take = button("✅  أخذت الجرعة", Color.parseColor("#16A34A"), Color.WHITE, 68, 22);
        take.setOnClickListener(v -> act("taken", doseKey, medId, dose, snoozeMin));
        LinearLayout.LayoutParams tl = (LinearLayout.LayoutParams) take.getLayoutParams();
        tl.topMargin = dp(18);
        root.addView(take);

        Button snooze = button("⏳  تأجيل " + snoozeMin + " دقائق", Color.parseColor("#F59E0B"), Color.WHITE, 56, 18);
        snooze.setOnClickListener(v -> act("snoozed", doseKey, medId, dose, snoozeMin));
        root.addView(snooze);

        Button skip = button("تخطي هذه الجرعة", Color.TRANSPARENT, Color.WHITE, 46, 14);
        skip.setOnClickListener(v -> act("skipped", doseKey, medId, dose, snoozeMin));
        root.addView(skip);

        scroll.addView(root);
        setContentView(scroll);
    }

    private static String fmt(double d) {
        if (d == Math.floor(d)) return String.valueOf((long) d);
        return String.valueOf(d);
    }

    private void act(String status, String doseKey, String medId, double dose, int snoozeMin) {
        finishedByAction = true;
        stopRinging();
        long now = System.currentTimeMillis();
        try {
            JSONObject action = new JSONObject();
            action.put("doseKey", doseKey);
            action.put("medId", medId);
            action.put("status", status);
            action.put("ts", now);
            action.put("dose", dose);
            action.put("minutes", snoozeMin);

            AlarmScheduler.cancelForDose(this, doseKey);

            if ("snoozed".equals(status)) {
                long until = now + snoozeMin * 60000L;
                action.put("until", until);
                JSONObject s = new JSONObject(alarm.toString());
                s.put("id", (int) ((until / 1000L) % 2000000000L));
                s.put("at", until);
                s.put("kind", "snooze");
                s.put("title", "⏰ تذكير مؤجّل: " + alarm.optString("medName"));
                AlarmScheduler.addOne(this, s);
            }
            AlarmStore.addAction(this, action);
        } catch (Exception ignored) {
        }
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            nm.cancel(alarm.optInt("id"));
        } catch (Exception ignored) {
        }
        RafeeqiAlarmPlugin.pingActions();
        finish();
    }

    private void startRinging() {
        stopRinging();
        try {
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            player.setDataSource(this, AlarmReceiver.alarmSound(this));
            player.setLooping(true);
            player.setVolume(1f, 1f);
            player.prepare();
            player.start();
        } catch (Exception e) {
            player = null;
        }
        try {
            vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            long[] pattern = new long[]{0, 700, 500, 700, 500};
            if (vibrator != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                } else {
                    vibrator.vibrate(pattern, 0);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void stopRinging() {
        try {
            if (player != null) {
                player.stop();
                player.release();
            }
        } catch (Exception ignored) {
        }
        player = null;
        try {
            if (vibrator != null) vibrator.cancel();
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        stopRinging();
        super.onDestroy();
    }
}
