package app.openwisper.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.provider.Settings;

/** Starts the floating bubble again after the phone restarts, if the user turned it on. */
public class BubbleBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        if (!OverlayStore.bubbleEnabled(context)) return;
        if (!Settings.canDrawOverlays(context)) return;
        if (context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        try {
            context.startForegroundService(new Intent(context, BubbleService.class));
        } catch (Exception ignored) {
            // Some Android versions block a background start. The bubble starts when the app opens.
        }
    }
}
