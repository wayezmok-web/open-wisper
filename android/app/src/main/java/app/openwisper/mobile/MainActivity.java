package app.openwisper.mobile;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

import java.lang.ref.WeakReference;

public class MainActivity extends BridgeActivity {
    static final int REQUEST_START_BUBBLE = 4601;

    private static WeakReference<MainActivity> current = new WeakReference<>(null);
    private boolean pendingStartOnResume = false;
    private boolean firstResume = true;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        current = new WeakReference<>(this);
        EdgeToEdge.enable(this);
        OpenWisperBridge bridge = new OpenWisperBridge(this, getBridge().getWebView());
        getBridge().getWebView().addJavascriptInterface(bridge, "localflowAndroid");
        BridgeHub.registerApp(getBridge().getWebView());
    }

    private boolean hasMic() {
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onDestroy() {
        if (current.get() == this) current = new WeakReference<>(null);
        super.onDestroy();
    }

    /** Turn the whole app off: no bubble, no notification, app closed. */
    static void turnOffAndClose(MainActivity activity) {
        OverlayStore.setBubbleEnabled(activity, false);
        NativeRecorder.cancel();
        try {
            activity.stopService(new Intent(activity, BubbleService.class));
        } catch (Exception ignored) {
            // The bubble may not be running.
        }
        try {
            activity.finishAndRemoveTask();
        } catch (Exception ignored) {
            activity.finish();
        }
    }

    /** Close the app window when the bubble turns the app off. */
    static void closeIfOpen() {
        MainActivity activity = current.get();
        if (activity == null || activity.isFinishing()) return;
        activity.runOnUiThread(() -> {
            if (activity.isFinishing()) return;
            try {
                activity.finishAndRemoveTask();
            } catch (Exception ignored) {
                activity.finish();
            }
        });
    }

    void openOverlaySettings() {
        pendingStartOnResume = true;
        try {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getPackageName())
            );
            startActivity(intent);
        } catch (Exception ignored) {
            // Some systems do not have this screen.
        }
    }

    void requestStartBubble(int requestCode) {
        OverlayStore.setBubbleEnabled(this, true);
        if (!Settings.canDrawOverlays(this)) {
            openOverlaySettings();
            return;
        }
        if (!hasMic()) {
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
            BridgeHub.settingsChanged(null);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        BridgeHub.settingsChanged(null);
        boolean returning = pendingStartOnResume;
        boolean launching = firstResume;
        pendingStartOnResume = false;
        firstResume = false;
        if (launching) AutoUpdater.onAppStart(this);
        boolean ready = OverlayStore.bubbleEnabled(this)
            && Settings.canDrawOverlays(this)
            && !BubbleService.isRunning();
        if (returning && ready) {
            requestStartBubble(REQUEST_START_BUBBLE);
        } else if (launching && ready && hasMic()) {
            requestStartBubble(REQUEST_START_BUBBLE);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_START_BUBBLE) {
            if (hasMic()) {
                startBubbleService();
            }
            BridgeHub.settingsChanged(null);
        }
    }
}
