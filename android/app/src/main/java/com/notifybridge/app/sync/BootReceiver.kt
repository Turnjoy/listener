package com.notifybridge.app.sync

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Re-arm periodic sync after reboot or app update. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED -> {
                SyncWorker.schedulePeriodic(context)
                // Catch up immediately on boot instead of waiting for the
                // next 15-minute periodic tick.
                SyncWorker.enqueueNow(context)
            }
        }
    }
}
