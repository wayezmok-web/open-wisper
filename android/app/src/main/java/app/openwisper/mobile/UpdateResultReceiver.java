package app.openwisper.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Gets the result of the PackageInstaller session and restarts the new app. */
public class UpdateResultReceiver extends BroadcastReceiver {
    public static final String ACTION_INSTALL_RESULT = "app.openwisper.mobile.UPDATE_INSTALL_RESULT";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);

        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    context.startActivity(confirm);
                    AutoUpdater.markConfirm();
                } catch (Exception e) {
                    AutoUpdater.markError("The update needs your confirmation. Open OpenWisper and tap Update again.");
                }
            }
            return;
        }

        if (status == PackageInstaller.STATUS_SUCCESS) {
            AutoUpdater.markInstalled();
            try {
                Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    context.startActivity(launch);
                }
            } catch (Exception ignored) {
                // The user can open the app with its icon.
            }
            return;
        }

        String message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        if (message == null || message.trim().isEmpty()) {
            AutoUpdater.markError("The update did not install. Try again.");
        } else {
            AutoUpdater.markError("The update did not install: " + message);
        }
    }
}
