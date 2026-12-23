package com.notifybridge.app.listener

import java.security.MessageDigest

/** Pure deduplication-key generation (JVM-testable, no Android deps). */
object Dedup {
    fun key(parts: List<String>): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val input = parts.joinToString("|").toByteArray(Charsets.UTF_8)
        return digest.digest(input).joinToString("") { "%02x".format(it) }
    }
}
