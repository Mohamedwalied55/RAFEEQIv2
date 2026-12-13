package app.rafeeqi.health;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import org.json.JSONArray;
import org.json.JSONObject;

/** جسر بين واجهة React والمنبّه الأصلي (Native) */
@CapacitorPlugin(name = "RafeeqiAlarm")
public class RafeeqiAlarmPlugin extends Plugin {
    private static RafeeqiAlarmPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    static void pingActions() {
        try {
            if (instance != null) instance.notifyListeners("alarmAction", new JSObject());
        } catch (Exception ignored) {
        }
    }

    /** schedule({ alarms: [...], photos: { medId: base64jpeg } }) */
    @PluginMethod
    public void schedule(PluginCall call) {
        try {
            Context c = getContext();
            JSArray alarms = call.getArray("alarms", new JSArray());
            JSObject photos = call.getObject("photos", new JSObject());
            if (photos != null) {
                java.util.Iterator<String> it = photos.keys();
                while (it.hasNext()) {
                    String medId = it.next();
                    String b64 = photos.optString(medId, "");
                    if (b64 == null || b64.isEmpty()) continue;
                    if (b64.contains(",")) b64 = b64.substring(b64.indexOf(',') + 1);
                    try {
                        byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                        File f = AlarmStore.photoFile(c, medId);
                        FileOutputStream fo = new FileOutputStream(f);
                        fo.write(bytes);
                        fo.close();
                    } catch (Exception ignored) {
                    }
                }
            }
            int n = AlarmScheduler.scheduleAll(c, new JSONArray(alarms.toString()));
            JSObject ret = new JSObject();
            ret.put("count", n);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "schedule failed" : e.getMessage());
        }
    }

    /** addOne({ alarm }) يضيف منبّهاً واحداً دون مسح الباقي (يُستخدم للاختبار والتأجيل) */
    @PluginMethod
    public void addOne(PluginCall call) {
        try {
            JSObject a = call.getObject("alarm");
            if (a == null) {
                call.reject("alarm missing");
                return;
            }
            AlarmScheduler.addOne(getContext(), new JSONObject(a.toString()));
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "addOne failed" : e.getMessage());
        }
    }

    @PluginMethod
    public void cancelAll(PluginCall call) {
        AlarmScheduler.cancelAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void consumeActions(PluginCall call) {
        try {
            JSONArray arr = AlarmStore.consumeActions(getContext());
            JSObject ret = new JSObject();
            ret.put("actions", new JSArray(arr.toString()));
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("actions", new JSArray());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        Context c = getContext();
        JSObject ret = new JSObject();
        boolean fullScreen = true;
        if (Build.VERSION.SDK_INT >= 34) {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            fullScreen = nm.canUseFullScreenIntent();
        }
        boolean overlay = Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c);
        boolean battery = true;
        if (Build.VERSION.SDK_INT >= 23) {
            PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            battery = pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName());
        }
        boolean exact = true;
        if (Build.VERSION.SDK_INT >= 31) {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            exact = am.canScheduleExactAlarms();
        }
        ret.put("fullScreen", fullScreen);
        ret.put("overlay", overlay);
        ret.put("batteryUnrestricted", battery);
        ret.put("exact", exact);
        ret.put("scheduled", AlarmStore.getAlarms(c).length());
        call.resolve(ret);
    }

    private void open(PluginCall call, Intent i) {
        try {
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                call.resolve();
            } catch (Exception e2) {
                call.reject("cannot open settings");
            }
        }
    }

    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        String pkg = getContext().getPackageName();
        if (Build.VERSION.SDK_INT >= 34) {
            open(call, new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + pkg)));
        } else {
            open(call, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)));
        }
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        open(call, new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName())));
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 23) {
            open(call, new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName())));
        } else {
            call.resolve();
        }
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31) {
            open(call, new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getContext().getPackageName())));
        } else {
            call.resolve();
        }
    }
}
