package com.notifybridge.app.db

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

/** A captured notification waiting to be uploaded (or already uploaded). */
@Entity(tableName = "pending_notifications")
data class PendingNotification(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val deduplicationKey: String,
    val userId: String,
    val deviceId: String,
    val senderName: String,
    val notificationTitle: String,
    val messagePreview: String?,
    val notificationCategory: String?,
    val conversationName: String?,
    val receivedAtEpochMs: Long,
    val isOutgoing: Boolean = false,
    val uploaded: Boolean = false,
    val retryCount: Int = 0,
    val createdAt: Long = System.currentTimeMillis()
)

@Dao
interface PendingNotificationDao {

    /** Returns row id, or -1 if the dedup key already exists. */
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertIfNew(item: PendingNotification): Long

    @Query("SELECT * FROM pending_notifications WHERE uploaded = 0 ORDER BY createdAt ASC LIMIT :limit")
    suspend fun pendingBatch(limit: Int): List<PendingNotification>

    @Query("SELECT COUNT(*) FROM pending_notifications WHERE uploaded = 0")
    fun pendingCount(): Flow<Int>

    @Query("UPDATE pending_notifications SET uploaded = 1 WHERE id IN (:ids)")
    suspend fun markUploaded(ids: List<Long>)

    @Query("UPDATE pending_notifications SET retryCount = retryCount + 1 WHERE id IN (:ids)")
    suspend fun incrementRetries(ids: List<Long>)

    /** Drop old uploaded rows to keep the local DB small. */
    @Query("DELETE FROM pending_notifications WHERE uploaded = 1 AND createdAt < :before")
    suspend fun purgeUploadedBefore(before: Long): Int
}

@Database(entities = [PendingNotification::class], version = 2, exportSchema = false)
abstract class AppDatabase : RoomDatabase() {
    abstract fun pendingNotificationDao(): PendingNotificationDao

    companion object {
        val MIGRATION_1_2 = androidx.room.migration.Migration(1, 2) { db ->
            db.execSQL(
                "ALTER TABLE pending_notifications ADD COLUMN isOutgoing INTEGER NOT NULL DEFAULT 0"
            )
        }
    }
}
