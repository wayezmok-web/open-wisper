package app.openwisper.mobile;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    static final int REQUEST_START_BUBBLE = 4601;

    private boolean pendingStartBubble = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        OpenWisperBridge bridge = new OpenWisperBridge(this, getBridge().getWebView());
        getBridge().getWebView().addJavascriptInterface(bridge, "localflowAndroid");
        BridgeHub.registerApp(getBridge().getWebView());
    }

    void requestStartBubble(int requestCode) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingStartBubble = true;
            String[] permissions = Build.VERSION.SDK_INT >= 33
                ? new String[]{Manifest.permission.RECORD_AUDIO, Manifest.permission.POST_NOTIFICATIONS}
                : new String[]{Manifest.permission.RECORD_AUDIO};
            requestPermissions(permissions, requestCode);
            return;
        }
        startBubbleService();
    }

    private void startBubbleService() {
        try {
            startForegroundService(new Intent(this, BubbleService.class));
        } catch (Exception e) {
            pendingStartBubble = false;
            BridgeHub.settingsChanged(null);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        BridgeHub.settingsChanged(null);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_START_BUBBLE) {
            pendingStartBubble = false;
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                startBubbleService();
            }
            BridgeHub.settingsChanged(null);
        }
    }
}
