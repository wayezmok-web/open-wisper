package app.openwisper.mobile;

import android.webkit.WebView;

import java.lang.ref.WeakReference;

/** Sends small JavaScript events between the app WebView and the bubble WebView. */
final class BridgeHub {
    private static WeakReference<WebView> appView = new WeakReference<>(null);
    private static WeakReference<WebView> overlayView = new WeakReference<>(null);

    private BridgeHub() {}

    static void registerApp(WebView view) {
        appView = new WeakReference<>(view);
    }

    static void registerOverlay(WebView view) {
        overlayView = new WeakReference<>(view);
    }

    static void clearOverlay(WebView view) {
        if (overlayView.get() == view) overlayView = new WeakReference<>(null);
    }

    static void settingsChanged(WebView origin) {
        dispatch(appView.get(), origin, "window.dispatchEvent(new Event('openwisper:settings-changed'))");
        dispatch(overlayView.get(), origin, "window.dispatchEvent(new Event('openwisper:settings-changed'))");
    }

    static void historyChanged(WebView origin) {
        dispatch(appView.get(), origin, "window.dispatchEvent(new Event('openwisper:history'))");
        dispatch(overlayView.get(), origin, "window.dispatchEvent(new Event('openwisper:history'))");
    }

    private static void dispatch(WebView target, WebView origin, String script) {
        if (target == null || target == origin) return;
        target.post(() -> {
            try {
                target.evaluateJavascript(script, null);
            } catch (Exception ignored) {
                // The view may be gone.
            }
        });
    }
}
