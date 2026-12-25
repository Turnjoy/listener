package com.notifybridge.app.data

import com.notifybridge.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

class SupabaseException(message: String, val code: String? = null) : Exception(message)

/**
 * Minimal Supabase client over OkHttp: GoTrue auth + PostgREST + one RPC.
 * Only the anon key is embedded (BuildConfig); user JWTs are stored encrypted.
 */
class SupabaseClient(private val prefs: Prefs) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val JSON = "application/json".toMediaType()

    // ------------------------------------------------------------------ auth

    suspend fun signUp(email: String, password: String) = withContext(Dispatchers.IO) {
        val resp = request(
            "POST", "/auth/v1/signup",
            body = buildJsonObject {
                put("email", email); put("password", password)
            }.toString(),
            auth = false
        )
        // signup returns either a session or just { user: {...} }.
        val obj = json.parseToJsonElement(resp).jsonObject
        val sessionJson = obj["access_token"]?.jsonPrimitive?.content?.let {
            resp
        } ?: run {
            // No session yet (email confirmation required) — user must sign in.
            null
        }
        sessionJson?.let { persistSession(it) }
        obj["user"]?.jsonObject?.get("id")?.jsonPrimitive?.content
            ?: prefs.userId
    }

    suspend fun signIn(email: String, password: String) = withContext(Dispatchers.IO) {
        val resp = request(
            "POST", "/auth/v1/token?grant_type=password",
            body = buildJsonObject {
                put("email", email); put("password", password)
            }.toString(),
            auth = false
        )
        persistSession(resp)
        prefs.userId
            ?: throw SupabaseException("Sign-in succeeded but no user id returned")
    }

    /** Returns a valid access token, refreshing if expired/near-expiry. */
    private suspend fun validAccessToken(): String {
        val token = prefs.accessToken ?: throw SupabaseException("Not signed in", "AUTH")
        if (prefs.tokenExpiresAt - System.currentTimeMillis() > 60_000) return token

        val refresh = prefs.refreshToken
            ?: throw SupabaseException("Session expired; sign in again", "AUTH")
        val resp = request(
            "POST", "/auth/v1/token?grant_type=refresh_token",
            body = buildJsonObject { put("refresh_token", refresh) }.toString(),
            auth = false
        )
        return try {
            persistSession(resp)
            prefs.accessToken ?: throw SupabaseException("Token refresh failed", "AUTH")
        } catch (e: SupabaseException) {
            prefs.clearSession()
            throw SupabaseException("Session expired; sign in again", "AUTH")
        }
    }

    fun signOut() {
        prefs.clearSession()
        prefs.clearDeviceRegistration()
    }

    private fun persistSession(resp: String) {
        val obj = json.parseToJsonElement(resp).jsonObject
        val accessToken = obj["access_token"]?.jsonPrimitive?.content ?: return
        prefs.accessToken = accessToken
        obj["refresh_token"]?.jsonPrimitive?.content?.let { prefs.refreshToken = it }
        obj["expires_in"]?.jsonPrimitive?.longOrNull?.let {
            prefs.tokenExpiresAt = System.currentTimeMillis() + it * 1000
        }
        obj["user"]?.jsonObject?.let { userObj ->
            userObj["id"]?.jsonPrimitive?.content?.let { prefs.userId = it }
        }
    }

    // ------------------------------------------------------------- devices

    /** Registers this installation; returns assigned DeviceRow. Throws SLOTS_FULL. */
    suspend fun registerDevice(): DeviceRow = withContext(Dispatchers.IO) {
        val resp = request(
            "POST", "/rest/v1/rpc/register_device",
            body = buildJsonObject {
                put("p_installation_id", prefs.installationId)
                put("p_platform", "android")
            }.toString()
        )
        val element = json.parseToJsonElement(resp)
        val obj = if (element is kotlinx.serialization.json.JsonArray) {
            element.firstOrNull()?.jsonObject ?: throw SupabaseException("Empty response")
        } else {
            element.jsonObject
        }
        DeviceRow(
            id = obj["id"]?.jsonPrimitive?.content ?: "",
            user_id = obj["user_id"]?.jsonPrimitive?.content,
            installation_id = obj["installation_id"]?.jsonPrimitive?.content,
            slot_number = obj["slot_number"]?.jsonPrimitive?.intOrNull ?: 1,
            display_name = obj["display_name"]?.jsonPrimitive?.content ?: "",
            whatsapp_number = obj["whatsapp_number"]?.jsonPrimitive?.content ?: "",
            platform = obj["platform"]?.jsonPrimitive?.content ?: "android",
            last_seen_at = obj["last_seen_at"]?.jsonPrimitive?.content,
            last_sync_at = obj["last_sync_at"]?.jsonPrimitive?.content
        )
    }

    suspend fun updateDeviceProfile(displayName: String, whatsappNumber: String) =
        withContext(Dispatchers.IO) {
            val deviceId = prefs.deviceId ?: return@withContext
            request(
                "PATCH", "/rest/v1/devices?id=eq.$deviceId",
                body = buildJsonObject {
                    put("display_name", displayName)
                    put("whatsapp_number", whatsappNumber)
                }.toString(),
                prefer = "return=minimal"
            )
            prefs.displayName = displayName
            prefs.whatsappNumber = whatsappNumber
        }

    suspend fun heartbeat(
        appVersion: String? = null,
        enabledApps: List<String> = emptyList()
    ) = withContext(Dispatchers.IO) {
        val deviceId = prefs.deviceId ?: return@withContext
        runCatching {
            request(
                "PATCH", "/rest/v1/devices?id=eq.$deviceId",
                body = buildJsonObject {
                    put("last_seen_at", nowIso())
                    put("last_sync_at", nowIso())
                    appVersion?.let { put("app_version", it) }
                    if (enabledApps.isNotEmpty()) {
                        putJsonArray("enabled_apps") {
                            enabledApps.forEach { add(kotlinx.serialization.json.JsonPrimitive(it)) }
                        }
                    }
                }.toString(),
                prefer = "return=minimal"
            )
        }
        prefs.lastSyncAt = System.currentTimeMillis()
    }

    suspend fun removeDevice() = withContext(Dispatchers.IO) {
        val deviceId = prefs.deviceId ?: return@withContext
        request("DELETE", "/rest/v1/devices?id=eq.$deviceId")
        prefs.clearDeviceRegistration()
    }

    // --------------------------------------------------------- notifications

    /** Batch-insert payloads; duplicates ignored via unique (user_id, dedup_key). */
    suspend fun uploadNotifications(payloads: List<NotificationPayload>) =
        withContext(Dispatchers.IO) {
            if (payloads.isEmpty()) return@withContext
            val body = kotlinx.serialization.json.buildJsonArray {
                for (p in payloads) {
                    add(kotlinx.serialization.json.buildJsonObject {
                        put("user_id", p.user_id)
                        put("device_id", p.device_id)
                        put("sender_name", p.sender_name)
                        put("notification_title", p.notification_title)
                        p.message_preview?.let { put("message_preview", it) }
                        p.notification_category?.let { put("notification_category", it) }
                        p.conversation_name?.let { put("conversation_name", it) }
                        put("received_at", p.received_at)
                        put("deduplication_key", p.deduplication_key)
                        put("is_outgoing", p.is_outgoing)
                        put("app_package", p.app_package)
                        p.app_name.let { put("app_name", it) }
                        put("category", p.category)
                        put("conversation_key", p.conversation_key)
                        put("is_group", p.is_group)
                        put("origin", p.origin)
                        p.account_label?.let { put("account_label", it) }
                        p.activity_category?.let { put("activity_category", it) }
                    })
                }
            }.toString()
            // Server-side ingestion: enforces auth.uid(), validates device
            // ownership, computes conversation keys, and honours deletion
            // tombstones so stale queued rows cannot resurrect history.
            request(
                "POST",
                "/rest/v1/rpc/ingest_notifications",
                body = buildJsonObject { put("payload", Json.parseToJsonElement(body)) }.toString(),
                prefer = "return=minimal"
            )
        }

    // ------------------------------------------------------------------ http

    private fun nowIso(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date())
    }

    private suspend fun request(
        method: String,
        path: String,
        body: String? = null,
        auth: Boolean = true,
        prefer: String? = null
    ): String = withContext(Dispatchers.IO) {
        val bearer = if (auth) validAccessToken() else null
        rawRequest(method, path, body, bearer, prefer)
    }

    private fun rawRequest(
        method: String,
        path: String,
        body: String?,
        bearer: String?,
        prefer: String?
    ): String {
        if (BuildConfig.SUPABASE_URL.isBlank() || BuildConfig.SUPABASE_ANON_KEY.isBlank()) {
            throw SupabaseException(
                "Supabase is not configured. See android/local.properties.example"
            )
        }
        val req = Request.Builder()
            .url(BuildConfig.SUPABASE_URL.trimEnd('/') + path)
            .header("apikey", BuildConfig.SUPABASE_ANON_KEY)
            .header("Content-Type", "application/json")
            .apply {
                if (bearer != null) header("Authorization", "Bearer $bearer")
                if (prefer != null) header("Prefer", prefer)
            }
            .method(method, body?.toRequestBody(JSON))
            .build()

        client.newCall(req).execute().use { resp ->
            val text = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                if (text.contains("SLOTS_FULL")) {
                    throw SupabaseException("All 3 device slots are registered", "SLOTS_FULL")
                }
                if (resp.code == 401 && bearer != null) {
                    prefs.clearSession()
                    throw SupabaseException("Session expired; sign in again", "AUTH")
                }
                throw SupabaseException("HTTP ${resp.code}: ${text.take(200)}")
            }
            return text
        }
    }
}
