package com.notifybridge.app.listener

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.notifybridge.app.data.Prefs
import com.notifybridge.app.db.AppDatabase
import com.notifybridge.app.db.PendingNotification
import com.notifybridge.app.sync.SyncWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Captures notifications posted by WhatsApp / WhatsApp Business and queues
 * them locally for upload. Only fields Android exposes through the
 * notification are recorded — nothing is read from WhatsApp's private data.
 */
class WhatsAppNotificationListener : NotificationListenerService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val db by lazy {
        androidx.room.Room.databaseBuilder(
            applicationContext, AppDatabase::class.java, "notifybridge.db"
        ).addMigrations(AppDatabase.MIGRATION_1_2).build()
    }

    private val prefs by lazy { Prefs(applicationContext) }

    override fun onListenerConnected() {
        super.onListenerConnected()
        SyncWorker.schedulePeriodic(applicationContext)
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val parsed = NotificationParser.parse(sbn) ?: return
        if (!prefs.collectionEnabled) return
        val userId = prefs.userId ?: return
        val deviceId = prefs.deviceId ?: return

        prefs.lastNotificationAt = parsed.postTime

        scope.launch {
            val rowId = db.pendingNotificationDao().insertIfNew(
                PendingNotification(
                    deduplicationKey = parsed.deduplicationKey,
                    userId = userId,
                    deviceId = deviceId,
                    senderName = parsed.senderName,
                    notificationTitle = parsed.notificationTitle,
                    messagePreview = parsed.messagePreview,
                    notificationCategory = parsed.notificationCategory,
                    conversationName = parsed.conversationName,
                    receivedAtEpochMs = parsed.postTime
                )
            )
            if (rowId >= 0) {
                SyncWorker.enqueueNow(applicationContext)
            }
        }
    }
}
