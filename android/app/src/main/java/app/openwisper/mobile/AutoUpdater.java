package app.openwisper.mobile;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.WindowManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Checks GitHub Releases for a new Android APK, downloads it into the app
 * cache, and installs it with PackageInstaller. Settings and history stay
 * because the application ID and signing key do not change.
 */
final class AutoUpdater {
    private static final String RELEASES_API =
        "https://api.github.com/repos/wayezmok-web/open-wisper/releases/latest";
    private static final String DOWNLOAD_PREFIX =
        "https://github.com/wayezmok-web/open-wisper/releases/download/";
    private static final String PREFS = "openwisper_update";
    private static final String KEY_PERMISSION_PROMPTED = "permission_prompted";
    private static final int MAX_APK_BYTES = 250 * 1024 * 1024;

    private static final AtomicBoolean running = new AtomicBoolean(false);
    private static final Object STATE_LOCK = new Object();
    private static String state = "idle";
    private static String stateMessage = "";
    private static int stateProgress = -1;
    private static String stateVersion = "";
    private static String stateLatest = "";

    private AutoUpdater() {}

    private static SharedPreferences updatePrefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean canInstall(Context context) {
        try {
            return context.getPackageManager().canRequestPackageInstalls();
        } catch (Exception e) {
            return false;
        }
    }

    static boolean openInstallPermissionSettings(Context context) {
        try {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + context.getPackageName())
            );
            if (!(context instanceof Activity)) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return true;
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                if (!(context instanceof Activity)) fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }
    }

    static void promptInstallPermission(Context context) {
        if (context == null) return;
        final Context dialogContext =
            context instanceof Activity ? context : context.getApplicationContext();
        Runnable show = () -> {
            try {
                AlertDialog.Builder builder = context instanceof Activity
                    ? new AlertDialog.Builder(dialogContext)
                    : new AlertDialog.Builder(dialogContext, android.R.style.Theme_DeviceDefault_Dialog_Alert);
                builder.setTitle("Let app install other apps");
                builder.setMessage(
                    "OpenWisper needs this to install its updates. Turn on Let app install other apps, then come back and tap Update."
                );
                builder.setPositiveButton("Open settings", (dialog, which) ->
                    openInstallPermissionSettings(context)
                );
                builder.setNegativeButton("Not now", null);
                AlertDialog dialog = builder.create();
                if (!(context instanceof Activity) && dialog.getWindow() != null) {
                    dialog.getWindow().setType(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY);
                }
                dialog.show();
            } catch (Exception ignored) {
                openInstallPermissionSettings(context);
            }
        };
        if (Looper.myLooper() == Looper.getMainLooper()) show.run();
        else new Handler(Looper.getMainLooper()).post(show);
    }

    static JSONObject installedVersion(Context context) {
        JSONObject out = new JSONObject();
        try {
            PackageManager manager = context.getPackageManager();
            PackageInfo info = manager.getPackageInfo(context.getPackageName(), 0);
            out.put("versionName", info.versionName == null ? "" : info.versionName);
            out.put("versionCode", versionCode(info));
        } catch (Exception e) {
            try {
                out.put("versionName", "");
                out.put("versionCode", 0);
            } catch (Exception ignored) {
                // JSONObject cannot fail for these values.
            }
        }
        return out;
    }

    static JSONObject getUpdateState() {
        JSONObject out = new JSONObject();
        synchronized (STATE_LOCK) {
            try {
                out.put("state", state);
                out.put("message", stateMessage);
                out.put("progress", stateProgress);
                out.put("version", stateVersion);
                out.put("latest", stateLatest);
            } catch (Exception ignored) {
                // JSONObject cannot fail for these values.
            }
        }
        return out;
    }

    static void markError(String message) {
        setState("error", message == null || message.isEmpty()
            ? "The update did not install. Try again."
            : message, -1, stateVersion, stateLatest);
        running.set(false);
    }

    static void markConfirm() {
        setState("confirm", "Confirm the update on your phone.", 100, stateVersion, stateLatest);
    }

    static void markInstalled() {
        setState("installed", "Update installed. OpenWisper will restart.", 100, stateVersion, stateLatest);
        running.set(false);
    }

    private static void setState(
        String nextState,
        String message,
        int progress,
        String version,
        String latest
    ) {
        synchronized (STATE_LOCK) {
            state = nextState;
            stateMessage = message == null ? "" : message;
            stateProgress = progress;
            stateVersion = version == null ? "" : version;
            stateLatest = latest == null ? "" : latest;
        }
    }

    /** Run once when the app opens, when Auto-update is on. */
    static void onAppStart(Context context) {
        final Context app = context.getApplicationContext();
        if (!OverlayStore.autoUpdate(app)) return;
        if (!canInstall(app)) {
            SharedPreferences prefs = updatePrefs(app);
            if (!prefs.getBoolean(KEY_PERMISSION_PROMPTED, false)) {
                prefs.edit().putBoolean(KEY_PERMISSION_PROMPTED, true).apply();
                promptInstallPermission(context);
            }
            return;
        }
        if (!running.compareAndSet(false, true)) return;
        setState("checking", "Checking for updates...", -1, "", "");
        Thread thread = new Thread(() -> {
            try {
                JSONObject release = fetchLatestRelease();
                String tag = release.optString("tag", "");
                String assetUrl = release.optString("apkUrl", "");
                if (tag.isEmpty() || assetUrl.isEmpty()) {
                    setState("idle", "", -1, "", tag);
                    running.set(false);
                    return;
                }
                JSONObject installed = installedVersion(app);
                String current = installed.optString("versionName", "");
                if (compareVersions(tag, current) <= 0) {
                    setState("up_to_date", "OpenWisper is already up to date.", -1, current, tag);
                    running.set(false);
                    return;
                }
                downloadAndInstall(app, assetUrl, tag);
            } catch (Exception e) {
                setState("error", "Could not check for updates. Try again later.", -1, "", "");
                running.set(false);
            }
        }, "openwisper-auto-update");
        thread.start();
    }

    /** Start a download and install after the user taps Update. */
    static JSONObject startInstall(Context context, String assetUrl, String version) {
        JSONObject out = new JSONObject();
        try {
            if (assetUrl == null || !assetUrl.startsWith(DOWNLOAD_PREFIX)) {
                out.put("ok", false);
                out.put("message", "The update link is not valid.");
                return out;
            }
            if (!canInstall(context)) {
                out.put("ok", false);
                out.put("message", "Turn on Let app install other apps first.");
                return out;
            }
            if (!running.compareAndSet(false, true)) {
                out.put("ok", true);
                out.put("message", "The update is already downloading.");
                return out;
            }
            final Context app = context.getApplicationContext();
            final String target = version == null ? "" : version;
            setState("downloading", "Downloading update...", 0, target, target);
            Thread thread = new Thread(() -> downloadAndInstall(app, assetUrl, target), "openwisper-update");
            thread.start();
            out.put("ok", true);
            out.put("message", "Downloading update...");
        } catch (Exception e) {
            running.set(false);
            try {
                out.put("ok", false);
                out.put("message", "The update could not start. Try again.");
            } catch (Exception ignored) {
                // JSONObject cannot fail for these values.
            }
        }
        return out;
    }

    private static void downloadAndInstall(Context context, String assetUrl, String version) {
        boolean committed = false;
        try {
            File dir = new File(context.getCacheDir(), "updates");
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("Could not make the update folder.");
            File apk = new File(dir, "OpenWisper-update.apk");
            if (apk.exists() && !apk.delete()) throw new IOException("Could not replace the old update file.");

            downloadFile(assetUrl, apk, version);

            setState("installing", "Checking the update...", 100, version, version);
            PackageManager manager = context.getPackageManager();
            PackageInfo archive = manager.getPackageArchiveInfo(apk.getAbsolutePath(), 0);
            if (archive == null) {
                markError("The update file could not be read. Try again.");
                return;
            }
            if (!context.getPackageName().equals(archive.packageName)) {
                apk.delete();
                markError("The update is for another app.");
                return;
            }
            PackageInfo installed = manager.getPackageInfo(context.getPackageName(), 0);
            if (versionCode(archive) <= versionCode(installed)) {
                apk.delete();
                setState("up_to_date", "OpenWisper is already up to date.", 100, version, version);
                running.set(false);
                return;
            }

            setState("installing", "Installing update...", 100, version, version);
            committed = installApk(context, apk, version);
            if (!committed) {
                markError("The update could not be installed. Try again.");
            }
        } catch (Exception e) {
            markError("Could not download the update. Check your internet and try again.");
        } finally {
            if (!committed && running.get()) running.set(false);
        }
    }

    private static void downloadFile(String assetUrl, File target, String version) throws IOException {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(assetUrl).openConnection();
            connection.setInstanceFollowRedirects(true);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(60000);
            connection.setRequestProperty("User-Agent", "OpenWisper");
            connection.setRequestProperty("Accept", "application/octet-stream");
            int code = connection.getResponseCode();
            if (code < 200 || code >= 300) throw new IOException("Download returned " + code);
            long total = connection.getContentLengthLong();
            if (total > MAX_APK_BYTES) throw new IOException("The update file is too large.");

            try (InputStream in = connection.getInputStream();
                 OutputStream out = new FileOutputStream(target)) {
                byte[] buffer = new byte[65536];
                long done = 0;
                long lastReport = 0;
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                    done += read;
                    if (done > MAX_APK_BYTES) throw new IOException("The update file is too large.");
                    long now = System.currentTimeMillis();
                    if (now - lastReport >= 200) {
                        lastReport = now;
                        int progress = total > 0 ? (int) Math.min(99, (done * 100) / total) : -1;
                        setState(
                            "downloading",
                            progress >= 0
                                ? "Downloading update... " + progress + "%"
                                : "Downloading update...",
                            progress,
                            version,
                            version
                        );
                    }
                }
                out.flush();
            }
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static boolean installApk(Context context, File apk, String version) {
        PackageInstaller.Session session = null;
        try {
            PackageInstaller installer = context.getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setSize(apk.length());
            try {
                params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            } catch (Throwable ignored) {
                // Older systems may not support this hint. The system can still confirm.
            }

            int sessionId = installer.createSession(params);
            session = installer.openSession(sessionId);
            try (InputStream in = new FileInputStream(apk);
                 OutputStream out = session.openWrite("OpenWisper.apk", 0, apk.length())) {
                byte[] buffer = new byte[65536];
                int read;
                while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
                session.fsync(out);
            }

            Intent result = new Intent(context, UpdateResultReceiver.class);
            result.setAction(UpdateResultReceiver.ACTION_INSTALL_RESULT);
            result.putExtra("sessionId", sessionId);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
            PendingIntent pending = PendingIntent.getBroadcast(context, sessionId, result, flags);
            session.commit(pending.getIntentSender());
            setState("installing", "Installing update...", 100, version, version);
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            if (session != null) {
                try {
                    session.close();
                } catch (Exception ignored) {
                    // The session may already be closed.
                }
            }
        }
    }

    private static JSONObject fetchLatestRelease() throws Exception {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(RELEASES_API).openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(15000);
            connection.setRequestProperty("Accept", "application/vnd.github+json");
            connection.setRequestProperty("User-Agent", "OpenWisper");
            int code = connection.getResponseCode();
            if (code != 200) throw new IOException("GitHub returned " + code);
            String body;
            try (InputStream in = connection.getInputStream()) {
                body = readText(in);
            }
            JSONObject data = new JSONObject(body);
            String tag = data.optString("tag_name", "").replaceFirst("^[vV]", "");
            String apkUrl = "";
            String apkName = "";
            JSONArray assets = data.optJSONArray("assets");
            if (assets != null) {
                for (int index = 0; index < assets.length(); index++) {
                    JSONObject asset = assets.optJSONObject(index);
                    if (asset == null) continue;
                    String name = asset.optString("name", "");
                    String url = asset.optString("browser_download_url", "");
                    if (name.toLowerCase().endsWith(".apk") && url.startsWith(DOWNLOAD_PREFIX)) {
                        apkUrl = url;
                        apkName = name;
                        break;
                    }
                }
            }
            JSONObject out = new JSONObject();
            out.put("tag", tag);
            out.put("apkUrl", apkUrl);
            out.put("apkName", apkName);
            return out;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static String readText(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096];
        int read;
        while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
        return out.toString(StandardCharsets.UTF_8.name());
    }

    private static long versionCode(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= 28) return info.getLongVersionCode();
        return info.versionCode;
    }

    private static int compareVersions(String left, String right) {
        String[] a = String.valueOf(left == null ? "" : left).replaceFirst("^[vV]", "").split("\\.");
        String[] b = String.valueOf(right == null ? "" : right).replaceFirst("^[vV]", "").split("\\.");
        for (int index = 0; index < 3; index++) {
            int av = parsePart(a, index);
            int bv = parsePart(b, index);
            if (av != bv) return av > bv ? 1 : -1;
        }
        return 0;
    }

    private static int parsePart(String[] parts, int index) {
        if (parts == null || index >= parts.length) return 0;
        try {
            return Integer.parseInt(parts[index].replaceAll("[^0-9].*$", ""));
        } catch (Exception e) {
            return 0;
        }
    }
}
