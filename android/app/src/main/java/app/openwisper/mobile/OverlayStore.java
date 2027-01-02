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
    private static final String KEY_ATRIUM_UNLOCKED = "atrium_unlocked";
    private static final String KEY_ATRIUM_ENABLED = "atrium_enabled";
    private static final String KEY_ATRIUM_GATEWAY = "atrium_gateway_url";
    private static final String KEY_ATRIUM_EMAIL = "atrium_email";
    private static final String KEY_ATRIUM_ACCESS_CODE = "atrium_access_code";
    private static final String KEY_ATRIUM_REFRESH = "atrium_refresh_token";
    private static final String KEY_ATRIUM_SPEAK = "atrium_speak";
    private static final String KEY_ATRIUM_VOICE_LANG = "atrium_voice_lang";
    private static final String KEY_ATRIUM_VOICE_NAME = "atrium_voice_name";
    private static final String KEY_ATRIUM_VOICE_VOLUME = "atrium_voice_volume";
    private static final String KEY_ATRIUM_VOICE_RATE = "atrium_voice_rate";
    private static final String KEY_ATRIUM_VOICE_PITCH = "atrium_voice_pitch";
    private static final String KEY_BUBBLE_X = "bubble_x";
    private static final String KEY_BUBBLE_Y = "bubble_y";
    private static final String KEY_BUBBLE_SHAPE = "bubble_shape";
    private static final String KEY_BUBBLE_COLOR = "bubble_color";
    private static final String KEY_BUBBLE_ICON = "bubble_icon";
    private static final String KEY_BUBBLE_GLOW = "bubble_glow";
    private static final String KEY_BUBBLE_JIGGLE = "bubble_jiggle";
    private static final String KEY_BUBBLE_ENABLED = "bubble_enabled";
    private static final String KEY_HISTORY = "history";
    private static final int HISTORY_LIMIT = 500;

    static final int DEFAULT_BUBBLE_SIZE = 52;
    static final float DEFAULT_BUBBLE_OPACITY = 0.92f;
    static final String DEFAULT_BUBBLE_SHAPE = "rounded";
    static final String DEFAULT_BUBBLE_COLOR = "";
    static final String DEFAULT_BUBBLE_ICON = "waves";
    static final String DEFAULT_ATRIUM_VOICE_LANG = "en-CA";
    private static final String[] ATRIUM_VOICE_LANGS = {
        "en-CA", "en-US", "en-GB", "fr-CA", "fr-FR", "es-ES", "de-DE", "hi-IN", "ar-SA", "zh-CN"
    };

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

    static String bubbleShape(Context context) {
        String value = prefs(context).getString(KEY_BUBBLE_SHAPE, DEFAULT_BUBBLE_SHAPE);
        if ("circle".equals(value) || "square".equals(value) || "rounded".equals(value)) return value;
        return DEFAULT_BUBBLE_SHAPE;
    }

    static String bubbleColor(Context context) {
        String value = prefs(context).getString(KEY_BUBBLE_COLOR, DEFAULT_BUBBLE_COLOR);
        return value == null ? "" : value.trim();
    }

    static String bubbleIcon(Context context) {
        String value = prefs(context).getString(KEY_BUBBLE_ICON, DEFAULT_BUBBLE_ICON);
        return "mic".equals(value) ? "mic" : DEFAULT_BUBBLE_ICON;
    }

    static boolean bubbleGlow(Context context) {
        return prefs(context).getBoolean(KEY_BUBBLE_GLOW, true);
    }

    static boolean bubbleJiggle(Context context) {
        return prefs(context).getBoolean(KEY_BUBBLE_JIGGLE, true);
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
        String value = prefs(context).getString(KEY_SPEECH_MODEL, "whisper-large-v3-turbo");
        if ("whisper-large-v3".equals(value) || "whisper-large-v3-turbo".equals(value)) return value;
        return "whisper-large-v3-turbo";
    }

    static String textModel(Context context) {
        String value = prefs(context).getString(KEY_TEXT_MODEL, "qwen/qwen3.8-27b");
        return value != null && value.matches("[A-Za-z0-9][A-Za-z0-9._/-]{1,79}") ? value : "qwen/qwen3.8-27b";
    }

    static String chatModel(Context context) {
        String value = prefs(context).getString(KEY_CHAT_MODEL, "qwen/qwen3.8-27b");
        return value != null && value.matches("[A-Za-z0-9][A-Za-z0-9._/-]{1,79}") ? value : "qwen/qwen3.8-27b";
    }

    static boolean atriumUnlocked(Context context) {
        return prefs(context).getBoolean(KEY_ATRIUM_UNLOCKED, false);
    }

    static boolean atriumEnabled(Context context) {
        return prefs(context).getBoolean(KEY_ATRIUM_ENABLED, false);
    }

    static String atriumGatewayUrl(Context context) {
        String value = prefs(context).getString(KEY_ATRIUM_GATEWAY, "");
        if (value == null) return "";
        value = value.trim();
        if (!value.startsWith("https://") && !value.startsWith("http://")) return "";
        if (value.length() > 300) value = value.substring(0, 300);
        while (value.endsWith("/")) value = value.substring(0, value.length() - 1);
        return value;
    }

    static String atriumEmail(Context context) {
        String value = prefs(context).getString(KEY_ATRIUM_EMAIL, "");
        if (value == null) return "";
        value = value.trim();
        return value.length() > 200 ? value.substring(0, 200) : value;
    }

    static String atriumAccessCode(Context context) {
        String value = prefs(context).getString(KEY_ATRIUM_ACCESS_CODE, "");
        if (value == null) return "";
        value = value.trim();
        return value.length() > 200 ? value.substring(0, 200) : value;
    }

    static String atriumRefreshToken(Context context) {
        String value = prefs(context).getString(KEY_ATRIUM_REFRESH, "");
        if (value == null) return "";
        value = value.trim();
        return value.length() > 4000 ? value.substring(0, 4000) : value;
    }

    static boolean atriumSpeak(Context context) {
        return prefs(context).getBoolean(KEY_ATRIUM_SPEAK, true);
    }

    static String atriumVoiceLang(Context context) {
        String value = prefs(context).getString(KEY_ATRIUM_VOICE_LANG, DEFAULT_ATRIUM_VOICE_LANG);
        if (value != null) {
            for (String allowed : ATRIUM_VOICE_LANGS) {
                if (allowed.equals(value)) return value;
            }
        }
        return DEFAULT_ATRIUM_VOICE_LANG;
    }

    static String atriumVoiceName(Context context) {
        String value = prefs(context).getString(KEY_ATRIUM_VOICE_NAME, "");
        if (value == null) return "";
        value = value.trim();
        return value.length() > 200 ? value.substring(0, 200) : value;
    }

    private static float clampFloat(float value, float fallback, float min, float max) {
        if (Float.isNaN(value)) return fallback;
        return Math.max(min, Math.min(max, value));
    }

    static float atriumVoiceVolume(Context context) {
        return clampFloat(prefs(context).getFloat(KEY_ATRIUM_VOICE_VOLUME, 0.9f), 0.9f, 0f, 1f);
    }

    static float atriumVoiceRate(Context context) {
        return clampFloat(prefs(context).getFloat(KEY_ATRIUM_VOICE_RATE, 1f), 1f, 0.5f, 2f);
    }

    static float atriumVoicePitch(Context context) {
        return clampFloat(prefs(context).getFloat(KEY_ATRIUM_VOICE_PITCH, 1f), 1f, 0f, 2f);
    }

    static JSONObject settingsJson(Context context) {
        JSONObject out = new JSONObject();
        try {
            out.put("bubbleSize", bubbleSize(context));
            out.put("bubbleOpacity", (double) bubbleOpacity(context));
            out.put("bubbleShape", bubbleShape(context));
            out.put("bubbleColor", bubbleColor(context));
            out.put("bubbleIcon", bubbleIcon(context));
            out.put("bubbleGlow", bubbleGlow(context));
            out.put("bubbleJiggle", bubbleJiggle(context));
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
            out.put("atriumUnlocked", atriumUnlocked(context));
            out.put("atriumEnabled", atriumEnabled(context));
            out.put("atriumGatewayUrl", atriumGatewayUrl(context));
            out.put("atriumEmail", atriumEmail(context));
            out.put("atriumAccessCode", atriumAccessCode(context));
            out.put("atriumRefreshToken", atriumRefreshToken(context));
            out.put("atriumSpeak", atriumSpeak(context));
            out.put("atriumVoiceLang", atriumVoiceLang(context));
            out.put("atriumVoiceName", atriumVoiceName(context));
            out.put("atriumVoiceVolume", (double) atriumVoiceVolume(context));
            out.put("atriumVoiceRate", (double) atriumVoiceRate(context));
            out.put("atriumVoicePitch", (double) atriumVoicePitch(context));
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
                if (patch.has("bubbleShape")) {
                    String shape = patch.optString("bubbleShape", bubbleShape(context)).trim().toLowerCase();
                    if (!"circle".equals(shape) && !"square".equals(shape)) shape = "rounded";
                    editor.putString(KEY_BUBBLE_SHAPE, shape);
                }
                if (patch.has("bubbleColor")) {
                    String color = patch.optString("bubbleColor", bubbleColor(context)).trim();
                    if (color.length() > 32) color = color.substring(0, 32);
                    editor.putString(KEY_BUBBLE_COLOR, color);
                }
                if (patch.has("bubbleIcon")) {
                    String icon = patch.optString("bubbleIcon", bubbleIcon(context)).trim().toLowerCase();
                    editor.putString(KEY_BUBBLE_ICON, "mic".equals(icon) ? "mic" : DEFAULT_BUBBLE_ICON);
                }
                if (patch.has("bubbleGlow")) {
                    editor.putBoolean(KEY_BUBBLE_GLOW, patch.optBoolean("bubbleGlow", true));
                }
                if (patch.has("bubbleJiggle")) {
                    editor.putBoolean(KEY_BUBBLE_JIGGLE, patch.optBoolean("bubbleJiggle", true));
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
                    String model = patch.optString("speechModel", "whisper-large-v3-turbo").trim();
                    if (!"whisper-large-v3".equals(model) && !"whisper-large-v3-turbo".equals(model)) {
                        model = "whisper-large-v3-turbo";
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
                if (patch.has("atriumUnlocked")) {
                    editor.putBoolean(KEY_ATRIUM_UNLOCKED, patch.optBoolean("atriumUnlocked", false));
                }
                if (patch.has("atriumEnabled")) {
                    editor.putBoolean(KEY_ATRIUM_ENABLED, patch.optBoolean("atriumEnabled", false));
                }
                if (patch.has("atriumGatewayUrl")) {
                    String url = patch.optString("atriumGatewayUrl", "").trim();
                    if (!url.startsWith("https://") && !url.startsWith("http://")) url = "";
                    if (url.length() > 300) url = url.substring(0, 300);
                    while (url.endsWith("/")) url = url.substring(0, url.length() - 1);
                    editor.putString(KEY_ATRIUM_GATEWAY, url);
                }
                if (patch.has("atriumEmail")) {
                    String email = patch.optString("atriumEmail", "").trim();
                    if (email.length() > 200) email = email.substring(0, 200);
                    editor.putString(KEY_ATRIUM_EMAIL, email);
                }
                if (patch.has("atriumAccessCode")) {
                    String code = patch.optString("atriumAccessCode", "").trim();
                    if (code.length() > 200) code = code.substring(0, 200);
                    editor.putString(KEY_ATRIUM_ACCESS_CODE, code);
                }
                if (patch.has("atriumRefreshToken")) {
                    String token = patch.optString("atriumRefreshToken", "").trim();
                    if (token.length() > 4000) token = token.substring(0, 4000);
                    editor.putString(KEY_ATRIUM_REFRESH, token);
                }
                if (patch.has("atriumSpeak")) {
                    editor.putBoolean(KEY_ATRIUM_SPEAK, patch.optBoolean("atriumSpeak", true));
                }
                if (patch.has("atriumVoiceLang")) {
                    String lang = patch.optString("atriumVoiceLang", DEFAULT_ATRIUM_VOICE_LANG).trim();
                    boolean valid = false;
                    for (String allowed : ATRIUM_VOICE_LANGS) {
                        if (allowed.equals(lang)) {
                            valid = true;
                            break;
                        }
                    }
                    editor.putString(KEY_ATRIUM_VOICE_LANG, valid ? lang : DEFAULT_ATRIUM_VOICE_LANG);
                }
                if (patch.has("atriumVoiceName")) {
                    String name = patch.optString("atriumVoiceName", "").trim();
                    if (name.length() > 200) name = name.substring(0, 200);
                    editor.putString(KEY_ATRIUM_VOICE_NAME, name);
                }
                if (patch.has("atriumVoiceVolume")) {
                    double volume = patch.optDouble("atriumVoiceVolume", 0.9);
                    if (!Double.isNaN(volume)) {
                        editor.putFloat(KEY_ATRIUM_VOICE_VOLUME, (float) Math.max(0.0, Math.min(1.0, volume)));
                    }
                }
                if (patch.has("atriumVoiceRate")) {
                    double rate = patch.optDouble("atriumVoiceRate", 1.0);
                    if (!Double.isNaN(rate)) {
                        editor.putFloat(KEY_ATRIUM_VOICE_RATE, (float) Math.max(0.5, Math.min(2.0, rate)));
                    }
                }
                if (patch.has("atriumVoicePitch")) {
                    double pitch = patch.optDouble("atriumVoicePitch", 1.0);
                    if (!Double.isNaN(pitch)) {
                        editor.putFloat(KEY_ATRIUM_VOICE_PITCH, (float) Math.max(0.0, Math.min(2.0, pitch)));
                    }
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
