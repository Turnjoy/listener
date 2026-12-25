package com.notifybridge.app.sync

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.notifybridge.app.BuildConfig
import com.notifybridge.app.apps.AppRegistry
import com.notifybridge.app.data.NotificationPayload
import com.notifybridge.app.data.Prefs
import com.notifybridge.app.data.SupabaseClient
import com.notifybridge.app.db.AppDatabase
import com.notifybridge.app.db.PendingNotification
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

/**
 * Uploads queued notifications to Supabase. Runs:
 *  - periodically (WorkManager minimum interval = 15 min)
 *  - on-demand (unique work "sync-now") whenever a notification is captured
 *  - on boot via BootReceiver -> schedulePeriodic
 *
 * Offline behaviour: rows stay in Room with uploaded=0 and are retried with
 * exponential backoff via WorkManager. Original received_at timestamps are
 * preserved in the payload, so ordering is never lost.
 */
class SyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    // Lazy so the worker can be constructed before first unlock after boot
    // (EncryptedSharedPreferences needs the keystore, available post-unlock).
    private val prefs by lazy { Prefs(appContext) }
    private val supabase by lazy { SupabaseClient(prefs) }

    private val db by lazy {
        androidx.room.Room.databaseBuilder(
            appContext, AppDatabase::class.java, "notifybridge.db"
        ).addMigrations(*AppDatabase.ALL_MIGRATIONS).build()
    }

    override suspend fun doWork(): Result {
        if (!isOnline()) return Result.retry()
        if (!prefs.isLoggedIn || prefs.deviceId == null) return Result.success()

        val dao = db.pendingNotificationDao()
        val batch = dao.pendingBatch(BATCH_SIZE)
        if (batch.isEmpty()) {
            runCatching { supabase.heartbeat(BuildConfig.VERSION_NAME, enabledApps()) }
            return Result.success()
        }

        val userId = prefs.userId ?: return Result.success()
        val deviceId = prefs.deviceId ?: return Result.success()

        val payloads = batch.map { it.toPayload(userId, deviceId) }
        return try {
            supabase.uploadNotifications(payloads)
            dao.markUploaded(batch.map { it.id })
            runCatching { supabase.heartbeat(BuildConfig.VERSION_NAME, enabledApps()) }
            prefs.lastError = null
            Result.success()
        } catch (e: Exception) {
            dao.incrementRetries(batch.map { it.id })
            prefs.lastError = e.message?.take(200)
            if (runAttemptCount < MAX_ATTEMPTS) Result.retry() else Result.success()
        }
    }

    /** Registry apps that are installed on this phone and not disabled. */
    private fun enabledApps(): List<String> {
        val pm = applicationContext.packageManager
        return AppRegistry.APPS
            .filter { prefs.isAppEnabled(it.packageName) }
            .filter { pkg ->
                runCatching {
                    @Suppress("DEPRECATION")
                    pm.getPackageInfo(pkg.packageName, 0)
                    true
                }.getOrDefault(false)
            }
            .map { it.packageName }
    }

    private fun isOnline(): Boolean {
        val cm = applicationContext.getSystemService(ConnectivityManager::class.java)
            ?: return false
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun PendingNotification.toPayload(userId: String, deviceId: String) =
        NotificationPayload(
            user_id = userId,
            device_id = deviceId,
            sender_name = senderName,
            notification_title = notificationTitle,
            message_preview = messagePreview,
            notification_category = notificationCategory,
            conversation_name = conversationName,
            received_at = epochToIso(receivedAtEpochMs),
            deduplication_key = deduplicationKey,
            is_outgoing = isOutgoing,
            app_package = appPackage,
            app_name = appName,
            category = category,
            conversation_key = conversationKey,
            is_group = isGroup,
            origin = origin,
            activity_category = activityCategory
        )

    private fun epochToIso(epochMs: Long): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date(epochMs))
    }

    companion object {
        const val CHANNEL_ID = "notifybridge_sync"
        private const val PERIODIC_WORK = "notifybridge_periodic_sync"
        private const val ONE_TIME_WORK = "notifybridge_sync_now"
        private const val BATCH_SIZE = 200
        private const val MAX_ATTEMPTS = 10

        /** Periodic sync — minimum interval enforced by WorkManager is 15 min. */
        fun schedulePeriodic(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val request = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC_WORK,
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
        }

        /** Immediate sync attempt after a notification is queued. */
        fun enqueueNow(context: Context) {
            val request = OneTimeWorkRequestBuilder<SyncWorker>()
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build()
                )
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                ONE_TIME_WORK,
                ExistingWorkPolicy.REPLACE,
                request
            )
        }
    }
}
