package app.openwisper.mobile;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.UUID;

/** Shared settings and clipboard history for the app WebView and the bubble WebView. */
final class OverlayStore {
    private static final String PREFS = "openwisper_store";
    private static final String KEY_BUBBLE_SIZE = "bubble_size";
    private static final String KEY_BUBBLE_OPACITY = "bubble_opacity";
    private static final String KEY_AUTO_UPDATE = "auto_update";
    private static final String KEY_GROQ_KEY = "groq_api_key";
    private static final String KEY_LANGUAGE = "language";
    private static final String KEY_MODE = "mode";
    private static final String KEY_TARGET_LANGUAGE = "target_language";
    private static final String KEY_HINDI_SCRIPT = "hindi_script";
    private static final String KEY_SPELLINGS = "spellings";
    private static final String KEY_SPEECH_MODEL = "speech_model";
    private static final String KEY_TEXT_MODEL = "text_model";
    private static final String KEY_CHAT_MODEL = "chat_model";
    private static final String KEY_BUBBLE_X = "bubble_x";
    private static final String KEY_BUBBLE_Y = "bubble_y";
    private static final String KEY_BUBBLE_ENABLED = "bubble_enabled";
    private static final String KEY_HISTORY = "history";
    private static final int HISTORY_LIMIT = 500;

    static final int DEFAULT_BUBBLE_SIZE = 52;
    static final float DEFAULT_BUBBLE_OPACITY = 0.92f;

    private OverlayStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static int bubbleSize(Context context) {
        int value = prefs(context).getInt(KEY_BUBBLE_SIZE, DEFAULT_BUBBLE_SIZE);
        return Math.max(44, Math.min(72, value));
    }

    static float bubbleOpacity(Context context) {
        float value = prefs(context).getFloat(KEY_BUBBLE_OPACITY, DEFAULT_BUBBLE_OPACITY);
        return Math.max(0.4f, Math.min(1f, value));
    }

    static boolean autoUpdate(Context context) {
        return prefs(context).getBoolean(KEY_AUTO_UPDATE, true);
    }

    static String groqApiKey(Context context) {
        return prefs(context).getString(KEY_GROQ_KEY, "");
    }

    static String language(Context context) {
        String value = prefs(context).getString(KEY_LANGUAGE, "");
        return value != null && value.matches("[a-z]{2,3}") ? value : "";
    }

    static String mode(Context context) {
        String value = prefs(context).getString(KEY_MODE, "polish");
        if ("write".equals(value) || "translate".equals(value) || "polish".equals(value)) return value;
        return "polish";
    }

    static String targetLanguage(Context context) {
        String value = prefs(context).getString(KEY_TARGET_LANGUAGE, "en");
        return value != null && value.matches("[a-z]{2,3}|hinglish") ? value : "en";
    }

    static boolean hindiScript(Context context) {
        return prefs(context).getBoolean(KEY_HINDI_SCRIPT, false);
    }

    static String spellings(Context context) {
        String value = prefs(context).getString(KEY_SPELLINGS, "");
        if (value == null) return "";
        return value.length() > 4000 ? value.substring(0, 4000) : value;
    }

    static String speechModel(Context context) {
        String value = prefs(context).getString(KEY_SPEECH_MODEL, "whisper-large-v3");
        if ("whisper-large-v3".equals(value) || "whisper-large-v3-turbo".equals(value)) return value;
        return "whisper-large-v3";
    }

    static String textModel(Context context) {
        String value = prefs(context).getString(KEY_TEXT_MODEL, "qwen/qwen3.8-27b");
        return value != null && value.matches("[A-Za-z0-9][A-Za-z0-9._/-]{1,79}") ? value : "qwen/qwen3.8-27b";
    }

    static String chatModel(Context context) {
        String value = prefs(context).getString(KEY_CHAT_MODEL, "qwen/qwen3.8-27b");
        return value != null && value.matches("[A-Za-z0-9][A-Za-z0-9._/-]{1,79}") ? value : "qwen/qwen3.8-27b";
    }

    static JSONObject settingsJson(Context context) {
        JSONObject out = new JSONObject();
        try {
            out.put("bubbleSize", bubbleSize(context));
            out.put("bubbleOpacity", (double) bubbleOpacity(context));
            out.put("autoUpdate", autoUpdate(context));
            out.put("groqApiKey", groqApiKey(context));
            out.put("language", language(context));
            out.put("mode", mode(context));
            out.put("targetLanguage", targetLanguage(context));
            out.put("hindiScript", hindiScript(context));
            out.put("spellings", spellings(context));
            out.put("speechModel", speechModel(context));
            out.put("textModel", textModel(context));
            out.put("chatModel", chatModel(context));
            out.put("historyCount", history(context).length());
        } catch (JSONException ignored) {
            // These keys cannot fail.
        }
        return out;
    }

    static JSONObject applySettings(Context context, String patchJson) {
        if (patchJson != null && !patchJson.isEmpty()) {
            try {
                JSONObject patch = new JSONObject(patchJson);
                SharedPreferences.Editor editor = prefs(context).edit();
                if (patch.has("bubbleSize")) {
                    int size = patch.optInt("bubbleSize", bubbleSize(context));
                    editor.putInt(KEY_BUBBLE_SIZE, Math.max(44, Math.min(72, size)));
                }
                if (patch.has("bubbleOpacity")) {
                    double opacity = patch.optDouble("bubbleOpacity", bubbleOpacity(context));
                    if (!Double.isNaN(opacity)) {
                        editor.putFloat(KEY_BUBBLE_OPACITY, (float) Math.max(0.4, Math.min(1.0, opacity)));
                    }
                }
                if (patch.has("autoUpdate")) {
                    editor.putBoolean(KEY_AUTO_UPDATE, patch.optBoolean("autoUpdate", true));
                }
                if (patch.has("groqApiKey")) {
                    String key = patch.optString("groqApiKey", "").trim();
                    if (key.length() > 300) key = key.substring(0, 300);
                    editor.putString(KEY_GROQ_KEY, key);
                }
                if (patch.has("language")) {
                    String lang = patch.optString("language", "").trim().toLowerCase();
                    if (!lang.matches("[a-z]{2,3}")) lang = "";
                    editor.putString(KEY_LANGUAGE, lang);
                }
                if (patch.has("mode")) {
                    String mode = patch.optString("mode", "polish").trim().toLowerCase();
                    if (!"write".equals(mode) && !"translate".equals(mode)) mode = "polish";
                    editor.putString(KEY_MODE, mode);
                }
                if (patch.has("targetLanguage")) {
                    String target = patch.optString("targetLanguage", "en").trim().toLowerCase();
                    if (!target.matches("[a-z]{2,3}|hinglish")) target = "en";
                    editor.putString(KEY_TARGET_LANGUAGE, target);
                }
                if (patch.has("hindiScript")) {
                    editor.putBoolean(KEY_HINDI_SCRIPT, patch.optBoolean("hindiScript", false));
                }
                if (patch.has("spellings")) {
                    String spellings = patch.optString("spellings", "");
                    if (spellings == null) spellings = "";
                    if (spellings.length() > 4000) spellings = spellings.substring(0, 4000);
                    editor.putString(KEY_SPELLINGS, spellings);
                }
                if (patch.has("speechModel")) {
                    String model = patch.optString("speechModel", "whisper-large-v3").trim();
                    if (!"whisper-large-v3".equals(model) && !"whisper-large-v3-turbo".equals(model)) {
                        model = "whisper-large-v3";
                    }
                    editor.putString(KEY_SPEECH_MODEL, model);
                }
                if (patch.has("textModel")) {
                    String model = patch.optString("textModel", "qwen/qwen3.8-27b").trim();
                    if (!model.matches("[A-Za-z0-9][A-Za-z0-9._/-]{1,79}")) model = "qwen/qwen3.8-27b";
                    editor.putString(KEY_TEXT_MODEL, model);
                }
                if (patch.has("chatModel")) {
                    String model = patch.optString("chatModel", "qwen/qwen3.8-27b").trim();
                    if (!model.matches("[A-Za-z0-9][A-Za-z0-9._/-]{1,79}")) model = "qwen/qwen3.8-27b";
                    editor.putString(KEY_CHAT_MODEL, model);
                }
                editor.apply();
            } catch (JSONException ignored) {
                // Ignore a bad patch and return the stored settings.
            }
        }
        return settingsJson(context);
    }

    static JSONArray history(Context context) {
        String raw = prefs(context).getString(KEY_HISTORY, null);
        if (raw == null || raw.isEmpty()) return new JSONArray();
        try {
            JSONArray parsed = new JSONArray(raw);
            JSONArray clean = new JSONArray();
            for (int i = 0; i < parsed.length() && clean.length() < HISTORY_LIMIT; i++) {
                JSONObject item = parsed.optJSONObject(i);
                if (item == null) continue;
                String text = item.optString("text", "");
                if (text.trim().isEmpty()) continue;
                clean.put(item);
            }
            return clean;
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static void saveHistory(Context context, JSONArray items) {
        prefs(context).edit().putString(KEY_HISTORY, items.toString()).apply();
    }

    static JSONObject addHistory(Context context, String rawText) {
        String text = rawText == null ? "" : rawText.trim();
        if (text.isEmpty()) return null;
        JSONArray items = history(context);
        JSONObject item = new JSONObject();
        try {
            item.put("id", System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 6));
            item.put("text", text);
            item.put("at", System.currentTimeMillis());
            JSONArray next = new JSONArray();
            next.put(item);
            for (int i = 0; i < items.length() && next.length() < HISTORY_LIMIT; i++) {
                next.put(items.opt(i));
            }
            saveHistory(context, next);
            return item;
        } catch (JSONException e) {
            return null;
        }
    }

    static boolean updateHistory(Context context, String id, String rawText) {
        String text = rawText == null ? "" : rawText.trim();
        if (id == null || text.isEmpty()) return false;
        JSONArray items = history(context);
        boolean changed = false;
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item != null && id.equals(item.optString("id", ""))) {
                try {
                    item.put("text", text);
                    changed = true;
                } catch (JSONException ignored) {
                    // Keep the old text.
                }
            }
        }
        if (changed) saveHistory(context, items);
        return changed;
    }

    static boolean clearHistory(Context context) {
        saveHistory(context, new JSONArray());
        return true;
    }

    static void saveBubblePosition(Context context, int xDp, int yDp) {
        prefs(context).edit().putInt(KEY_BUBBLE_X, xDp).putInt(KEY_BUBBLE_Y, yDp).apply();
    }

    static boolean bubbleEnabled(Context context) {
        return prefs(context).getBoolean(KEY_BUBBLE_ENABLED, true);
    }

    static void setBubbleEnabled(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_BUBBLE_ENABLED, enabled).apply();
    }

    static int savedBubbleX(Context context, int fallback) {
        return prefs(context).getInt(KEY_BUBBLE_X, fallback);
    }

    static int savedBubbleY(Context context, int fallback) {
        return prefs(context).getInt(KEY_BUBBLE_Y, fallback);
    }
}
