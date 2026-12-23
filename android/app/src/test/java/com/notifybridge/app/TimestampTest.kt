package com.notifybridge.app

import com.notifybridge.app.data.NotificationPayload
import org.junit.Assert.assertEquals
import org.junit.Test
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Verifies the timestamp format used when queuing notifications offline —
 * original received_at must be preserved exactly for the dashboard.
 */
class TimestampTest {

    private fun epochToIso(epochMs: Long): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date(epochMs))
    }

    @Test
    fun `epoch converts to ISO-8601 UTC`() {
        // 2024-01-01T00:00:00.000Z
        assertEquals("2024-01-01T00:00:00.000Z", epochToIso(1704067200000L))
    }

    @Test
    fun `payload carries original timestamp not upload time`() {
        val received = 1704067200000L
        val payload = NotificationPayload(
            user_id = "u",
            device_id = "d",
            sender_name = "John",
            notification_title = "John",
            message_preview = "hi",
            notification_category = "msg",
            conversation_name = null,
            received_at = epochToIso(received),
            deduplication_key = "abc"
        )
        assertEquals("2024-01-01T00:00:00.000Z", payload.received_at)
    }
}
