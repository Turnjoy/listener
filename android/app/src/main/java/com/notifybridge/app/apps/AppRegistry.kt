package com.notifybridge.app.apps

/**
 * Registry of supported applications. Each entry maps an Android package
 * name to a display name, store category and whether it is primarily a
 * messaging app (affects how uncategorised notifications are classified).
 *
 * Notification parsing stays generic — Android's NotificationListener
 * exposes the same extras for every app. What differs is content
 * availability, documented per app in documentation/APP_COMPAT.md.
 */
data class AppInfo(
    val packageName: String,
    val name: String,
    /** messaging | social | dating | professional */
    val storeCategory: String,
    /** true when the app is primarily a messenger (uncategorised -> message) */
    val messaging: Boolean
)

object AppRegistry {

    val APPS: List<AppInfo> = listOf(
        // ---- Messaging -------------------------------------------------
        AppInfo("com.whatsapp", "WhatsApp", "messaging", true),
        AppInfo("com.whatsapp.w4b", "WhatsApp Business", "messaging", true),
        AppInfo("org.telegram.messenger", "Telegram", "messaging", true),
        AppInfo("org.thunderdog.challegram", "Telegram X", "messaging", true),
        AppInfo("org.signal.android", "Signal", "messaging", true),
        AppInfo("com.viber.voip", "Viber", "messaging", true),
        AppInfo("jp.naver.line.android", "LINE", "messaging", true),
        AppInfo("com.tencent.mm", "WeChat", "messaging", true),
        AppInfo("com.skype.raider", "Skype", "messaging", true),
        // ---- Social ----------------------------------------------------
        AppInfo("com.facebook.orca", "Messenger", "social", true),
        AppInfo("com.instagram.android", "Instagram", "social", false),
        AppInfo("com.snapchat.android", "Snapchat", "social", false),
        AppInfo("com.twitter.android", "X (Twitter)", "social", false),
        AppInfo("com.zhiliaoapp.musically", "TikTok", "social", false),
        AppInfo("com.discord", "Discord", "social", true),
        AppInfo("com.reddit.frontpage", "Reddit", "social", false),
        // ---- Dating / friendship ---------------------------------------
        AppInfo("com.badoo.mobile", "Badoo", "dating", false),
        AppInfo("com.tinder", "Tinder", "dating", false),
        AppInfo("com.bumble.app", "Bumble", "dating", false),
        AppInfo("co.hinge.android", "Hinge", "dating", false),
        AppInfo("com.okcupid.okcupid", "OkCupid", "dating", false),
        AppInfo("com.pof.android", "Plenty of Fish", "dating", false),
        AppInfo("com.grindr.android", "Grindr", "dating", false),
        // ---- Professional ----------------------------------------------
        AppInfo("com.linkedin.android", "LinkedIn", "professional", true),
        AppInfo("com.google.android.apps.chat", "Google Chat", "professional", true),
        AppInfo("com.microsoft.teams", "Microsoft Teams", "professional", true),
        AppInfo("com.Slack", "Slack", "professional", true),
    )

    private val byPackage = APPS.associateBy { it.packageName }

    fun info(pkg: String?): AppInfo? = pkg?.let { byPackage[it] }

    fun isSupported(pkg: String?): Boolean = pkg != null && byPackage.containsKey(pkg)

    /** Fallback info for packages not in the registry (still collected). */
    fun fallback(pkg: String): AppInfo =
        AppInfo(pkg, pkg.substringAfterLast('.'), "other", true)

    /** All package names the listener should accept. */
    val supportedPackages: Set<String> = byPackage.keys

    /**
     * Map an Android notification category + app type to our coarse
     * category: message | activity | call.
     */
    fun categoryFor(androidCategory: String?, app: AppInfo): String = when {
        androidCategory == "call" || androidCategory == "voip" -> "call"
        androidCategory == "msg" || androidCategory == "email" -> "message"
        app.messaging -> "message"
        else -> "activity"
    }
}
