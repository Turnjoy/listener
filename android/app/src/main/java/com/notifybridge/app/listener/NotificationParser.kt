package com.notifybridge.app.listener

import android.service.notification.StatusBarNotification
import com.notifybridge.app.apps.AppRegistry
import com.notifybridge.app.listener.Dedup.key as dedupKey

/** Immutable snapshot of what Android exposes about a notification. */
data class ParsedNotification(
    val packageName: String,
    val appName: String,
    val category: String,
    val senderName: String,
    val notificationTitle: String,
    val messagePreview: String?,
    val notificationCategory: String?,
    val conversationName: String?,
    val isGroup: Boolean,
    val conversationKey: String,
    val postTime: Long,
    val deduplicationKey: String,
    val activityCategory: String? = null
)

/**
 * Pure parsing logic — kept free of Android framework types where possible so
 * it is unit-testable on the JVM.
 */
object NotificationParser {

    private val WHATSAPP_PACKAGES = setOf("com.whatsapp", "com.whatsapp.w4b")

    fun isWhatsAppPackage(pkg: String?): Boolean = pkg in WHATSAPP_PACKAGES

    /** All packages the registry knows how to classify. */
    fun isSupportedPackage(pkg: String?): Boolean = AppRegistry.isSupported(pkg)

    /**
     * Stable conversation identity — MUST match the formula used by
     * public.ingest_notifications / conversation_summaries in Supabase:
     *   app_package | account_label | lower(display name)
     */
    fun conversationKey(pkg: String, accountLabel: String?, name: String): String =
        "$pkg|${accountLabel?.trim().orEmpty()}|${name.trim().lowercase()}"

    fun parse(sbn: StatusBarNotification): ParsedNotification? {
        val pkg = sbn.packageName ?: return null
        if (!AppRegistry.isSupported(pkg)) return null

        // Skip group summaries / ongoing notifications without content.
        if (sbn.isGroup && sbn.notification.flags and android.app.Notification.FLAG_GROUP_SUMMARY != 0) {
            return null
        }

        val extras = sbn.notification.extras
        val title = extras.getCharSequence(android.app.Notification.EXTRA_TITLE)?.toString().orEmpty()
        val text = extras.getCharSequence(android.app.Notification.EXTRA_TEXT)?.toString()
        val bigText = extras.getCharSequence(android.app.Notification.EXTRA_BIG_TEXT)?.toString()
        val subText = extras.getCharSequence(android.app.Notification.EXTRA_SUB_TEXT)?.toString()
        // MessagingStyle notifications carry the conversation (group or DM)
        // title separately from EXTRA_TITLE, which is the latest sender.
        val convTitle = extras
            .getCharSequence(android.app.Notification.EXTRA_CONVERSATION_TITLE)
            ?.toString()?.trim()?.takeIf { it.isNotEmpty() }
        val androidCategory = sbn.notification.category

        // Prefer the richest message text Android exposes (respects the user's
        // "hide sensitive content" setting automatically — if previews are
        // hidden, EXTRA_TEXT simply won't contain the message).
        val preview = listOfNotNull(bigText, text)
            .firstOrNull { !it.isNullOrBlank() }

        // WhatsApp groups: title may be the group name and text "Sender: msg",
        // or MessagingStyle carries per-message senders. Best effort only.
        val messaging = extractMessagingStyleSender(sbn)
        var (sender, conversation) = resolveNames(title, subText, messaging, pkg)

        if (title.isBlank() && preview.isNullOrBlank()) return null

        val app = AppRegistry.info(pkg) ?: AppRegistry.fallback(pkg)
        val nbCategory = AppRegistry.categoryFor(androidCategory, app)

        // Group conversation: MessagingStyle with multiple messages, a
        // conversation title that differs from the sender title, or group subText.
        // NOTE: convTitle == title is normal for 1:1 chats — not a group signal.
        var isGroup = run {
            val msgs = try {
                sbn.notification.extras
                    .getParcelableArray(android.app.Notification.EXTRA_MESSAGES)
            } catch (e: Exception) { null }
            (msgs?.size ?: 0) > 1
        }

        if (convTitle != null && convTitle != title) {
            isGroup = true
            sender = messaging
                ?: senderFromText(text)
                ?: subText?.takeIf { it.isNotBlank() }
                ?: title.ifBlank { "Unknown" }
            conversation = convTitle
        } else if (convTitle != null) {
            conversation = convTitle
        } else if (!subText.isNullOrBlank() && subText != title && (isWhatsAppPackage(pkg) || sbn.isGroup)) {
            isGroup = true
            sender = title.ifBlank { "Unknown" }
            conversation = subText
        }

        // WhatsApp group notifications embed a volatile suffix in the title:
        //   "Group Name (5 messages): ~ SenderName"
        //   "Group Name (5 messages)"
        //   "Group Name: ~ SenderName"
        // The count changes on every message and the sender rotates, which
        // would otherwise create a new conversation key per update. Strip it
        // so the group name stays the stable identity and the real sender is
        // recovered from the raw title.
        if (isGroup) {
            val convSplit = splitGroupTitle(conversation?.ifBlank { null } ?: title)
            val titleSplit = splitGroupTitle(title)
            conversation = convSplit.first
            sender = titleSplit.second
                ?: convSplit.second
                ?: splitGroupTitle(sender).second
                ?: sender
            // If the sender still looks like a dirty group title, label it
            // with the group name rather than the whole noisy string.
            if (Regex("""\(\d+\s+messages?\)""").containsMatchIn(sender)) {
                sender = conversation
            }
        }

        // Stable conversation key anchor: if group, always key on the group name (conversation) so all members share 1 thread.
        val threadName = if (isGroup && !conversation.isNullOrBlank()) conversation!! else (conversation?.ifBlank { null } ?: sender)
        val key = conversationKey(pkg, null, threadName)

        val postTime = sbn.postTime
        val dedup = dedupKey(
            listOf(pkg, postTime.toString(), title, preview.orEmpty(), threadName, nbCategory)
        )

        return ParsedNotification(
            packageName = pkg,
            appName = app.name,
            category = nbCategory,
            senderName = sender,
            notificationTitle = title,
            messagePreview = preview,
            notificationCategory = androidCategory,
            conversationName = conversation,
            isGroup = isGroup,
            conversationKey = key,
            postTime = postTime,
            deduplicationKey = dedup,
            activityCategory = activityCategory(nbCategory, title, preview)
        )
    }

    /**
     * Best-effort subtype for non-message notifications (likes, matches,
     * follows, profile views, comments, mentions). Keyword heuristics only —
     * returns null when nothing matches so the UI shows a generic "activity".
     */
    private fun activityCategory(category: String, title: String, preview: String?): String? {
        if (category == "message") return null
        val hay = "$title ${preview.orEmpty()}".lowercase()
        return when {
            Regex("\\b(match|it'?s a match|new match)\\b").containsMatchIn(hay) -> "match"
            Regex("\\b(lik(ed|es)|superlike|boost)\\b").containsMatchIn(hay) -> "like"
            Regex("\\b(follow(ed|s|ing)?|friend request|connection request)\\b").containsMatchIn(hay) -> "follow"
            Regex("\\b(viewed your profile|profile view|looked at your)\\b").containsMatchIn(hay) -> "profile_view"
            Regex("\\b(comment(ed)?|replied to your|mentioned you|mention)\\b").containsMatchIn(hay) -> "comment"
            category == "call" -> "call"
            else -> "other"
        }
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
            // MessagingStyle Message carries an explicit sender (a Person)
            // for groups — read its name, not toString().
            val senderObj = runCatching {
                last.javaClass.getMethod("getSender").invoke(last)
            }.getOrNull()
            val sender = senderObj?.let { p ->
                runCatching {
                    p.javaClass.getMethod("getName").invoke(p)?.toString()
                }.getOrNull()?.trim()?.takeIf { it.isNotEmpty() }
            }
            if (sender != null) return sender
            val text = last.javaClass.getMethod("getText").invoke(last)?.toString()
            if (text.isNullOrBlank()) return null
            // MessagingStyle text is often "Sender: message" or just the body.
            text.substringBefore(':').trim().takeIf { it.isNotEmpty() && it.length < 60 }
        } catch (e: Exception) {
            null
        }
    }

    /** WhatsApp group title forms:
     *  "Group (5 messages): ~ Sender" / "Group (5 messages)" /
     *  "Group: ~ Sender" / "Group". */
    // WhatsApp inserts U+202F (narrow no-break space) after "~" — include it
    // and other unicode spaces in the whitespace class.
    private val GROUP_COUNT_SENDER = Regex("""^(.*?)\s*\(\d+\s+messages?\)\s*:\s*~?[\s\u00A0\u202F]*(.+)$""")
    private val GROUP_COUNT_ONLY = Regex("""^(.*?)\s*\(\d+\s+messages?\)\s*$""")
    private val GROUP_SENDER_SUFFIX = Regex("""^(.*?)\s*:\s*~[\s\u00A0\u202F]+(.+)$""")

    /**
     * Splits a WhatsApp group notification title into (groupName, sender?).
     * Returns the input as name when no volatile suffix is present.
     */
    private fun splitGroupTitle(raw: String): Pair<String, String?> {
        GROUP_COUNT_SENDER.find(raw)?.let { m ->
            return m.groupValues[1].trim() to m.groupValues[2].trim().ifEmpty { null }
        }
        GROUP_COUNT_ONLY.find(raw)?.let { m ->
            return m.groupValues[1].trim() to null
        }
        GROUP_SENDER_SUFFIX.find(raw)?.let { m ->
            return m.groupValues[1].trim() to m.groupValues[2].trim().ifEmpty { null }
        }
        return raw to null
    }

    /** Extract "Sender:" prefix from group message text like "John: hey". */
    private fun senderFromText(text: String?): String? {
        if (text.isNullOrBlank()) return null
        val firstLine = text.lineSequence().firstOrNull()?.trim() ?: return null
        val idx = firstLine.indexOf(':')
        if (idx <= 0 || idx > 60) return null
        return firstLine.substring(0, idx).trim().takeIf { it.isNotEmpty() }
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
