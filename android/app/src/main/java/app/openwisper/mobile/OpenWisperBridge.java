package app.openwisper.mobile;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

/** Bridge for the main app WebView. Methods run on the WebView JavaBridge thread. */
public class OpenWisperBridge {
    private final MainActivity activity;
    private final WebView webView;

    OpenWisperBridge(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    private Context context() {
        return activity.getApplicationContext();
    }

    private boolean hasMic() {
        return activity.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean ignoringBattery() {
        if (Build.VERSION.SDK_INT < 23) return true;
        PowerManager manager = (PowerManager) context().getSystemService(Context.POWER_SERVICE);
        return manager != null && manager.isIgnoringBatteryOptimizations(context().getPackageName());
    }

    private JSONObject state() {
        JSONObject out = new JSONObject();
        try {
            out.put("overlay", Settings.canDrawOverlays(activity));
            out.put("running", BubbleService.isRunning());
            out.put("mic", hasMic());
            out.put("battery", ignoringBattery());
            out.put("enabled", OverlayStore.bubbleEnabled(activity));
            out.put("fieldWatch", FieldWatchService.isConnected());
        } catch (Exception ignored) {
            // Keep the stored values below.
        }
        return out;
    }

    @JavascriptInterface
    public String getSettings() {
        return OverlayStore.settingsJson(context()).toString();
    }

    @JavascriptInterface
    public String setSettings(String patchJson) {
        JSONObject next = OverlayStore.applySettings(context(), patchJson);
        BridgeHub.settingsChanged(webView);
        BubbleService.onExternalSettingsChange();
        return next.toString();
    }

    @JavascriptInterface
    public String getHistory() {
        return OverlayStore.history(context()).toString();
    }

    @JavascriptInterface
    public String addHistory(String text) {
        JSONObject item = OverlayStore.addHistory(context(), text);
        BridgeHub.historyChanged(webView);
        BridgeHub.settingsChanged(webView);
        return item == null ? "" : item.toString();
    }

    @JavascriptInterface
    public boolean updateHistory(String id, String text) {
        boolean changed = OverlayStore.updateHistory(context(), id, text);
        if (changed) BridgeHub.historyChanged(webView);
        return changed;
    }

    @JavascriptInterface
    public boolean clearHistory() {
        boolean cleared = OverlayStore.clearHistory(context());
        BridgeHub.historyChanged(webView);
        BridgeHub.settingsChanged(webView);
        return cleared;
    }

    @JavascriptInterface
    public boolean copyText(String text) {
        copyToClipboard(context(), text);
        return true;
    }

    @JavascriptInterface
    public boolean openUrl(String url) {
        return openBrowser(context(), url);
    }

    @JavascriptInterface
    public boolean openUpdate(String url) {
        if (url == null || !url.startsWith("https://github.com/wayezmok-web/open-wisper/")) {
            url = "https://github.com/wayezmok-web/open-wisper/releases/latest";
        }
        return openBrowser(context(), url);
    }

    @JavascriptInterface
    public boolean openFieldWatcherSettings() {
        return openAccessibilitySettings(activity);
    }

    @JavascriptInterface
    public boolean canInstallUpdates() {
        return AutoUpdater.canInstall(activity);
    }

    @JavascriptInterface
    public boolean openInstallPermissionSettings() {
        return AutoUpdater.openInstallPermissionSettings(activity);
    }

    @JavascriptInterface
    public String getInstalledVersion() {
        return AutoUpdater.installedVersion(context()).toString();
    }

    @JavascriptInterface
    public String installUpdate(String assetUrl, String version) {
        return AutoUpdater.startInstall(activity, assetUrl, version).toString();
    }

    @JavascriptInterface
    public String getUpdateState() {
        return AutoUpdater.getUpdateState().toString();
    }

    @JavascriptInterface
    public void promptInstallPermission() {
        AutoUpdater.promptInstallPermission(activity);
    }

    @JavascriptInterface
    public boolean isFieldWatcherEnabled() {
        return FieldWatchService.isConnected();
    }

    @JavascriptInterface
    public boolean openAppInfo() {
        try {
            Intent intent = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + context().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context().startActivity(intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    static boolean openAccessibilitySettings(Context context) {
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                Intent detail = new Intent("android.settings.ACCESSIBILITY_DETAILS_SETTINGS");
                detail.putExtra(
                    Intent.EXTRA_COMPONENT_NAME,
                    new android.content.ComponentName(context, FieldWatchService.class).flattenToString()
                );
                detail.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(detail);
                return true;
            } catch (Exception ignored) {
                // Some phones do not have the direct page. Open the list below.
            }
        }
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean requestMicPermission() {
        if (hasMic()) return true;
        new Handler(Looper.getMainLooper()).post(() ->
            activity.requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, 4602));
        return false;
    }

    @JavascriptInterface
    public String getBubbleState() {
        return state().toString();
    }

    @JavascriptInterface
    public void openBubbleSettings() {
        new Handler(Looper.getMainLooper()).post(activity::openOverlaySettings);
    }

    @JavascriptInterface
    public void requestBatteryExemption() {
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + activity.getPackageName()));
                activity.startActivity(intent);
            } catch (Exception e) {
                try {
                    activity.startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                } catch (Exception ignored) {
                    // Some systems do not have this screen.
                }
            }
        });
    }

    @JavascriptInterface
    public String startNativeRecording() {
        return NativeRecorder.startResult(activity);
    }

    @JavascriptInterface
    public String stopNativeRecording() {
        return NativeRecorder.stop();
    }

    @JavascriptInterface
    public void cancelNativeRecording() {
        NativeRecorder.cancel();
    }

    @JavascriptInterface
    public double getNativeRecorderLevel() {
        return NativeRecorder.level();
    }

    @JavascriptInterface
    public boolean speakText(String payloadJson) {
        return Speech.speak(context(), payloadJson);
    }

    @JavascriptInterface
    public void stopSpeaking() {
        Speech.stop();
    }

    @JavascriptInterface
    public void turnOff() {
        OverlayStore.setBubbleEnabled(activity, false);
        new Handler(Looper.getMainLooper()).post(() -> MainActivity.turnOffAndClose(activity));
    }

    @JavascriptInterface
    public String startBubble() {
        OverlayStore.setBubbleEnabled(activity, true);
        if (!Settings.canDrawOverlays(activity)) {
            activity.runOnUiThread(activity::openOverlaySettings);
            return state().toString();
        }
        activity.runOnUiThread(() -> activity.requestStartBubble(MainActivity.REQUEST_START_BUBBLE));
        return state().toString();
    }

    @JavascriptInterface
    public String stopBubble() {
        OverlayStore.setBubbleEnabled(activity, false);
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                activity.stopService(new Intent(activity, BubbleService.class));
            } catch (Exception ignored) {
                // Nothing to stop.
            }
        });
        JSONObject current = state();
        try {
            current.put("running", false);
        } catch (Exception ignored) {
            // Booleans cannot fail here.
        }
        return current.toString();
    }

    static void copyToClipboard(Context context, String text) {
        if (text == null) return;
        Runnable task = () -> {
            try {
                ClipboardManager manager =
                    (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
                if (manager != null) {
                    manager.setPrimaryClip(ClipData.newPlainText("OpenWisper", text));
                }
            } catch (Exception ignored) {
                // Clipboard may be unavailable in rare cases.
            }
        };
        if (Looper.myLooper() == Looper.getMainLooper()) task.run();
        else new Handler(Looper.getMainLooper()).post(task);
    }

    static boolean openBrowser(Context context, String url) {
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return false;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
