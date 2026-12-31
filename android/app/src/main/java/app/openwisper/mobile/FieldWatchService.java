package app.openwisper.mobile;

import android.accessibilityservice.AccessibilityService;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import org.json.JSONObject;

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Watches the screen for the text field that has input focus, shows or hides
 * the bubble, and types text into that field.
 *
 * The text insertion flow is adapted from Wispr by Deepu Gupta
 * (https://github.com/DeepuExplainsAi/ALWAYSWISPR), Apache-2.0.
 */
public class FieldWatchService extends AccessibilityService {
    private static final long DEBOUNCE_MS = 90;
    private static final long POLL_MS = 600;
    private static final long[] CHECKS = new long[]{160, 320, 650};
    private static final long INSERT_TIMEOUT_MS = 5000;
    private static final Pattern RICH_APPS = Pattern.compile(
        "note|docs|office|word|keep|evernote|notion|onenote|writer|editor|memo|journal",
        Pattern.CASE_INSENSITIVE
    );
    private static final String[] PLAIN_CLASSES = new String[]{
        "android.widget.EditText",
        "android.widget.AutoCompleteTextView",
        "android.widget.MultiAutoCompleteTextView"
    };

    private static volatile boolean connected = false;
    private static volatile boolean lastFocused = false;
    private static volatile boolean lastAvailable = false;
    private static volatile FieldWatchService instance = null;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable evaluateRun = this::evaluateNow;
    private final Runnable pollRun = new Runnable() {
        @Override
        public void run() {
            if (!connected) return;
            evaluateNow();
            handler.postDelayed(this, POLL_MS);
        }
    };

    private AccessibilityNodeInfo target;
    private String targetPkg;

    private interface InsertDone {
        void finish(String json);
    }

    static boolean isConnected() {
        return connected;
    }

    static boolean isFieldFocused() {
        return lastFocused;
    }

    static String resultJson(boolean inserted, boolean copied, String message) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("inserted", inserted);
            out.put("copied", copied);
            if (message != null && !message.isEmpty()) out.put("message", message);
        } catch (Exception ignored) {
            // These values cannot fail to be stored.
        }
        return out.toString();
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        connected = true;
        instance = this;
        handler.removeCallbacks(evaluateRun);
        handler.removeCallbacks(pollRun);
        evaluateNow();
        handler.postDelayed(pollRun, POLL_MS);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (!connected) return;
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
        lastAvailable = false;
        instance = null;
        target = null;
        targetPkg = null;
        handler.removeCallbacks(evaluateRun);
        handler.removeCallbacks(pollRun);
        BubbleService.onFieldState(false, false);
    }

    /** Check the focused text field now and tell the bubble to show or hide. */
    private void evaluateNow() {
        if (!connected || instance != this) return;
        AccessibilityNodeInfo node = focusedEditable();
        boolean focused = node != null;
        if (node != null) remember(node);
        if (focused != lastFocused || !lastAvailable) {
            lastFocused = focused;
            lastAvailable = true;
            BubbleService.onFieldState(true, focused);
        }
    }

    /** Remember the field the user is in when recording starts. */
    static void rememberTarget() {
        FieldWatchService svc = instance;
        if (svc == null || !connected) return;
        svc.handler.post(svc::rememberCurrent);
    }

    private void rememberCurrent() {
        AccessibilityNodeInfo node = focusedEditable();
        if (node != null) remember(node);
    }

    private void remember(AccessibilityNodeInfo node) {
        try {
            String pkg = node.getPackageName() == null ? null : node.getPackageName().toString();
            if (pkg == null || pkg.equals(getPackageName())) return;
            target = node;
            targetPkg = pkg;
        } catch (Exception ignored) {
            // The node may be gone.
        }
    }

    /**
     * Type text into the focused text box. Blocks the bridge thread until the
     * main thread finishes. Returns null when the accessibility service is off.
     */
    static String insertTextBlocking(String text) {
        final FieldWatchService svc = instance;
        if (svc == null || !connected) return null;
        final String value = text == null ? "" : text;
        if (value.trim().isEmpty()) {
            return resultJson(false, false, "There is no text to insert.");
        }
        final String[] out = new String[1];
        final CountDownLatch latch = new CountDownLatch(1);
        svc.handler.post(() -> svc.insertAsync(value, json -> {
            out[0] = json;
            latch.countDown();
        }));
        try {
            latch.await(INSERT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        if (out[0] == null) return null;
        return out[0];
    }

    private void insertAsync(String text, InsertDone done) {
        attempt(text, 0, done);
    }

    private void attempt(String text, int n, InsertDone done) {
        AccessibilityNodeInfo node = findTarget();
        if (node == null) {
            retryLater(text, n, done);
            return;
        }
        boolean wasFocused = false;
        try {
            wasFocused = node.isFocused();
        } catch (Exception ignored) {
            // Treat it as focused.
        }
        if (!wasFocused) {
            try {
                node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            } catch (Exception ignored) {
                // Paste can still work.
            }
        }
        final boolean toEnd = !wasFocused;
        handler.postDelayed(() -> pasteInto(node, text, n, toEnd, done), wasFocused ? 0L : 200L);
    }

    private void retryLater(String text, int n, InsertDone done) {
        if (n < 3) {
            handler.postDelayed(() -> attempt(text, n + 1, done), 250L * (n + 1));
        } else {
            copyToClipboard(text);
            done.finish(resultJson(false, true, "Copied. No text box was found. Tap the text box, then try again."));
        }
    }

    private void pasteInto(AccessibilityNodeInfo node, String text, int n, boolean toEnd, InsertDone done) {
        refresh(node);
        String before = readText(node);
        int[] sel = selection(node, before);
        int s = sel[0];
        int e = sel[1];
        if (before != null && (toEnd || s != e)) {
            s = toEnd ? before.length() : e;
            setCursor(node, s);
        }
        String pad = "";
        if (before != null && s > 0 && s <= before.length()
            && !Character.isWhitespace(before.charAt(s - 1))) {
            pad = " ";
        }
        String piece = pad + text;

        ClipboardManager manager = clipboardManager();
        boolean readOk = false;
        ClipData previous = null;
        if (manager != null) {
            try {
                if (manager.hasPrimaryClip()) previous = manager.getPrimaryClip();
                readOk = true;
            } catch (Exception ignored) {
                // Android 10+ may block reading the clipboard in the background.
            }
        }
        copyToClipboard(piece);
        boolean pasted = false;
        try {
            pasted = node.performAction(AccessibilityNodeInfo.ACTION_PASTE);
        } catch (Exception ignored) {
            // Fall through to the retry and fallback checks.
        }
        verify(node, text, before, s, piece, pasted, n, 0, manager, readOk, previous, done);
    }

    private void verify(
        AccessibilityNodeInfo node,
        String text,
        String before,
        int s,
        String piece,
        boolean pasted,
        int n,
        int check,
        ClipboardManager manager,
        boolean readOk,
        ClipData previous,
        InsertDone done
    ) {
        handler.postDelayed(() -> {
            refresh(node);
            String after = readText(node);
            String probe = text.trim();
            if (probe.length() > 24) probe = probe.substring(0, 24);
            boolean landed = after != null && !probe.isEmpty() && after.contains(probe)
                && (before == null || !before.contains(probe) || after.length() > before.length());
            boolean shrank = before != null && after != null && after.length() < before.length();

            if (landed) {
                restoreClipboard(manager, readOk, previous);
                done.finish(resultJson(true, false, null));
            } else if (shrank) {
                restore(node, before);
                copyToClipboard(text);
                done.finish(resultJson(false, true, "Copied. This app changed the text box, so the text was not typed."));
            } else if (pasted && check < CHECKS.length - 1) {
                verify(node, text, before, s, piece, true, n, check + 1, manager, readOk, previous, done);
            } else if (pasted && (after == null || before == null)) {
                // Some editors hide their text. Trust the paste and never paste twice.
                restoreClipboard(manager, readOk, previous);
                done.finish(resultJson(true, false, null));
            } else if (safeSetText(node, before, s, piece)) {
                restoreClipboard(manager, readOk, previous);
                done.finish(resultJson(true, false, null));
            } else if (!pasted && n < 3) {
                restoreClipboard(manager, readOk, previous);
                retryLater(text, n, done);
            } else {
                copyToClipboard(text);
                done.finish(resultJson(false, true, "Copied. This app blocked typing. Long-press the text box, then tap Paste."));
            }
        }, CHECKS[check]);
    }

    /** Last resort for plain fields only. The result always keeps every old character. */
    private boolean safeSetText(AccessibilityNodeInfo node, String before, int s, String piece) {
        if (before == null || !isPlainField(node)) return false;
        refresh(node);
        if (!before.equals(readText(node))) return false;
        int cut = Math.max(0, Math.min(before.length(), s));
        String next = before.substring(0, cut) + piece + before.substring(cut);
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, next);
        boolean changed;
        try {
            changed = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        } catch (Exception e) {
            return false;
        }
        if (!changed) return false;
        setCursor(node, cut + piece.length());
        refresh(node);
        String after = readText(node);
        if (after != null && after.length() < before.length()) {
            restore(node, before);
            return false;
        }
        return true;
    }

    private void restore(AccessibilityNodeInfo node, String old) {
        if (old == null || old.isEmpty() || !isPlainField(node)) return;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, old);
        try {
            node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        } catch (Exception ignored) {
            // Nothing more can be done.
        }
    }

    private void setCursor(AccessibilityNodeInfo node, int position) {
        Bundle args = new Bundle();
        args.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, position);
        args.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, position);
        try {
            node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, args);
        } catch (Exception ignored) {
            // The cursor stays where it is.
        }
    }

    private boolean isPlainField(AccessibilityNodeInfo node) {
        try {
            CharSequence cls = node.getClassName();
            CharSequence pkg = node.getPackageName();
            if (cls == null || pkg == null) return false;
            String name = cls.toString();
            boolean plain = false;
            for (String allowed : PLAIN_CLASSES) {
                if (allowed.equals(name)) {
                    plain = true;
                    break;
                }
            }
            return plain && node.getChildCount() == 0 && !RICH_APPS.matcher(pkg.toString()).find();
        } catch (Exception e) {
            return false;
        }
    }

    /** Text in the box; "" if it shows only its hint; null if the app hides it. */
    private String readText(AccessibilityNodeInfo node) {
        try {
            if (Build.VERSION.SDK_INT >= 26 && node.isShowingHintText()) return "";
            CharSequence text = node.getText();
            if (text == null) return null;
            String value = text.toString();
            if (Build.VERSION.SDK_INT >= 26) {
                CharSequence hint = node.getHintText();
                if (hint != null && value.equals(hint.toString())) return "";
            }
            return value;
        } catch (Exception e) {
            return null;
        }
    }

    private int[] selection(AccessibilityNodeInfo node, String current) {
        int len = current == null ? 0 : current.length();
        int s;
        int e;
        try {
            s = node.getTextSelectionStart();
            e = node.getTextSelectionEnd();
        } catch (Exception ex) {
            s = len;
            e = len;
        }
        if (s < 0 || s > len) s = len;
        if (e < s || e > len) e = s;
        return new int[]{s, e};
    }

    private void refresh(AccessibilityNodeInfo node) {
        try {
            node.refresh();
        } catch (Exception ignored) {
            // The node may be gone.
        }
    }

    private ClipboardManager clipboardManager() {
        try {
            return (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        } catch (Exception e) {
            return null;
        }
    }

    private void copyToClipboard(String text) {
        OpenWisperBridge.copyToClipboard(getApplicationContext(), text);
    }

    /** Put the clipboard back after a successful paste, so dictation is not left on it. */
    private void restoreClipboard(ClipboardManager manager, boolean readOk, ClipData previous) {
        if (manager == null || !readOk) return;
        try {
            if (previous != null) manager.setPrimaryClip(previous);
            else if (Build.VERSION.SDK_INT >= 28) manager.clearPrimaryClip();
        } catch (Exception ignored) {
            // The clipboard may be locked by the system.
        }
    }

    private AccessibilityNodeInfo editable(AccessibilityNodeInfo node) {
        if (node == null) return null;
        try {
            if (!node.isEditable() || !node.isEnabled()) return null;
            if (isPrivateField(node)) return null;
            CharSequence pkg = node.getPackageName();
            if (pkg == null || pkg.toString().equals(getPackageName())) return null;
            return node;
        } catch (Exception e) {
            return null;
        }
    }

    /** Keep the bubble away from password fields. */
    private boolean isPrivateField(AccessibilityNodeInfo node) {
        try {
            if (node.isPassword()) return true;
            int type = node.getInputType();
            int variation = type & InputType.TYPE_MASK_VARIATION;
            return variation == InputType.TYPE_TEXT_VARIATION_PASSWORD
                || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
                || variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * The editable field that has input focus in another app. Checks the input
     * focus first, then every app window, so the keyboard or our bubble does not
     * hide it.
     */
    private AccessibilityNodeInfo focusedEditable() {
        try {
            AccessibilityNodeInfo direct = findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            AccessibilityNodeInfo found = editable(direct);
            if (found != null) return found;
        } catch (Exception ignored) {
            // Fall through to the window check.
        }
        try {
            List<AccessibilityWindowInfo> windows = getWindows();
            if (windows != null) {
                for (AccessibilityWindowInfo window : windows) {
                    if (window == null) continue;
                    int type = window.getType();
                    if (type == AccessibilityWindowInfo.TYPE_INPUT_METHOD
                        || type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) {
                        continue;
                    }
                    AccessibilityNodeInfo root = window.getRoot();
                    if (root == null) continue;
                    AccessibilityNodeInfo focus = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
                    AccessibilityNodeInfo found = editable(focus);
                    if (found != null) return found;
                }
            }
        } catch (Exception ignored) {
            // Some phones hide the window list from accessibility services.
        }
        return null;
    }

    /** The focused box now, or the one remembered when recording started if it is still alive. */
    private AccessibilityNodeInfo findTarget() {
        AccessibilityNodeInfo focused = focusedEditable();
        if (focused != null) {
            remember(focused);
            return focused;
        }
        AccessibilityNodeInfo saved = target;
        if (saved == null) return null;
        boolean alive = false;
        try {
            alive = saved.refresh();
        } catch (Exception ignored) {
            // Node is gone.
        }
        if (!alive) return null;
        AccessibilityNodeInfo checked = editable(saved);
        if (checked == null) return null;
        try {
            CharSequence pkg = saved.getPackageName();
            if (pkg == null || targetPkg == null || !pkg.toString().equals(targetPkg)) return null;
        } catch (Exception e) {
            return null;
        }
        return checked;
    }
}
