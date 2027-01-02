package app.openwisper.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;

/** Keeps a small transparent WebView on top of other apps as the floating bubble. */
public class BubbleService extends Service {
    private static final String CHANNEL_ID = "openwisper_bubble";
    private static final int NOTIFICATION_ID = 4201;
    private static final String BASE_URL = "https://appassets.androidplatform.net/";

    private static final int BAR_WIDTH_DP = 376;
    private static final int BAR_HEIGHT_DP = 88;
    private static final int REVIEW_WIDTH_DP = 392;
    private static final int REVIEW_HEIGHT_DP = 216;
    private static final int SETTINGS_WIDTH_DP = 372;
    private static final int SETTINGS_HEIGHT_DP = 404;

    private static volatile boolean running = false;
    private static volatile BubbleService instance = null;

    private WindowManager windowManager;
    private WebView webView;
    private WindowManager.LayoutParams params;
    private WebViewAssetLoader assetLoader;
    private Handler mainHandler;

    private String currentView = "bubble";
    private int bubbleLeftDp = -1;
    private int bubbleTopDp = -1;
    private int bubbleSizeDp = 52;
    private float outlineRadiusPx = 0f;
    private float density = 1f;
    private int screenWidthDp = 360;
    private int screenHeightDp = 640;
    private boolean fieldWatchAvailable = false;
    private boolean fieldFocused = false;
    private String currentPhase = "idle";
    private boolean overlayAttached = false;
    private final Object moveLock = new Object();
    private float pendingMoveX = 0f;
    private float pendingMoveY = 0f;
    private boolean moveQueued = false;
    private float dragRemainderX = 0f;
    private float dragRemainderY = 0f;

    static boolean isRunning() {
        return running;
    }

    /** Called by FieldWatchService when the focused text field opens or closes. */
    static void onFieldState(boolean available, boolean focused) {
        BubbleService service = instance;
        if (service == null || service.mainHandler == null) return;
        service.mainHandler.post(() -> {
            boolean changed = service.fieldWatchAvailable != available || service.fieldFocused != focused;
            service.fieldWatchAvailable = available;
            service.fieldFocused = focused;
            if (changed) service.applyBubbleVisibility();
        });
    }

    static void onExternalSettingsChange() {
        BubbleService service = instance;
        if (service != null) service.applySettingsChange();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        mainHandler = new Handler(Looper.getMainLooper());
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        density = getResources().getDisplayMetrics().density;
        fieldWatchAvailable = FieldWatchService.isConnected();
        fieldFocused = FieldWatchService.isFieldFocused();
        createNotificationChannel();

        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            try {
                startForeground(NOTIFICATION_ID, notification);
            } catch (Exception ignored) {
                stopSelf();
                return;
            }
        }
        running = true;
        BridgeHub.settingsChanged(null);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!OverlayStore.bubbleEnabled(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (webView == null) {
            mainHandler.post(this::createOverlay);
        }
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        if (OverlayStore.bubbleEnabled(this) && !running) {
            try {
                startForegroundService(new Intent(this, BubbleService.class));
            } catch (Exception ignored) {
                // The bubble starts again when the app opens.
            }
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        NativeRecorder.cancel();
        if (bubbleLeftDp >= 0 && bubbleTopDp >= 0) {
            OverlayStore.saveBubblePosition(this, bubbleLeftDp, bubbleTopDp);
        }
        running = false;
        instance = null;
        if (webView != null) {
            WebView view = webView;
            webView = null;
            BridgeHub.clearOverlay(view);
            if (overlayAttached) {
                try {
                    windowManager.removeView(view);
                } catch (Exception ignored) {
                    // The view may already be removed.
                }
            }
            overlayAttached = false;
            try {
                view.destroy();
            } catch (Exception ignored) {
                // The WebView may already be destroyed.
            }
        }
        BridgeHub.settingsChanged(null);
        super.onDestroy();
    }

    private void createNotificationChannel() {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager != null && manager.getNotificationChannel(CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Floating bubble",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Keeps the OpenWisper bubble on top of other apps.");
            manager.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        return new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_bubble)
            .setContentTitle("OpenWisper bubble is on")
            .setContentText("Tap to talk. Drag to move. Tap the gear for settings.")
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .build();
    }

    private void createOverlay() {
        if (webView != null) return;
        updateScreenSize();
        bubbleSizeDp = OverlayStore.bubbleSize(this);

        assetLoader = new WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/", this::serveAsset)
            .build();

        WebView view = new WebView(this);
        view.setBackgroundColor(Color.TRANSPARENT);
        // A software layer keeps the WebView transparent. Some phones paint a
        // black box behind a hardware WebView inside an overlay window.
        view.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        // Clip the whole window to its rounded shape so no square can show.
        view.setClipToOutline(true);
        view.setOutlineProvider(new ViewOutlineProvider() {
            @Override
            public void getOutline(View v, Outline outline) {
                int width = v.getWidth();
                int height = v.getHeight();
                if (width <= 0 || height <= 0) {
                    outline.setEmpty();
                    return;
                }
                outline.setRoundRect(0, 0, width, height, outlineRadiusPx);
            }
        });
        view.setVerticalScrollBarEnabled(false);
        view.setHorizontalScrollBarEnabled(false);
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setDomStorageEnabled(true);
        view.getSettings().setDatabaseEnabled(true);
        view.getSettings().setMediaPlaybackRequiresUserGesture(false);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);

        view.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return true;
            }
        });

        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                boolean wantsAudio = false;
                for (String resource : request.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                        wantsAudio = true;
                        break;
                    }
                }
                if (wantsAudio
                    && checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    request.deny();
                }
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                return true;
            }
        });

        BubbleBridge bridge = new BubbleBridge();
        view.addJavascriptInterface(bridge, "localflowAndroid");

        outlineRadiusPx = outlineRadiusForShape(bubbleShapeName(), bubbleSizeDp);
        params = new WindowManager.LayoutParams(
            dpToPx(bubbleSizeDp),
            dpToPx(bubbleSizeDp),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.START;
        params.alpha = OverlayStore.bubbleOpacity(this);

        bubbleLeftDp = OverlayStore.savedBubbleX(this, defaultBubbleLeft());
        bubbleTopDp = OverlayStore.savedBubbleY(this, defaultBubbleTop());
        clampBubblePosition();
        params.x = dpToPx(bubbleLeftDp);
        params.y = dpToPx(bubbleTopDp);

        webView = view;
        BridgeHub.registerOverlay(view);
        try {
            windowManager.addView(view, params);
            overlayAttached = true;
        } catch (Exception e) {
            webView = null;
            BridgeHub.clearOverlay(view);
            try {
                view.destroy();
            } catch (Exception ignored) {
                // The WebView may already be destroyed.
            }
            stopSelf();
            return;
        }
        view.loadUrl(BASE_URL + "overlay.html");
        applyBubbleVisibility();
    }

    private WebResourceResponse serveAsset(String path) {
        String clean = path == null ? "" : path;
        if (clean.startsWith("/")) clean = clean.substring(1);
        if (clean.isEmpty()) clean = "overlay.html";
        if (clean.contains("..")) return notFound();
        try {
            InputStream stream = getAssets().open("public/" + clean);
            String mime = mimeTypeFor(clean);
            String encoding = null;
            if (mime.startsWith("text/")
                || mime.equals("application/javascript")
                || mime.equals("application/json")
                || mime.equals("image/svg+xml")) {
                encoding = "utf-8";
            }
            return new WebResourceResponse(mime, encoding, stream);
        } catch (IOException e) {
            return notFound();
        }
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            new HashMap<String, String>(),
            new ByteArrayInputStream(new byte[0])
        );
    }

    private static String mimeTypeFor(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".wasm")) return "application/wasm";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }

    private String bubbleShapeName() {
        return OverlayStore.bubbleShape(this);
    }

    private float outlineRadiusForShape(String shape, int sizeDp) {
        if ("circle".equals(shape)) return dpToPx(sizeDp) / 2f;
        if ("square".equals(shape)) return dpToPx(8);
        return dpToPx(sizeDp) * 0.28f;
    }

    private int dpToPx(int dp) {
        return Math.round(dp * density);
    }

    private void updateScreenSize() {
        if (Build.VERSION.SDK_INT >= 30) {
            Rect bounds = windowManager.getCurrentWindowMetrics().getBounds();
            screenWidthDp = Math.round(bounds.width() / density);
            screenHeightDp = Math.round(bounds.height() / density);
        } else {
            DisplayMetrics metrics = new DisplayMetrics();
            windowManager.getDefaultDisplay().getRealMetrics(metrics);
            screenWidthDp = Math.round(metrics.widthPixels / density);
            screenHeightDp = Math.round(metrics.heightPixels / density);
        }
    }

    private int defaultBubbleLeft() {
        int size = bubbleSizeDp;
        return Math.max(0, screenWidthDp - size - 8);
    }

    private int defaultBubbleTop() {
        int size = bubbleSizeDp;
        return Math.max(0, screenHeightDp - size - 96);
    }

    private void clampBubblePosition() {
        int size = bubbleSizeDp;
        int maxX = Math.max(0, screenWidthDp - size);
        int maxY = Math.max(0, screenHeightDp - size);
        bubbleLeftDp = Math.max(0, Math.min(maxX, bubbleLeftDp));
        bubbleTopDp = Math.max(0, Math.min(maxY, bubbleTopDp));
    }

    private void applyView(String view, String phase) {
        if (webView == null || params == null) return;
        updateScreenSize();
        int previousWidth = params.width;
        int previousHeight = params.height;
        int previousX = params.x;
        int previousY = params.y;
        int previousFlags = params.flags;
        float previousAlpha = params.alpha;
        float previousOutline = outlineRadiusPx;
        String target = view == null ? "bubble" : view;
        if ("bubble".equals(phase)) target = "bubble";
        currentView = target;
        currentPhase = phase == null ? "idle" : phase;

        int widthDp;
        int heightDp;
        boolean focusable;
        int xDp;
        int yDp;

        if ("bubble".equals(target)) {
            bubbleSizeDp = OverlayStore.bubbleSize(this);
            clampBubblePosition();
            widthDp = bubbleSizeDp;
            heightDp = bubbleSizeDp;
            focusable = false;
            xDp = bubbleLeftDp;
            yDp = bubbleTopDp;
            outlineRadiusPx = outlineRadiusForShape(OverlayStore.bubbleShape(this), bubbleSizeDp);
        } else {
            int targetWidth;
            int targetHeight;
            if ("settings".equals(target)) {
                targetWidth = SETTINGS_WIDTH_DP;
                targetHeight = SETTINGS_HEIGHT_DP;
            } else if ("review".equals(target)) {
                targetWidth = REVIEW_WIDTH_DP;
                targetHeight = REVIEW_HEIGHT_DP;
            } else {
                targetWidth = BAR_WIDTH_DP;
                targetHeight = BAR_HEIGHT_DP;
            }
            widthDp = Math.min(targetWidth, Math.max(200, screenWidthDp - 16));
            heightDp = Math.min(targetHeight, Math.max(88, screenHeightDp - 16));
            focusable = !"bar".equals(target);
            // Keep the top-right corner of the panel at the bubble's top-right corner.
            int bubbleWindow = bubbleSizeDp;
            outlineRadiusPx = dpToPx(22);
            xDp = bubbleLeftDp + bubbleWindow - widthDp;
            yDp = bubbleTopDp;
            xDp = Math.max(8, Math.min(screenWidthDp - widthDp - 8, xDp));
            yDp = Math.max(8, Math.min(screenHeightDp - heightDp - 8, yDp));
        }

        params.width = dpToPx(widthDp);
        params.height = dpToPx(heightDp);
        params.x = dpToPx(xDp);
        params.y = dpToPx(yDp);
        // The opacity setting changes the real window alpha of the bubble.
        params.alpha = "bubble".equals(target) ? OverlayStore.bubbleOpacity(this) : 1f;
        int flags = WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN;
        if (!focusable) flags |= WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        params.flags = flags;
        if (focusable) {
            params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        } else {
            params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_STATE_UNSPECIFIED;
        }
        applyBubbleVisibility();
        if (overlayAttached) {
            boolean layoutChanged =
                previousWidth != params.width
                    || previousHeight != params.height
                    || previousX != params.x
                    || previousY != params.y
                    || previousAlpha != params.alpha;
            if (layoutChanged) {
                try {
                    windowManager.updateViewLayout(webView, params);
                } catch (Exception ignored) {
                    // The view may be gone.
                }
            }
            if (Math.abs(previousOutline - outlineRadiusPx) > 0.5f) {
                webView.invalidateOutline();
            }
            if (previousFlags != params.flags) {
                if (focusable) {
                    webView.requestFocus();
                } else {
                    webView.clearFocus();
                }
            }
        }
    }

    /**
     * Show the bubble only while the keyboard is open over a text field
     * (or while recording or a panel is open). Text field detection must be
     * on. Without it, the bubble stays hidden and cannot type into fields.
     */
    private boolean shouldShowOverlay() {
        if ("bubble".equals(currentView)) {
            boolean idle = currentPhase == null || "idle".equals(currentPhase);
            if (idle) {
                // Show the bubble even when text field detection is off, so the
                // user can still record and copy. When detection is on, show it
                // only while a text field has focus.
                if (!fieldWatchAvailable) return true;
                return fieldFocused;
            }
        }
        return true;
    }

    private void applyBubbleVisibility() {
        if (webView == null || params == null) return;
        boolean show = shouldShowOverlay();
        if (!show) {
            if (overlayAttached) {
                try {
                    windowManager.removeView(webView);
                } catch (Exception ignored) {
                    // The view may already be removed.
                }
                overlayAttached = false;
            }
            return;
        }
        if (!overlayAttached) {
            try {
                windowManager.addView(webView, params);
                overlayAttached = true;
            } catch (Exception ignored) {
                // The overlay may not be ready yet.
            }
        }
    }

    /** Queue a drag step from the page. Many steps share one main-thread move. */
    private void queueBubbleMove(float dx, float dy) {
        if (dx == 0f && dy == 0f) return;
        synchronized (moveLock) {
            pendingMoveX += dx;
            pendingMoveY += dy;
            if (moveQueued) return;
            moveQueued = true;
        }
        mainHandler.post(this::flushBubbleMove);
    }

    private void flushBubbleMove() {
        float dx;
        float dy;
        synchronized (moveLock) {
            dx = pendingMoveX;
            dy = pendingMoveY;
            pendingMoveX = 0f;
            pendingMoveY = 0f;
            moveQueued = false;
        }
        if (webView == null || params == null || !overlayAttached) return;
        if (!"bubble".equals(currentView)) return;
        // Keep the leftover part of a step, so small moves add up instead of rounding away.
        float totalX = dx + dragRemainderX;
        float totalY = dy + dragRemainderY;
        int stepX = Math.round(totalX);
        int stepY = Math.round(totalY);
        dragRemainderX = totalX - stepX;
        dragRemainderY = totalY - stepY;
        if (stepX == 0 && stepY == 0) return;
        bubbleLeftDp += stepX;
        bubbleTopDp += stepY;
        clampBubblePosition();
        params.x = dpToPx(bubbleLeftDp);
        params.y = dpToPx(bubbleTopDp);
        try {
            windowManager.updateViewLayout(webView, params);
        } catch (Exception ignored) {
            // The view may be gone.
        }
    }

    /** Save the bubble place once when the finger lifts. */
    private void endBubbleDrag() {
        flushBubbleMove();
        dragRemainderX = 0f;
        dragRemainderY = 0f;
        if (bubbleLeftDp >= 0 && bubbleTopDp >= 0) {
            OverlayStore.saveBubblePosition(this, bubbleLeftDp, bubbleTopDp);
        }
    }

    private void applySettingsChange() {
        mainHandler.post(() -> {
            if (webView == null || params == null) return;
            if ("bubble".equals(currentView)) {
                applyView("bubble", "idle");
            } else {
                bubbleSizeDp = OverlayStore.bubbleSize(this);
                outlineRadiusPx = outlineRadiusForShape(OverlayStore.bubbleShape(this), bubbleSizeDp);
            }
        });
    }

    /** Methods exposed to the bubble WebView page as window.localflowAndroid. */
    public class BubbleBridge {
        @JavascriptInterface
        public String getSettings() {
            return OverlayStore.settingsJson(BubbleService.this).toString();
        }

        @JavascriptInterface
        public String setSettings(String patchJson) {
            JSONObject next = OverlayStore.applySettings(BubbleService.this, patchJson);
            applySettingsChange();
            BridgeHub.settingsChanged(webView);
            return next.toString();
        }

        @JavascriptInterface
        public String getHistory() {
            return OverlayStore.history(BubbleService.this).toString();
        }

        @JavascriptInterface
        public String addHistory(String text) {
            JSONObject item = OverlayStore.addHistory(BubbleService.this, text);
            BridgeHub.historyChanged(webView);
            BridgeHub.settingsChanged(webView);
            return item == null ? "" : item.toString();
        }

        @JavascriptInterface
        public boolean updateHistory(String id, String text) {
            boolean changed = OverlayStore.updateHistory(BubbleService.this, id, text);
            if (changed) BridgeHub.historyChanged(webView);
            return changed;
        }

        @JavascriptInterface
        public boolean clearHistory() {
            boolean cleared = OverlayStore.clearHistory(BubbleService.this);
            BridgeHub.historyChanged(webView);
            BridgeHub.settingsChanged(webView);
            return cleared;
        }

        @JavascriptInterface
        public boolean copyText(String text) {
            OpenWisperBridge.copyToClipboard(getApplicationContext(), text);
            return true;
        }

        /** Type the text into the focused text box of the app behind the bubble. */
        @JavascriptInterface
        public String insertText(String text) {
            String result = FieldWatchService.insertTextBlocking(text);
            if (result != null) return result;
            OpenWisperBridge.copyToClipboard(getApplicationContext(), text);
            return FieldWatchService.resultJson(
                false,
                true,
                true,
                "Copied. Text field detection is off. Tap Turn on text field detection and allow it, then try again."
            );
        }

        /** Insert a quick key, emoji or clipboard text into the focused text box. */
        @JavascriptInterface
        public String quickInsert(String text) {
            String result = FieldWatchService.quickInsertBlocking(text);
            if (result != null) return result;
            OpenWisperBridge.copyToClipboard(getApplicationContext(), text);
            return FieldWatchService.resultJson(
                false,
                true,
                true,
                "Copied. Text field detection is off. Tap Turn on text field detection and allow it, then try again."
            );
        }

        @JavascriptInterface
        public boolean openUrl(String url) {
            return OpenWisperBridge.openBrowser(BubbleService.this, url);
        }

        @JavascriptInterface
        public boolean openUpdate(String url) {
            if (url == null || !url.startsWith("https://github.com/wayezmok-web/open-wisper/")) {
                url = "https://github.com/wayezmok-web/open-wisper/releases/latest";
            }
            return OpenWisperBridge.openBrowser(BubbleService.this, url);
        }

        @JavascriptInterface
        public boolean requestMicPermission() {
            return checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public boolean isFieldWatcherEnabled() {
            return FieldWatchService.isConnected();
        }

        @JavascriptInterface
        public boolean openFieldWatcherSettings() {
            return OpenWisperBridge.openAccessibilitySettings(BubbleService.this);
        }

        @JavascriptInterface
        public boolean canInstallUpdates() {
            return AutoUpdater.canInstall(BubbleService.this);
        }

        @JavascriptInterface
        public boolean openInstallPermissionSettings() {
            return AutoUpdater.openInstallPermissionSettings(BubbleService.this);
        }

        @JavascriptInterface
        public String getInstalledVersion() {
            return AutoUpdater.installedVersion(BubbleService.this).toString();
        }

        @JavascriptInterface
        public String installUpdate(String assetUrl, String version) {
            return AutoUpdater.startInstall(BubbleService.this, assetUrl, version).toString();
        }

        @JavascriptInterface
        public String getUpdateState() {
            return AutoUpdater.getUpdateState().toString();
        }

        @JavascriptInterface
        public void promptInstallPermission() {
            AutoUpdater.promptInstallPermission(BubbleService.this);
        }

        @JavascriptInterface
        public void phase(String phase, String view) {
            mainHandler.post(() -> applyView(view, phase));
        }

        @JavascriptInterface
        public void moveBubble(float dx, float dy) {
            queueBubbleMove(dx, dy);
        }

        @JavascriptInterface
        public void endBubbleDrag() {
            mainHandler.post(BubbleService.this::endBubbleDrag);
        }

        @JavascriptInterface
        public void ready() {
            mainHandler.post(() -> applyView("bubble", "idle"));
        }

        @JavascriptInterface
        public String startNativeRecording() {
            FieldWatchService.rememberTarget();
            return NativeRecorder.startResult(BubbleService.this);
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
            return Speech.speak(BubbleService.this, payloadJson);
        }

        @JavascriptInterface
        public void stopSpeaking() {
            Speech.stop();
        }

        @JavascriptInterface
        public void turnOff() {
            mainHandler.post(() -> {
                OverlayStore.setBubbleEnabled(BubbleService.this, false);
                NativeRecorder.cancel();
                MainActivity.closeIfOpen();
                stopSelf();
            });
        }

        @JavascriptInterface
        public boolean dismiss() {
            return true;
        }
    }
}
