package app.rafeeqi.health;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.File;
import org.json.JSONArray;
import org.json.JSONObject;

/** تخزين المنبّهات المجدولة والإجراءات المعلّقة (أخذتها / تأجيل / تخطي) محلياً على الجهاز */
public class AlarmStore {
    private static final String PREFS = "rafeeqi_alarms";

    static SharedPreferences sp(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized JSONArray getAlarms(Context c) {
        try {
            return new JSONArray(sp(c).getString("alarms", "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static synchronized void saveAlarms(Context c, JSONArray a) {
        sp(c).edit().putString("alarms", a.toString()).apply();
    }

    static synchronized void addAction(Context c, JSONObject action) {
        try {
            JSONArray arr = new JSONArray(sp(c).getString("actions", "[]"));
            arr.put(action);
            sp(c).edit().putString("actions", arr.toString()).commit();
        } catch (Exception ignored) {
        }
    }

    static synchronized JSONArray consumeActions(Context c) {
        try {
            JSONArray arr = new JSONArray(sp(c).getString("actions", "[]"));
            sp(c).edit().putString("actions", "[]").commit();
            return arr;
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static File photoFile(Context c, String medId) {
        String safe = medId == null ? "x" : medId.replaceAll("[^A-Za-z0-9_-]", "_");
        File dir = new File(c.getFilesDir(), "med_photos");
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, safe + ".jpg");
    }
}
