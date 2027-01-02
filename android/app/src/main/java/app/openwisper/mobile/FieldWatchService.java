package app.openwisper.mobile;

import android.accessibilityservice.AccessibilityService;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Rect;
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
    private static final long[] CHECKS = new long[]{40, 120, 300, 700};
    private static final long INSERT_TIMEOUT_MS = 9000;
    private static final Pattern RICH_APPS = Pattern.compile(
        "note|docs|office|word|keep|evernote|notion|onenote|writer|editor|memo|journal",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern BROWSER_APPS = Pattern.compile(
        "chrome|chromium|googlequicksearchbox|google\\.android\\.apps\\.search|mozilla|firefox|opera|brave|edge|sbrowser|duckduckgo|yandex|\\.browser|browser2",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern EDITABLE_CLASSES = Pattern.compile(
        "EditText|AutoCompleteTextView|MultiAutoCompleteTextView|TextField|TextInput",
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
        return resultJson(inserted, copied, false, message);
    }

    static String resultJson(boolean inserted, boolean copied, boolean needsPermission, String message) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("inserted", inserted);
            out.put("copied", copied);
            out.put("needsPermission", needsPermission);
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

    /**
     * Decide whether the bubble should show. Like Wispr Flow, it shows only
     * while the on-screen keyboard is open over a text field. It stays hidden
     * when no text field has focus, over password or numeric fields, and
     * inside our own app.
     */
    private void evaluateNow() {
        if (!connected || instance != this) return;
        AccessibilityNodeInfo focus = focusedNode(true);
        boolean hasField = false;
        boolean blocked = false;
        if (focus != null) {
            AccessibilityNodeInfo usable = editable(focus, false);
            if (usable != null) {
                remember(usable);
                hasField = true;
            }
            blocked = isPrivateField(focus) || isNumeric(focus);
        }
        // The keyboard window is not always reported to the service, so the
        // focused text field itself decides visibility. This keeps the bubble
        // showing on phones where getWindows() hides the keyboard window.
        boolean show = hasField && !blocked && !isOwnAppActive();
        if (show != lastFocused || !lastAvailable) {
            lastFocused = show;
            lastAvailable = true;
            BubbleService.onFieldState(true, show);
        }
    }

    /** True while the phone keyboard window is on screen. */
    private boolean isKeyboardVisible() {
        try {
            List<AccessibilityWindowInfo> windows = getWindows();
            if (windows == null) return false;
            for (AccessibilityWindowInfo window : windows) {
                if (window == null) continue;
                if (window.getType() != AccessibilityWindowInfo.TYPE_INPUT_METHOD) continue;
                Rect bounds = new Rect();
                window.getBoundsInScreen(bounds);
                if (bounds.height() > 0) return true;
            }
        } catch (Exception ignored) {
            // Some phones hide the window list from accessibility services.
        }
        return false;
    }

    /** True when OpenWisper itself is the app in front. */
    private boolean isOwnAppActive() {
        try {
            // Prefer the application window package. getRootInActiveWindow can
            // return our overlay or the keyboard, which would hide the bubble.
            List<AccessibilityWindowInfo> windows = getWindows();
            if (windows != null) {
                for (AccessibilityWindowInfo window : windows) {
                    if (window == null) continue;
                    if (window.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) continue;
                    AccessibilityNodeInfo root = window.getRoot();
                    String pkg = root == null ? null : packageOf(root);
                    if (pkg != null && pkg.equals(getPackageName())) return true;
                }
            }
            AccessibilityNodeInfo root = getRootInActiveWindow();
            String pkg = root == null ? null : packageOf(root);
            return pkg != null && pkg.equals(getPackageName())
                && (windows == null || windows.isEmpty());
        } catch (Exception e) {
            return false;
        }
    }

    /** Phone and number fields are not for dictation, like Wispr Flow. */
    private boolean isNumeric(AccessibilityNodeInfo node) {
        try {
            int cls = node.getInputType() & InputType.TYPE_MASK_CLASS;
            return cls == InputType.TYPE_CLASS_NUMBER || cls == InputType.TYPE_CLASS_PHONE;
        } catch (Exception e) {
            return false;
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
            String pkg = packageOf(node);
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
            return resultJson(false, false, false, "There is no text to insert.");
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
        if (out[0] == null) {
            svc.copyToClipboard(value);
            return resultJson(false, true, false, "Copied. The text box did not answer in time. Tap the text box and try again.");
        }
        return out[0];
    }

    /** Insert a quick key, emoji or clipboard text, including a space or a new line. */
    static String quickInsertBlocking(String text) {
        final FieldWatchService svc = instance;
        if (svc == null || !connected) return null;
        final String value = text == null ? "" : text;
        if (value.isEmpty()) {
            return resultJson(false, false, false, "There is no text to insert.");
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
        if (out[0] == null) {
            svc.copyToClipboard(value);
            return resultJson(false, true, false, "Copied. The text box did not answer in time. Tap the text box and try again.");
        }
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
            try {
                if (node.isClickable()) node.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            } catch (Exception ignored) {
                // Click is only a helper.
            }
        }
        final boolean toEnd = !wasFocused;
        handler.postDelayed(() -> pasteInto(node, text, n, toEnd, done), wasFocused ? 0L : 280L);
    }

    private void retryLater(String text, int n, InsertDone done) {
        if (n < 2) {
            handler.postDelayed(() -> attempt(text, n + 1, done), 250L * (n + 1));
        } else {
            copyToClipboard(text);
            done.finish(resultJson(false, true, false, "Copied. No text box was found. Tap the text box, then try again."));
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
        boolean spacing = text != null && !text.isEmpty() && text.trim().isEmpty();
        if (!spacing && before != null && s > 0 && s <= before.length()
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
            String probe = probe(text);
            boolean spacing = text != null && !text.isEmpty() && text.trim().isEmpty();
            boolean landed = after != null && (
                (!probe.isEmpty() && after.contains(probe)
                    && (before == null || !before.contains(probe) || after.length() > before.length()))
                || (spacing && (before == null || after.length() > before.length()))
            );
            boolean shrank = before != null && after != null && after.length() < before.length();

            if (landed) {
                restoreClipboard(manager, readOk, previous);
                done.finish(resultJson(true, false, false, null));
            } else if (shrank) {
                restore(node, before);
                copyToClipboard(text);
                done.finish(resultJson(false, true, false, "Copied. This app changed the text box, so the text was not typed."));
            } else if (pasted && check < CHECKS.length - 1) {
                verify(node, text, before, s, piece, true, n, check + 1, manager, readOk, previous, done);
            } else if (pasted && (after == null || before == null)) {
                // Some editors hide their text. Trust the paste and never paste twice.
                restoreClipboard(manager, readOk, previous);
                done.finish(resultJson(true, false, false, null));
            } else if (trySetText(node, text, before, s, piece)) {
                restoreClipboard(manager, readOk, previous);
                done.finish(resultJson(true, false, false, null));
            } else if (!pasted && n < 2) {
                restoreClipboard(manager, readOk, previous);
                retryLater(text, n, done);
            } else {
                copyToClipboard(text);
                done.finish(resultJson(false, true, false, "Copied. This app did not take the text. Tap the text box, then paste it with a long press."));
            }
        }, CHECKS[check]);
    }

    private String probe(String text) {
        String trimmed = text == null ? "" : text.trim();
        return trimmed.length() > 24 ? trimmed.substring(0, 24) : trimmed;
    }

    /** True when we may safely put old + new text into the field. */
    private boolean canSetText(AccessibilityNodeInfo node, String before) {
        if (isPlainField(node)) return true;
        String pkg = packageOf(node);
        if (pkg == null) return before.isEmpty();
        if (RICH_APPS.matcher(pkg).find()) return false;
        // An empty field has no old text to lose.
        if (before.isEmpty()) return true;
        // Browser address bars, web search boxes and the Google search app: single line only.
        return BROWSER_APPS.matcher(pkg).find() && isSingleLine(node);
    }

    private boolean isSingleLine(AccessibilityNodeInfo node) {
        try {
            int type = node.getInputType();
            if (type != 0) {
                return (type & InputType.TYPE_TEXT_FLAG_MULTI_LINE) == 0;
            }
            return !node.isMultiLine();
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Put old + new text into the field when paste did not arrive. Used for
     * plain fields, empty fields and single-line browser or search fields.
     * The old text is always kept, checked and put back if the check fails.
     */
    private boolean trySetText(AccessibilityNodeInfo node, String text, String before, int s, String piece) {
        if (before == null) return false;
        if (!canSetText(node, before)) return false;
        refresh(node);
        String now = readText(node);
        if (now == null) return false;
        String probe = probe(text);
        boolean spacing = text != null && !text.isEmpty() && text.trim().isEmpty();
        if (!now.equals(before)) {
            // Something changed already (a late paste or the app). Do not overwrite it.
            if (spacing) return now.length() > before.length();
            return !probe.isEmpty() && now.contains(probe);
        }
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
        if (after == null) return true;
        if (!probe.isEmpty() && after.contains(probe) && after.length() >= before.length()) {
            return true;
        }
        if (spacing && after.length() >= before.length() && !after.equals(before)) {
            return true;
        }
        if (!after.equals(before)) restore(node, before);
        return false;
    }

    private void restore(AccessibilityNodeInfo node, String old) {
        if (old == null) return;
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

    private String packageOf(AccessibilityNodeInfo node) {
        try {
            CharSequence pkg = node.getPackageName();
            return pkg == null ? null : pkg.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private boolean isPlainField(AccessibilityNodeInfo node) {
        try {
            CharSequence cls = node.getClassName();
            String pkg = packageOf(node);
            if (cls == null || pkg == null) return false;
            String name = cls.toString();
            boolean plain = false;
            for (String allowed : PLAIN_CLASSES) {
                if (allowed.equals(name)) {
                    plain = true;
                    break;
                }
            }
            return plain && node.getChildCount() == 0 && !RICH_APPS.matcher(pkg).find();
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

    private boolean hasTextInputType(AccessibilityNodeInfo node) {
        try {
            int cls = node.getInputType() & InputType.TYPE_MASK_CLASS;
            return cls == InputType.TYPE_CLASS_TEXT
                || cls == InputType.TYPE_CLASS_NUMBER
                || cls == InputType.TYPE_CLASS_PHONE
                || cls == InputType.TYPE_CLASS_DATETIME;
        } catch (Exception e) {
            return false;
        }
    }

    /** Some browser and WebView fields do not say editable, so check the class and actions too. */
    private boolean looksEditable(AccessibilityNodeInfo node) {
        try {
            if (node.isEditable()) return true;
        } catch (Exception ignored) {
            // Check the class and actions below.
        }
        try {
            CharSequence cls = node.getClassName();
            if (cls != null && EDITABLE_CLASSES.matcher(cls.toString()).find()) return true;
        } catch (Exception ignored) {
            // Check the actions below.
        }
        try {
            if (!hasTextInputType(node)) return false;
            for (AccessibilityNodeInfo.AccessibilityAction action : node.getActionList()) {
                int id = action.getId();
                if (id == AccessibilityNodeInfo.ACTION_SET_TEXT
                    || id == AccessibilityNodeInfo.ACTION_PASTE) {
                    return true;
                }
            }
        } catch (Exception ignored) {
            // Not editable.
        }
        return false;
    }

    private AccessibilityNodeInfo editable(AccessibilityNodeInfo node, boolean allowPrivate) {
        if (node == null) return null;
        try {
            if (!node.isEnabled()) return null;
            if (!allowPrivate && isPrivateField(node)) return null;
            String pkg = packageOf(node);
            if (pkg != null && pkg.equals(getPackageName())) return null;
            if (!looksEditable(node)) return null;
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

    private AccessibilityNodeInfo findFocusedInTree(
        AccessibilityNodeInfo node, int depth, int[] budget, boolean allowPrivate
    ) {
        if (node == null || depth > 14 || budget[0] <= 0) return null;
        budget[0] -= 1;
        try {
            if (node.isFocused()) {
                AccessibilityNodeInfo found = editable(node, allowPrivate);
                if (found != null) return found;
            }
            int count = Math.min(node.getChildCount(), 40);
            for (int i = 0; i < count && budget[0] > 0; i++) {
                AccessibilityNodeInfo child = node.getChild(i);
                if (child == null) continue;
                AccessibilityNodeInfo found = findFocusedInTree(child, depth + 1, budget, allowPrivate);
                if (found != null) return found;
            }
        } catch (Exception ignored) {
            // Skip nodes that disappear while we read them.
        }
        return null;
    }

    /**
     * The editable field that has input focus in another app. Checks the input
     * focus first, then every app window, and finally looks for a focused
     * editable node inside each window. The keyboard and our bubble are skipped.
     */
    private AccessibilityNodeInfo focusedEditable() {
        return focusedNode(false);
    }

    /**
     * The input field that has focus in another app. Checks the input focus
     * first, then every app window, and finally looks for a focused editable
     * node inside each window. The keyboard and our bubble are skipped.
     */
    private AccessibilityNodeInfo focusedNode(boolean allowPrivate) {
        try {
            AccessibilityNodeInfo found = editable(findFocus(AccessibilityNodeInfo.FOCUS_INPUT), allowPrivate);
            if (found != null) return found;
        } catch (Exception ignored) {
            // Fall through to the window check.
        }
        // Some apps do not report FOCUS_INPUT; scan the active window tree too.
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root != null) {
                AccessibilityNodeInfo found = editable(root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT), allowPrivate);
                if (found != null) return found;
                found = findFocusedInTree(root, 0, new int[]{240}, allowPrivate);
                if (found != null) return found;
            }
        } catch (Exception ignored) {
            // Fall through to the window check.
        }
        try {
            List<AccessibilityWindowInfo> windows = getWindows();
            if (windows == null) return null;
            for (AccessibilityWindowInfo window : windows) {
                if (window == null) continue;
                int type = window.getType();
                if (type == AccessibilityWindowInfo.TYPE_INPUT_METHOD
                    || type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) {
                    continue;
                }
                AccessibilityNodeInfo root = window.getRoot();
                if (root == null) continue;
                String pkg = packageOf(root);
                if (pkg != null && pkg.equals(getPackageName())) continue;
                AccessibilityNodeInfo found = editable(
                    root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT), allowPrivate
                );
                if (found != null) return found;
            }
            for (AccessibilityWindowInfo window : windows) {
                if (window == null) continue;
                int type = window.getType();
                if (type == AccessibilityWindowInfo.TYPE_INPUT_METHOD
                    || type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) {
                    continue;
                }
                AccessibilityNodeInfo root = window.getRoot();
                if (root == null) continue;
                String pkg = packageOf(root);
                if (pkg != null && pkg.equals(getPackageName())) continue;
                AccessibilityNodeInfo found = findFocusedInTree(root, 0, new int[]{240}, allowPrivate);
                if (found != null) return found;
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
        AccessibilityNodeInfo checked = editable(saved, false);
        if (checked == null) return null;
        String pkg = packageOf(saved);
        if (pkg == null || targetPkg == null || !pkg.equals(targetPkg)) return null;
        return checked;
    }
}
