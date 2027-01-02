package com.art412.myvpn.subscriptions

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit

class SubscriptionSync(private val store: SubscriptionStore) {
  suspend fun sync(source: SubscriptionSource): SnapshotMetadata = withContext(Dispatchers.IO) {
    val bytes = download(source.url)
    // The manager archives opaque text only. It never parses or interprets document records.
    val text = StandardCharsets.UTF_8.newDecoder()
      .onMalformedInput(CodingErrorAction.REPORT)
      .onUnmappableCharacter(CodingErrorAction.REPORT)
      .decode(ByteBuffer.wrap(bytes)).toString()
    require(!text.contains('\u0000')) { "Источник вернул не текстовый документ" }
    store.recordSync(source.id, bytes)
  }

  private fun download(initialUrl: String): ByteArray {
    var target = URI(initialUrl)
    repeat(4) { redirectCount ->
      require(target.scheme.equals("https", true) && target.userInfo == null) {
        "Перенаправление на небезопасный URL запрещено"
      }
      val connection = (URL(target.toASCIIString()).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = 12_000
        readTimeout = 20_000
        requestMethod = "GET"
        setRequestProperty("Accept", "text/plain, text/*;q=0.9, application/octet-stream;q=0.5")
        setRequestProperty("User-Agent", "VlessHub-SubscriptionManager/1.0")
      }
      try {
        val status = connection.responseCode
        if (status in 300..399) {
          require(redirectCount < 3) { "Слишком много перенаправлений" }
          val location = connection.getHeaderField("Location") ?: error("Некорректное перенаправление")
          target = target.resolve(location)
          return@repeat
        }
        check(status == HttpURLConnection.HTTP_OK) { "HTTP $status" }
        val type = connection.contentType?.substringBefore(';')?.trim()?.lowercase()
        require(type == null || type.startsWith("text/") || type == "application/octet-stream") {
          "Источник должен возвращать текстовый документ"
        }
        val length = connection.contentLengthLong
        require(length == -1L || length in 1..SubscriptionStore.MAX_DOCUMENT_BYTES.toLong()) {
          "Размер документа превышает лимит"
        }
        val bytes = connection.inputStream.use { input ->
          val output = java.io.ByteArrayOutputStream()
          val buffer = ByteArray(8192)
          var total = 0
          while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            total += count
            require(total <= SubscriptionStore.MAX_DOCUMENT_BYTES) { "Документ слишком большой" }
            output.write(buffer, 0, count)
          }
          output.toByteArray()
        }
        require(bytes.isNotEmpty()) { "Пустой ответ источника" }
        return bytes
      } finally {
        connection.disconnect()
      }
    }
    error("Не удалось загрузить документ")
  }

  suspend fun syncAll() {
    store.listSources().forEach { source ->
      try { sync(source) } catch (error: Exception) {
        store.recordError(source.id, error.message ?: "Ошибка загрузки")
      }
    }
  }
}

class SubscriptionSyncWorker(
  context: Context,
  params: WorkerParameters
) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result = try {
    SubscriptionSync(SubscriptionStore(applicationContext)).syncAll()
    Result.success()
  } catch (_: Exception) {
    Result.retry()
  }
}

object SubscriptionSyncScheduler {
  private const val PERIODIC_NAME = "vlesshub-subscription-periodic"
  private const val MANUAL_NAME = "vlesshub-subscription-manual"

  fun schedule(context: Context) {
    val constraints = Constraints.Builder()
      .setRequiredNetworkType(NetworkType.CONNECTED)
      .build()
    val request = PeriodicWorkRequestBuilder<SubscriptionSyncWorker>(6, TimeUnit.HOURS)
      .setConstraints(constraints)
      .build()
    WorkManager.getInstance(context).enqueueUniquePeriodicWork(
      PERIODIC_NAME, ExistingPeriodicWorkPolicy.UPDATE, request
    )
  }

  fun syncNow(context: Context) {
    val request = OneTimeWorkRequestBuilder<SubscriptionSyncWorker>()
      .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
      .build()
    WorkManager.getInstance(context).enqueueUniqueWork(
      MANUAL_NAME, ExistingWorkPolicy.REPLACE, request
    )
  }
}
