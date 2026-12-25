package com.notifybridge.app.listener

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.notifybridge.app.apps.AppRegistry
import com.notifybridge.app.data.Prefs
import com.notifybridge.app.db.AppDatabase
import com.notifybridge.app.db.PendingNotification
import com.notifybridge.app.sync.SyncWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Captures messages the phone owner SENDS in WhatsApp. NotificationListener
 * only sees incoming notifications, so replies are invisible to it; this
 * service reads the WhatsApp chat screen instead.
 *
 * Detection is heuristic: WhatsApp renders outgoing bubbles on the right
 * side of the screen, so a message_text node whose centre is right of ~58%
 * of the display width is treated as outgoing. Only outgoing messages are
 * queued — incoming ones are already captured by the notification listener,
 * and capturing both would produce duplicates.
 */
class WhatsAppAccessibilityService : AccessibilityService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val db by lazy {
        androidx.room.Room.databaseBuilder(
            applicationContext, AppDatabase::class.java, "notifybridge.db"
        ).addMigrations(*AppDatabase.ALL_MIGRATIONS).build()
    }

    private val prefs by lazy { Prefs(applicationContext) }

    /** signature -> last seen timestamp, for in-memory dedup across events. */
    private val seen = LinkedHashMap<String, Long>()

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        val pkg = event.packageName?.toString() ?: return
        if (!NotificationParser.isWhatsAppPackage(pkg)) return
        if (!prefs.collectionEnabled) return
        val userId = prefs.userId ?: return
        val deviceId = prefs.deviceId ?: return

        val root = rootInActiveWindow ?: return
        try {
            scan(root, pkg, event.eventTime, userId, deviceId)
        } finally {
            root.recycle()
        }
    }

    override fun onInterrupt() = Unit

    private fun scan(
        root: AccessibilityNodeInfo,
        pkg: String,
        eventTime: Long,
        userId: String,
        deviceId: String
    ) {
        val chat = findChatTitle(root) ?: return
        val screenWidth = resources.displayMetrics.widthPixels
        val outgoingThreshold = screenWidth * OUTGOING_RATIO

        val texts = mutableListOf<AccessibilityNodeInfo>()
        collectMessageTexts(root, texts)
        if (texts.isEmpty()) return

        val now = System.currentTimeMillis()
        evictSeen(now)

        for (node in texts) {
            val text = nodeText(node)
            val bounds = Rect()
            node.getBoundsInScreen(bounds)
            node.recycle()
            // Outgoing bubbles sit on the right side of the chat.
            if (bounds.centerX() <= outgoingThreshold) continue
            if (text.isNullOrBlank() || text.length > MAX_TEXT_LEN) continue

            val signature = "$chat|$text"
            val lastSeenAt = seen[signature]
            if (lastSeenAt != null && now - lastSeenAt < DEDUP_WINDOW_MS) continue
            seen[signature] = now
            if (seen.size > SEEN_CAP) {
                val it = seen.entries.iterator()
                it.next()
                it.remove()
            }

            val receivedAt = if (eventTime > 0) eventTime else now
            scope.launch {
                val rowId = db.pendingNotificationDao().insertIfNew(
                    PendingNotification(
                        deduplicationKey = Dedup.key(
                            listOf("a11y", pkg, chat, text, receivedAt.toString())
                        ),
                        userId = userId,
                        deviceId = deviceId,
                        senderName = chat,
                        notificationTitle = chat,
                        messagePreview = text,
                        notificationCategory = "msg",
                        conversationName = chat,
                        receivedAtEpochMs = receivedAt,
                        isOutgoing = true,
                        appPackage = pkg,
                        appName = AppRegistry.info(pkg)?.name ?: "WhatsApp",
                        category = "message",
                        conversationKey = NotificationParser.conversationKey(pkg, null, chat),
                        isGroup = false,
                        origin = "accessibility"
                    )
                )
                if (rowId >= 0) SyncWorker.enqueueNow(applicationContext)
            }
        }
    }

    private fun nodeText(node: AccessibilityNodeInfo): String? =
        node.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }

    /** Depth-first search for the chat header title. */
    private fun findChatTitle(root: AccessibilityNodeInfo): String? {
        val candidates = mutableListOf<AccessibilityNodeInfo>()
        collectByIdContains(root, candidates, CHAT_TITLE_IDS)
        for (n in candidates) {
            val t = nodeText(n)
            n.recycle()
            if (t != null && t.length in 1..80) return t
        }
        return null
    }

    private fun collectByIdContains(
        node: AccessibilityNodeInfo,
        out: MutableList<AccessibilityNodeInfo>,
        ids: List<String>
    ) {
        val id = node.viewIdResourceName ?: ""
        if (ids.any { id.contains(it) }) {
            out.add(AccessibilityNodeInfo.obtain(node))
        }
        for (i in 0 until node.childCount) {
            node.getChild(i)?.let { child ->
                collectByIdContains(child, out, ids)
                child.recycle()
            }
        }
    }

    private fun collectMessageTexts(
        node: AccessibilityNodeInfo,
        out: MutableList<AccessibilityNodeInfo>
    ) {
        val id = node.viewIdResourceName ?: ""
        if (id.endsWith(":id/message_text")) {
            out.add(AccessibilityNodeInfo.obtain(node))
            return // don't descend — text nodes have no message children
        }
        for (i in 0 until node.childCount) {
            node.getChild(i)?.let { child ->
                collectMessageTexts(child, out)
                child.recycle()
            }
        }
    }

    private fun evictSeen(now: Long) {
        val cutoff = now - DEDUP_WINDOW_MS * 2
        val it = seen.entries.iterator()
        while (it.hasNext()) {
            if (it.next().value < cutoff) it.remove()
        }
    }

    companion object {
        /** Fraction of screen width; outgoing bubbles start right of this. */
        private const val OUTGOING_RATIO = 0.58f
        private const val DEDUP_WINDOW_MS = 90_000L
        private const val SEEN_CAP = 1000
        private const val MAX_TEXT_LEN = 4000
        private val CHAT_TITLE_IDS = listOf(
            "conversation_contact_name",
            "contact_picker_row_name",
            "toolbar_title"
        )
    }
}
