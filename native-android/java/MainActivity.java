package app.rafeeqi.health;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RafeeqiAlarmPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
