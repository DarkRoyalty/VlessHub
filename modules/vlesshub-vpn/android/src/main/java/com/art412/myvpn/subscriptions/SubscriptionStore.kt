package com.art412.myvpn.subscriptions

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.first
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.UUID

private val Context.subscriptionDataStore by preferencesDataStore(name = "subscription_catalog")

data class SubscriptionSource(
  val id: String,
  val name: String,
  val url: String,
  val createdAt: Long,
  val lastSyncAt: Long? = null,
  val lastSha256: String? = null,
  val lastError: String? = null
)

data class SnapshotMetadata(
  val sourceId: String,
  val sha256: String,
  val sizeBytes: Long,
  val createdAt: Long,
  val fileName: String
)

class SubscriptionStore(private val context: Context) {
  private val sourcesKey = stringPreferencesKey("sources_v1")
  private val snapshotsKey = stringPreferencesKey("snapshots_v1")
  private val archive = File(context.filesDir, "subscription_archive")

  suspend fun listSources(): List<SubscriptionSource> {
    val raw = context.subscriptionDataStore.data.first()[sourcesKey] ?: "[]"
    val array = JSONArray(raw)
    return (0 until array.length()).map { i ->
      val o = array.getJSONObject(i)
      SubscriptionSource(
        id = o.getString("id"), name = o.getString("name"), url = o.getString("url"),
        createdAt = o.getLong("createdAt"),
        lastSyncAt = o.optLong("lastSyncAt").takeIf { it > 0 },
        lastSha256 = o.optString("lastSha256").takeIf { it.isNotBlank() },
        lastError = o.optString("lastError").takeIf { it.isNotBlank() }
      )
    }
  }

  suspend fun addSource(name: String, url: String): SubscriptionSource {
    val cleanName = name.trim().ifBlank { "Источник" }.take(80)
    val cleanUrl = validateUrl(url)
    val current = listSources()
    require(current.none { it.url == cleanUrl }) { "Этот URL уже добавлен" }
    require(current.size < 100) { "Достигнут лимит в 100 источников" }
    val source = SubscriptionSource(UUID.randomUUID().toString(), cleanName, cleanUrl, System.currentTimeMillis())
    writeSources(current + source)
    return source
  }

  suspend fun renameSource(id: String, name: String) {
    val clean = name.trim()
    require(clean.isNotBlank() && clean.length <= 80) { "Название должно содержать от 1 до 80 символов" }
    val current = listSources()
    require(current.any { it.id == id }) { "Источник не найден" }
    writeSources(current.map { if (it.id == id) it.copy(name = clean) else it })
  }

  suspend fun updateSource(id: String, name: String, url: String) {
    val cleanName = name.trim()
    require(cleanName.isNotBlank() && cleanName.length <= 80) { "Название должно содержать от 1 до 80 символов" }
    val cleanUrl = validateUrl(url)
    val current = listSources()
    require(current.any { it.id == id }) { "Источник не найден" }
    require(current.none { it.id != id && it.url == cleanUrl }) { "Этот URL уже добавлен" }
    writeSources(current.map { if (it.id == id) it.copy(name = cleanName, url = cleanUrl) else it })
  }

  suspend fun deleteSource(id: String) {
    writeSources(listSources().filterNot { it.id == id })
    val metadata = listSnapshots().filterNot { it.sourceId == id }
    writeSnapshots(metadata)
    val dir = File(archive, id)
    if (dir.exists()) check(dir.deleteRecursively()) { "Не удалось удалить архив источника" }
  }

  suspend fun listSnapshots(sourceId: String? = null): List<SnapshotMetadata> {
    val raw = context.subscriptionDataStore.data.first()[snapshotsKey] ?: "[]"
    val array = JSONArray(raw)
    val all = (0 until array.length()).map { i ->
      val o = array.getJSONObject(i)
      SnapshotMetadata(o.getString("sourceId"), o.getString("sha256"), o.getLong("sizeBytes"),
        o.getLong("createdAt"), o.getString("fileName"))
    }
    return all.filter { sourceId == null || it.sourceId == sourceId }.sortedByDescending { it.createdAt }
  }

  suspend fun recordSync(sourceId: String, content: ByteArray): SnapshotMetadata {
    require(content.isNotEmpty() && content.size <= MAX_DOCUMENT_BYTES) { "Размер документа недопустим" }
    val source = listSources().firstOrNull { it.id == sourceId } ?: error("Источник не найден")
    val sha = MessageDigest.getInstance("SHA-256").digest(content).joinToString("") { "%02x".format(it) }
    val now = System.currentTimeMillis()
    val dir = File(archive, sourceId)
    check(dir.exists() || dir.mkdirs()) { "Не удалось создать каталог архива" }
    val fileName = "$now-${sha.take(16)}.txt"
    val target = File(dir, fileName)
    val temp = File(dir, "$fileName.tmp")
    try {
      FileOutputStream(temp).use { it.write(content); it.fd.sync() }
      check(temp.renameTo(target)) { "Не удалось сохранить снимок" }
    } finally { temp.delete() }

    val old = listSnapshots()
    val existing = old.firstOrNull { it.sourceId == sourceId && it.sha256 == sha }
    val snapshot = existing ?: SnapshotMetadata(sourceId, sha, content.size.toLong(), now, fileName)
    if (existing != null) {
      target.delete()
    } else {
      val sourceHistory = (old.filter { it.sourceId == sourceId } + snapshot)
        .sortedByDescending { it.createdAt }
      val retained = sourceHistory.take(MAX_SNAPSHOTS_PER_SOURCE)
      val retainedNames = retained.map { it.fileName }.toSet()
      sourceHistory.filterNot { it.fileName in retainedNames }.forEach { File(dir, it.fileName).delete() }
      writeSnapshots(old.filterNot { it.sourceId == sourceId } + retained)
    }
    writeSources(listSources().map {
      if (it.id == sourceId) it.copy(lastSyncAt = now, lastSha256 = sha, lastError = null) else it
    })
    return snapshot
  }

  suspend fun recordError(sourceId: String, message: String) {
    writeSources(listSources().map {
      if (it.id == sourceId) it.copy(lastError = message.take(240)) else it
    })
  }

  fun readSnapshot(sourceId: String, fileName: String): String {
    require(sourceId.matches(Regex("[a-f0-9-]{36}")))
    require(fileName.matches(Regex("[0-9]+-[a-f0-9]{16}\\.txt")))
    val file = File(File(archive, sourceId), fileName)
    require(file.isFile && file.length() <= MAX_DOCUMENT_BYTES)
    return file.readText(Charsets.UTF_8)
  }

  private suspend fun writeSources(sources: List<SubscriptionSource>) {
    val array = JSONArray()
    sources.forEach { s ->
      array.put(JSONObject().put("id", s.id).put("name", s.name).put("url", s.url)
        .put("createdAt", s.createdAt).put("lastSyncAt", s.lastSyncAt ?: 0)
        .put("lastSha256", s.lastSha256 ?: "").put("lastError", s.lastError ?: ""))
    }
    context.subscriptionDataStore.edit { it[sourcesKey] = array.toString() }
  }

  private suspend fun writeSnapshots(items: List<SnapshotMetadata>) {
    val array = JSONArray()
    items.forEach { s -> array.put(JSONObject().put("sourceId", s.sourceId).put("sha256", s.sha256)
      .put("sizeBytes", s.sizeBytes).put("createdAt", s.createdAt).put("fileName", s.fileName)) }
    context.subscriptionDataStore.edit { it[snapshotsKey] = array.toString() }
  }

  private fun validateUrl(value: String): String {
    require(value.length <= 2048) { "URL слишком длинный" }
    val uri = java.net.URI(value.trim()).normalize()
    require(uri.scheme.equals("https", true) && !uri.host.isNullOrBlank() &&
      uri.userInfo == null && uri.fragment == null) { "Разрешены только HTTPS URL без встроенных учётных данных" }
    return uri.toASCIIString()
  }

  companion object { const val MAX_DOCUMENT_BYTES = 2 * 1024 * 1024; const val MAX_SNAPSHOTS_PER_SOURCE = 50 }
}
