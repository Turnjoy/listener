package com.notifybridge.app

import com.notifybridge.app.listener.Dedup
import com.notifybridge.app.listener.NotificationParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationParserTest {

    @Test
    fun `whatsapp packages are accepted`() {
        assertTrue(NotificationParser.isWhatsAppPackage("com.whatsapp"))
        assertTrue(NotificationParser.isWhatsAppPackage("com.whatsapp.w4b"))
    }

    @Test
    fun `non-whatsapp packages are rejected`() {
        assertFalse(NotificationParser.isWhatsAppPackage("com.telegram.messenger"))
        assertFalse(NotificationParser.isWhatsAppPackage("com.facebook.orca"))
        assertFalse(NotificationParser.isWhatsAppPackage(null))
        assertFalse(NotificationParser.isWhatsAppPackage("com.whatsapp.plus"))
    }

    @Test
    fun `registry packages are supported`() {
        assertTrue(NotificationParser.isSupportedPackage("com.whatsapp"))
        assertTrue(NotificationParser.isSupportedPackage("org.telegram.messenger"))
        assertTrue(NotificationParser.isSupportedPackage("com.badoo.mobile"))
        assertTrue(NotificationParser.isSupportedPackage("com.Slack"))
    }

    @Test
    fun `unknown packages are not supported`() {
        assertFalse(NotificationParser.isSupportedPackage("com.example.random"))
        assertFalse(NotificationParser.isSupportedPackage(null))
    }

    @Test
    fun `conversation key separates apps and accounts`() {
        val wa = NotificationParser.conversationKey("com.whatsapp", null, "John")
        val tg = NotificationParser.conversationKey("org.telegram.messenger", null, "John")
        val waAcct = NotificationParser.conversationKey("com.whatsapp", "work", "John")
        assertNotEquals(wa, tg)
        assertNotEquals(wa, waAcct)
        assertEquals("com.whatsapp||john", wa)
    }
}

class DedupTest {

    @Test
    fun `same inputs produce same key`() {
        val parts = listOf("com.whatsapp", "1700000000000", "John", "hello", "")
        assertEquals(Dedup.key(parts), Dedup.key(parts))
    }

    @Test
    fun `different content produces different key`() {
        val a = Dedup.key(listOf("com.whatsapp", "1", "John", "hi", ""))
        val b = Dedup.key(listOf("com.whatsapp", "1", "John", "bye", ""))
        assertNotEquals(a, b)
    }

    @Test
    fun `key is a 64-char hex sha256`() {
        val key = Dedup.key(listOf("x"))
        assertEquals(64, key.length)
        assertTrue(key.all { it in "0123456789abcdef" })
    }

    @Test
    fun `field order matters - no collisions from reordering`() {
        val a = Dedup.key(listOf("com.whatsapp", "John", "hello"))
        val b = Dedup.key(listOf("John", "com.whatsapp", "hello"))
        assertNotEquals(a, b)
    }
}
