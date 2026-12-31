package app.openwisper.mobile;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.graphics.Rect;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import java.util.List;

/**
 * Watches the screen for an open text field and tells BubbleService when to
 * show or hide the floating bubble. The bubble disappears completely when no
 * text field (and no keyboard) is open.
 */
public class FieldWatchService extends AccessibilityService {
    private static final long DEBOUNCE_MS = 120;
    private static volatile boolean connected = false;
    private static volatile boolean lastFocused = false;
    private static volatile FieldWatchService instance = null;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable evaluateRun = this::evaluateNow;

    static boolean isConnected() {
        return connected;
    }

    static boolean isFieldFocused() {
        return lastFocused;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        connected = true;
        instance = this;
        evaluateNow();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        handler.removeCallbacks(evaluateRun);
        handler.postDelayed(evaluateRun, DEBOUNCE_MS);
    }

    @Override
    public void onInterrupt() {
        // Nothing to interrupt.
    }

    @Override
    public void onDestroy() {
        disconnect();
        super.onDestroy();
    }

    @Override
    public boolean onUnbind(Intent intent) {
        disconnect();
        return super.onUnbind(intent);
    }

    private void disconnect() {
        connected = false;
        lastFocused = false;
        instance = null;
        handler.removeCallbacks(evaluateRun);
        BubbleService.onFieldState(false, false);
    }

    private void evaluateNow() {
        if (!connected) return;
        lastFocused = hasTextField();
        BubbleService.onFieldState(true, lastFocused);
    }

    private boolean hasTextField() {
        AccessibilityNodeInfo focus = null;
        try {
            focus = findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            if (focus != null && focus.isEditable() && !isPrivateField(focus)) {
                return true;
            }
        } catch (Exception ignored) {
            // Fall through to the keyboard window check.
        }

        try {
            List<AccessibilityWindowInfo> windows = getWindows();
            if (windows != null) {
                for (AccessibilityWindowInfo window : windows) {
                    if (window != null && window.getType() == AccessibilityWindowInfo.TYPE_INPUT_METHOD) {
                        Rect bounds = new Rect();
                        window.getBoundsInScreen(bounds);
                        if (bounds.height() > 0) return true;
                    }
                }
            }
        } catch (Exception ignored) {
            // Some phones hide the window list from accessibility services.
        }
        return false;
    }

    /** Keep the bubble away from password fields. */
    private boolean isPrivateField(AccessibilityNodeInfo node) {
        int type = node.getInputType();
        int variation = type & InputType.TYPE_MASK_VARIATION;
        return variation == InputType.TYPE_TEXT_VARIATION_PASSWORD
            || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
            || variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD;
    }
}
