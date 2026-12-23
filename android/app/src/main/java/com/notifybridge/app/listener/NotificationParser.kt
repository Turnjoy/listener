package com.notifybridge.app.listener

import android.service.notification.StatusBarNotification
import com.notifybridge.app.listener.Dedup.key as dedupKey

/** Immutable snapshot of what Android exposes about a notification. */
data class ParsedNotification(
    val packageName: String,
    val senderName: String,
    val notificationTitle: String,
    val messagePreview: String?,
    val notificationCategory: String?,
    val conversationName: String?,
    val postTime: Long,
    val deduplicationKey: String
)

/**
 * Pure parsing logic — kept free of Android framework types where possible so
 * it is unit-testable on the JVM.
 */
object NotificationParser {

    private val WHATSAPP_PACKAGES = setOf("com.whatsapp", "com.whatsapp.w4b")

    fun isWhatsAppPackage(pkg: String?): Boolean = pkg in WHATSAPP_PACKAGES

    fun parse(sbn: StatusBarNotification): ParsedNotification? {
        val pkg = sbn.packageName ?: return null
        if (!isWhatsAppPackage(pkg)) return null

        // Skip group summaries / ongoing notifications without content.
        if (sbn.isGroup && sbn.notification.flags and android.app.Notification.FLAG_GROUP_SUMMARY != 0) {
            return null
        }

        val extras = sbn.notification.extras
        val title = extras.getCharSequence(android.app.Notification.EXTRA_TITLE)?.toString().orEmpty()
        val text = extras.getCharSequence(android.app.Notification.EXTRA_TEXT)?.toString()
        val bigText = extras.getCharSequence(android.app.Notification.EXTRA_BIG_TEXT)?.toString()
        val subText = extras.getCharSequence(android.app.Notification.EXTRA_SUB_TEXT)?.toString()
        val category = sbn.notification.category

        // Prefer the richest message text Android exposes (respects the user's
        // "hide sensitive content" setting automatically — if previews are
        // hidden, EXTRA_TEXT simply won't contain the message).
        val preview = listOfNotNull(bigText, text)
            .firstOrNull { !it.isNullOrBlank() }

        // WhatsApp groups: title may be the group name and text "Sender: msg",
        // or MessagingStyle carries per-message senders. Best effort only.
        val messaging = extractMessagingStyleSender(sbn)
        val (sender, conversation) = resolveNames(title, subText, messaging, pkg)

        if (title.isBlank() && preview.isNullOrBlank()) return null

        val postTime = sbn.postTime
        val key = dedupKey(
            listOf(pkg, postTime.toString(), title, preview.orEmpty(), conversation.orEmpty())
        )

        return ParsedNotification(
            packageName = pkg,
            senderName = sender,
            notificationTitle = title,
            messagePreview = preview,
            notificationCategory = category,
            conversationName = conversation,
            postTime = postTime,
            deduplicationKey = key
        )
    }

    /**
     * Best-effort MessagingStyle sender extraction. The messages parcelable
     * array is not part of the stable public extras API, so this uses
     * reflection-free Bundle access and silently returns null on failure.
     */
    private fun extractMessagingStyleSender(sbn: StatusBarNotification): String? {
        return try {
            val messages = sbn.notification.extras
                .getParcelableArray(android.app.Notification.EXTRA_MESSAGES)
                ?: return null
            if (messages.isEmpty()) return null
            // Last message in the style is usually the newest.
            val last = messages.lastOrNull() ?: return null
            val text = last.javaClass.getMethod("getText").invoke(last)?.toString()
            if (text.isNullOrBlank()) return null
            // MessagingStyle text is often "Sender: message" or just the body.
            text.substringBefore(':').trim().takeIf { it.isNotEmpty() && it.length < 60 }
        } catch (e: Exception) {
            null
        }
    }

    private fun resolveNames(
        title: String,
        subText: String?,
        messagingSender: String?,
        pkg: String
    ): Pair<String, String?> {
        val isBusiness = pkg == "com.whatsapp.w4b"
        // WhatsApp DM: title = contact name. Group: title = group name and the
        // actual sender may appear in subText or MessagingStyle.
        val conversation = title.ifBlank { null }
        val sender = messagingSender
            ?: subText?.takeIf { it.isNotBlank() }
            ?: title.ifBlank { "Unknown" }
        return sender to conversation
    }
}
