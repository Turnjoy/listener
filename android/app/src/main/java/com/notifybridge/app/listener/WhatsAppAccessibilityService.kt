package com.notifybridge.app.listener

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.util.Log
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
        diag("event type=${event.eventType} pkg=$pkg")
        if (!prefs.collectionEnabled) { diag("skip: collection disabled"); return }
        val userId = prefs.userId ?: run { diag("skip: not logged in"); return }
        val deviceId = prefs.deviceId ?: run { diag("skip: no device"); return }

        val root = rootInActiveWindow ?: run { diag("skip: no root window"); return }
        try {
            scan(root, pkg, event.eventTime, userId, deviceId)
        } finally {
            root.recycle()
        }
    }

    /** Log to logcat AND keep the last stage in prefs so it shows in the UI. */
    private fun diag(msg: String) {
        Log.i(TAG, msg)
        runCatching { prefs.lastA11yDebug = "$msg @ ${System.currentTimeMillis()}" }
    }

    override fun onInterrupt() = Unit

    private fun scan(
        root: AccessibilityNodeInfo,
        pkg: String,
        eventTime: Long,
        userId: String,
        deviceId: String
    ) {
        val chat = findChatTitle(root) ?: run { diag("no chat title found"); return }
        val screenWidth = resources.displayMetrics.widthPixels

        val texts = mutableListOf<AccessibilityNodeInfo>()
        collectMessageTexts(root, texts)
        diag("chat='$chat' message_nodes=${texts.size} width=$screenWidth")
        if (texts.isEmpty()) {
            // Dump candidate view ids so we can see WhatsApp's actual ids.
            val ids = mutableListOf<String>()
            collectIds(root, ids)
            diag("no message_text nodes; ids=" + ids.take(40).joinToString(","))
            return
        }

        var outgoingSeen = 0
        val now = System.currentTimeMillis()
        evictSeen(now)

        for (node in texts) {
            val text = nodeText(node)
            val id = node.viewIdResourceName
            // Outgoing bubbles hug the right edge; check the bubble
            // container, not the text node — long messages made the old
            // text-center heuristic unreliable.
            val outgoing = isOutgoingBubble(node, screenWidth)
            node.recycle()
            if (!outgoing) continue
            outgoingSeen++
            if (text.isNullOrBlank() || text.length > MAX_TEXT_LEN) {
                diag("outgoing node skipped: blank/too-long id=$id")
                continue
            }

            val signature = "$chat|$text"
            val lastSeenAt = seen[signature]
            if (lastSeenAt != null && now - lastSeenAt < DEDUP_WINDOW_MS) {
                diag("dedup skip: '$text'")
                continue
            }
            seen[signature] = now
            if (seen.size > SEEN_CAP) {
                val it = seen.entries.iterator()
                it.next()
                it.remove()
            }

            val receivedAt = if (eventTime > 0) eventTime else now
            diag("queue outgoing in '$chat': '${text.take(40)}'")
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
                if (rowId >= 0) {
                    diag("queued rowId=$rowId, sync enqueued")
                    SyncWorker.enqueueNow(applicationContext)
                } else {
                    diag("insert ignored (duplicate)")
                }
            }
        }
        diag("scan done: outgoingSeen=$outgoingSeen")
    }

    /**
     * True when the message bubble containing [textNode] is right-aligned
     * (outgoing). Climbs ancestors to the deepest container at least ~20% of
     * screen width — the bubble — and requires its right edge past ~80% of
     * the width with left edge past ~12% (excludes full-width rows and
     * left-aligned incoming bubbles). Falls back to the text node's own
     * centre when no wide ancestor exists.
     */
    private fun isOutgoingBubble(textNode: AccessibilityNodeInfo, widthPx: Int): Boolean {
        var cur = AccessibilityNodeInfo.obtain(textNode)
        try {
            repeat(8) {
                val b = Rect()
                cur.getBoundsInScreen(b)
                if (b.width() >= widthPx * 0.20) {
                    return b.right > widthPx * 0.80 && b.left > widthPx * 0.12
                }
                val parent = cur.parent
                if (parent == null) {
                    val tb = Rect()
                    textNode.getBoundsInScreen(tb)
                    return tb.centerX() > widthPx * OUTGOING_RATIO
                }
                cur.recycle()
                cur = parent
            }
            return false
        } finally {
            runCatching { cur.recycle() }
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

    /** Collect view-id resource names that look message-related (diagnostics). */
    private fun collectIds(node: AccessibilityNodeInfo, out: MutableList<String>) {
        val id = node.viewIdResourceName
        if (id != null && (id.contains("message") || id.contains("text") || id.contains("bubble"))) {
            out.add(id.substringAfterLast('/'))
        }
        for (i in 0 until node.childCount) {
            node.getChild(i)?.let { child ->
                collectIds(child, out)
                child.recycle()
            }
        }
    }

    private fun collectMessageTexts(
        node: AccessibilityNodeInfo,
        out: MutableList<AccessibilityNodeInfo>
    ) {
        val id = node.viewIdResourceName ?: ""
        val text = node.text?.toString()
        if (!text.isNullOrBlank() && (id.endsWith(":id/message_text") || id.contains("message") || node.className?.toString()?.contains("TextView") == true)) {
            if (text.length <= MAX_TEXT_LEN) {
                out.add(AccessibilityNodeInfo.obtain(node))
            }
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
        private const val TAG = "NotifyBridgeA11y"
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
