package com.notifybridge.app.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.util.UUID

/**
 * All local state lives in EncryptedSharedPreferences (AES256-GCM via Android Keystore).
 * Holds: session tokens, installation identity, assigned device slot, user settings.
 */
class Prefs(context: Context) {

    private val sp: SharedPreferences = run {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "notifybridge_secure",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    // ---- Session ---------------------------------------------------------
    var accessToken: String?
        get() = sp.getString(K_ACCESS, null)
        set(v) = sp.edit().putString(K_ACCESS, v).apply()

    var refreshToken: String?
        get() = sp.getString(K_REFRESH, null)
        set(v) = sp.edit().putString(K_REFRESH, v).apply()

    var tokenExpiresAt: Long
        get() = sp.getLong(K_EXPIRES, 0L)
        set(v) = sp.edit().putLong(K_EXPIRES, v).apply()

    var userId: String?
        get() = sp.getString(K_USER_ID, null)
        set(v) = sp.edit().putString(K_USER_ID, v).apply()

    val isLoggedIn: Boolean get() = accessToken != null && userId != null

    fun clearSession() {
        sp.edit()
            .remove(K_ACCESS).remove(K_REFRESH).remove(K_EXPIRES).remove(K_USER_ID)
            .apply()
    }

    // ---- Installation identity (generated once, never changes) ----------
    val installationId: String
        get() {
            val existing = sp.getString(K_INSTALL_ID, null)
            if (existing != null) return existing
            val id = UUID.randomUUID().toString()
            sp.edit().putString(K_INSTALL_ID, id).apply()
            return id
        }

    // ---- Registered device ----------------------------------------------
    var deviceId: String?
        get() = sp.getString(K_DEVICE_ID, null)
        set(v) = sp.edit().putString(K_DEVICE_ID, v).apply()

    var slotNumber: Int
        get() = sp.getInt(K_SLOT, 0)
        set(v) = sp.edit().putInt(K_SLOT, v).apply()

    var displayName: String
        get() = sp.getString(K_DISPLAY_NAME, "") ?: ""
        set(v) = sp.edit().putString(K_DISPLAY_NAME, v).apply()

    var whatsappNumber: String
        get() = sp.getString(K_WA_NUMBER, "") ?: ""
        set(v) = sp.edit().putString(K_WA_NUMBER, v).apply()

    // ---- Per-app monitoring ------------------------------------------
    /** Packages the user has disabled; everything else is monitored. */
    var disabledApps: Set<String>
        get() = sp.getStringSet(K_DISABLED_APPS, emptySet())?.toSet() ?: emptySet()
        set(v) = sp.edit().putStringSet(K_DISABLED_APPS, v).apply()

    fun isAppEnabled(pkg: String): Boolean = pkg !in disabledApps

    // ---- Settings / health ----------------------------------------------
    var collectionEnabled: Boolean
        get() = sp.getBoolean(K_COLLECTION, true)
        set(v) = sp.edit().putBoolean(K_COLLECTION, v).apply()

    var lastSyncAt: Long
        get() = sp.getLong(K_LAST_SYNC, 0L)
        set(v) = sp.edit().putLong(K_LAST_SYNC, v).apply()

    var lastNotificationAt: Long
        get() = sp.getLong(K_LAST_NOTIF, 0L)
        set(v) = sp.edit().putLong(K_LAST_NOTIF, v).apply()

    var lastError: String?
        get() = sp.getString(K_LAST_ERROR, null)
        set(v) = sp.edit().putString(K_LAST_ERROR, v).apply()

    /** Last accessibility-capture diagnostic stage, shown in Settings. */
    var lastA11yDebug: String?
        get() = sp.getString(K_A11Y_DEBUG, null)
        set(v) = sp.edit().putString(K_A11Y_DEBUG, v).apply()

    fun clearDeviceRegistration() {
        sp.edit()
            .remove(K_DEVICE_ID).remove(K_SLOT)
            .remove(K_DISPLAY_NAME).remove(K_WA_NUMBER)
            .apply()
    }

    companion object {
        private const val K_ACCESS = "access_token"
        private const val K_REFRESH = "refresh_token"
        private const val K_EXPIRES = "token_expires_at"
        private const val K_USER_ID = "user_id"
        private const val K_INSTALL_ID = "installation_id"
        private const val K_DEVICE_ID = "device_id"
        private const val K_SLOT = "slot_number"
        private const val K_DISPLAY_NAME = "display_name"
        private const val K_WA_NUMBER = "whatsapp_number"
        private const val K_COLLECTION = "collection_enabled"
        private const val K_LAST_SYNC = "last_sync_at"
        private const val K_LAST_NOTIF = "last_notification_at"
        private const val K_LAST_ERROR = "last_error"
        private const val K_DISABLED_APPS = "disabled_apps"
        private const val K_A11Y_DEBUG = "last_a11y_debug"
    }
}
