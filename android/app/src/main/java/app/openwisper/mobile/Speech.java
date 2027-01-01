package app.openwisper.mobile;

import android.content.Context;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;

import org.json.JSONObject;

import java.util.Locale;

/** Native text-to-speech for Atrium answers in the app and the floating bubble. */
final class Speech {
    private static TextToSpeech engine;
    private static boolean ready = false;
    private static boolean starting = false;
    private static String pending = null;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private Speech() {}

    static boolean speak(Context context, String payloadJson) {
        if (payloadJson == null || payloadJson.trim().isEmpty()) return false;
        final Context app = context.getApplicationContext();
        MAIN.post(() -> {
            if (engine == null && !starting) {
                starting = true;
                pending = payloadJson;
                engine = new TextToSpeech(app, status -> {
                    starting = false;
                    ready = status == TextToSpeech.SUCCESS;
                    String next = pending;
                    pending = null;
                    if (ready) {
                        if (next != null) speakNow(next);
                    } else {
                        engine = null;
                    }
                });
            } else if (ready) {
                speakNow(payloadJson);
            } else {
                pending = payloadJson;
            }
        });
        return true;
    }

    private static void speakNow(String payloadJson) {
        if (engine == null || !ready) return;
        try {
            JSONObject payload = new JSONObject(payloadJson);
            String text = payload.optString("text", "").trim();
            if (text.isEmpty()) return;
            String lang = payload.optString("lang", "en-CA");
            String voiceName = payload.optString("voiceName", "");
            float volume = (float) Math.max(0.0, Math.min(1.0, payload.optDouble("volume", 0.9)));
            float rate = (float) Math.max(0.5, Math.min(2.0, payload.optDouble("rate", 1.0)));
            float pitch = (float) Math.max(0.0, Math.min(2.0, payload.optDouble("pitch", 1.0)));

            Locale locale = Locale.forLanguageTag(lang);
            int result = engine.setLanguage(locale);
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                engine.setLanguage(Locale.US);
            }
            if (!voiceName.isEmpty()) {
                try {
                    for (Voice voice : engine.getVoices()) {
                        if (voice != null && voiceName.equals(voice.getName())) {
                            engine.setVoice(voice);
                            break;
                        }
                    }
                } catch (Exception ignored) {
                    // Keep the language voice.
                }
            }
            engine.setSpeechRate(rate);
            engine.setPitch(pitch);
            Bundle params = new Bundle();
            params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume);
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, params, "openwisper-" + System.nanoTime());
        } catch (Exception ignored) {
            // Speech is best-effort.
        }
    }

    static void stop() {
        MAIN.post(() -> {
            pending = null;
            if (engine != null) {
                try {
                    engine.stop();
                } catch (Exception ignored) {
                    // Nothing is speaking.
                }
            }
        });
    }
}
