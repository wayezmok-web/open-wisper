package app.openwisper.mobile;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.Arrays;

/** Records the microphone as raw 16-bit PCM for speech transcription. */
final class NativeRecorder {
    private static final int[] SAMPLE_RATES = {16000, 44100, 48000};
    private static final int[] SOURCES = {
        MediaRecorder.AudioSource.VOICE_RECOGNITION,
        MediaRecorder.AudioSource.MIC
    };
    private static final int MAX_SECONDS = 180;

    private static final Object LOCK = new Object();
    private static AudioRecord record;
    private static Thread worker;
    private static ByteArrayOutputStream buffer;
    private static int sampleRate = 16000;
    private static volatile boolean running = false;
    private static volatile float level = 0f;
    private static volatile String lastError = "";

    private NativeRecorder() {}

    static boolean start(Context context) {
        synchronized (LOCK) {
            lastError = "";
            if (running && record != null) return true;
            releaseLocked();
            Context app = context.getApplicationContext();
            if (app.checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                    != PackageManager.PERMISSION_GRANTED) {
                lastError = "permission";
                return false;
            }

            AudioRecord created = null;
            int chosenRate = 0;
            for (int source : SOURCES) {
                for (int rate : SAMPLE_RATES) {
                    int min = AudioRecord.getMinBufferSize(
                        rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
                    if (min <= 0) continue;
                    AudioRecord candidate = null;
                    try {
                        candidate = new AudioRecord(
                            source,
                            rate,
                            AudioFormat.CHANNEL_IN_MONO,
                            AudioFormat.ENCODING_PCM_16BIT,
                            Math.max(min * 2, rate / 5)
                        );
                        if (candidate.getState() == AudioRecord.STATE_INITIALIZED) {
                            created = candidate;
                            chosenRate = rate;
                            break;
                        }
                    } catch (Exception ignored) {
                        // Try the next source or sample rate.
                    }
                    if (candidate != null) {
                        try {
                            candidate.release();
                        } catch (Exception ignored) {
                            // Nothing else to release.
                        }
                    }
                }
                if (created != null) break;
            }

            if (created == null) {
                lastError = "unavailable";
                return false;
            }

            try {
                created.startRecording();
                if (created.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                    try {
                        created.release();
                    } catch (Exception ignored) {
                        // Already released.
                    }
                    lastError = "unavailable";
                    return false;
                }
            } catch (Exception e) {
                try {
                    created.release();
                } catch (Exception ignored) {
                    // Already released.
                }
                lastError = "unavailable";
                return false;
            }

            record = created;
            sampleRate = chosenRate;
            buffer = new ByteArrayOutputStream();
            level = 0f;
            running = true;
            final AudioRecord active = created;
            final int readSize = Math.max(1600, (chosenRate / 10) * 2);
            final int maxBytes = chosenRate * 2 * MAX_SECONDS;
            worker = new Thread(() -> {
                byte[] chunk = new byte[readSize];
                while (running) {
                    int read;
                    try {
                        read = active.read(chunk, 0, chunk.length);
                    } catch (Exception e) {
                        break;
                    }
                    if (read < 0) break;
                    if (read == 0) continue;
                    ByteArrayOutputStream target = buffer;
                    if (target != null) {
                        synchronized (target) {
                            if (target.size() < maxBytes) target.write(chunk, 0, read);
                        }
                    }
                    float peak = 0f;
                    int limit = read - 1;
                    for (int i = 0; i < limit; i += 2) {
                        int value = (short) ((chunk[i] & 0xff) | (chunk[i + 1] << 8));
                        float magnitude = Math.abs(value) / 32768f;
                        if (magnitude > peak) peak = magnitude;
                    }
                    level = level * 0.65f + peak * 0.35f;
                }
                level = 0f;
            }, "OpenWisperRecorder");
            worker.start();
            return true;
        }
    }

    static String startResult(Context context) {
        boolean ok = start(context);
        JSONObject out = new JSONObject();
        try {
            out.put("ok", ok);
            out.put("reason", ok ? "" : lastError);
        } catch (Exception ignored) {
            // These values cannot fail.
        }
        return out.toString();
    }

    static String stop() {
        synchronized (LOCK) {
            if (record == null) {
                return failure(lastError.isEmpty() ? "No recording is running." : lastError);
            }
            releaseLocked();
            ByteArrayOutputStream target = buffer;
            buffer = null;
            if (target == null) return failure("No audio was captured.");
            byte[] bytes;
            synchronized (target) {
                bytes = target.toByteArray();
            }
            int usable = bytes.length - (bytes.length % 2);
            byte[] pcm = usable == bytes.length ? bytes : Arrays.copyOf(bytes, usable);
            float peak = 0f;
            for (int i = 0; i + 1 < pcm.length; i += 2) {
                int value = (short) ((pcm[i] & 0xff) | (pcm[i + 1] << 8));
                float magnitude = Math.abs(value) / 32768f;
                if (magnitude > peak) peak = magnitude;
            }
            JSONObject out = new JSONObject();
            try {
                out.put("ok", pcm.length > 0);
                out.put("base64", Base64.encodeToString(pcm, Base64.NO_WRAP));
                out.put("sampleRate", sampleRate);
                out.put("bytes", pcm.length);
                out.put("peak", (double) peak);
                out.put("message", pcm.length > 0 ? "" : "No audio was captured.");
            } catch (Exception ignored) {
                return failure("The recording could not be read.");
            }
            return out.toString();
        }
    }

    static void cancel() {
        synchronized (LOCK) {
            releaseLocked();
            buffer = null;
            lastError = "";
        }
    }

    static float level() {
        return level;
    }

    private static void releaseLocked() {
        running = false;
        AudioRecord active = record;
        record = null;
        if (active != null) {
            try {
                active.stop();
            } catch (Exception ignored) {
                // The recorder may not have started.
            }
            try {
                active.release();
            } catch (Exception ignored) {
                // Already released.
            }
        }
        Thread thread = worker;
        worker = null;
        if (thread != null && thread != Thread.currentThread()) {
            try {
                thread.join(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        level = 0f;
    }

    private static String failure(String message) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", false);
            out.put("message", message);
        } catch (Exception ignored) {
            // This value cannot fail.
        }
        return out.toString();
    }
}
