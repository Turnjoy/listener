package com.notifybridge.app.data

import kotlinx.serialization.Serializable

@Serializable
data class AuthSession(
    val access_token: String,
    val refresh_token: String? = null,
    val expires_in: Long? = null,
    val user: AuthUser? = null
)

@Serializable
data class AuthUser(val id: String)

@Serializable
data class DeviceRow(
    val id: String,
    val user_id: String? = null,
    val installation_id: String? = null,
    val slot_number: Int,
    val display_name: String = "",
    val whatsapp_number: String = "",
    val platform: String = "android",
    val last_seen_at: String? = null,
    val last_sync_at: String? = null
)

/** Payload sent to POST /rest/v1/notifications. */
@Serializable
data class NotificationPayload(
    val user_id: String,
    val device_id: String,
    val sender_name: String,
    val notification_title: String,
    val message_preview: String? = null,
    val notification_category: String? = null,
    val conversation_name: String? = null,
    val received_at: String,
    val deduplication_key: String,
    val is_outgoing: Boolean = false,
    val app_package: String = "com.whatsapp",
    val app_name: String = "WhatsApp",
    val category: String = "message",
    val conversation_key: String = "",
    val is_group: Boolean = false,
    val origin: String = "notification",
    val account_label: String? = null,
    val activity_category: String? = null
)
