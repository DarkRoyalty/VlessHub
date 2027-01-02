package com.art412.myvpn

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.Build
import com.art412.myvpn.network.AndroidNetworkObserver
import com.art412.myvpn.subscriptions.SubscriptionStore
import com.art412.myvpn.subscriptions.SubscriptionSync
import com.art412.myvpn.subscriptions.SubscriptionSyncScheduler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val VPN_PERMISSION_REQUEST_CODE = 7412
private const val PROFILE_PREFS = "vlesshub_secure_profiles"
private const val PROFILE_KEY = "encrypted_profiles"
private const val PROFILE_KEY_ALIAS = "vlesshub_profiles_aes_key"
private const val MAX_PROFILE_JSON_BYTES = 1_048_576
private const val MAX_PROFILE_COUNT = 100
private const val GCM_IV_BYTES = 12
private const val GCM_TAG_BYTES = 16
private const val MAX_STORED_PAYLOAD_CHARS = 16 + 1 + (((MAX_PROFILE_JSON_BYTES + GCM_TAG_BYTES + 2) / 3) * 4)

private object SecureProfileStorage {
  private fun key(): SecretKey {
    val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (keyStore.getKey(PROFILE_KEY_ALIAS, null) as? SecretKey)?.let { return it }

    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(
      KeyGenParameterSpec.Builder(
        PROFILE_KEY_ALIAS,
        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
      )
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .setRandomizedEncryptionRequired(true)
        .build()
    )
    return generator.generateKey()
  }

  private fun validate(json: String) {
    require(json.toByteArray(StandardCharsets.UTF_8).size <= MAX_PROFILE_JSON_BYTES) { "Profile data is too large" }
    val profiles = JSONArray(json)
    require(profiles.length() <= MAX_PROFILE_COUNT) { "Too many profiles" }
  }

  fun save(context: Context, json: String) {
    validate(json)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val encrypted = cipher.doFinal(json.toByteArray(StandardCharsets.UTF_8))
    val iv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
    val payload = Base64.encodeToString(encrypted, Base64.NO_WRAP)
    check(
      context.getSharedPreferences(PROFILE_PREFS, Context.MODE_PRIVATE)
        .edit()
        .putString(PROFILE_KEY, "$iv:$payload")
        .commit()
    ) { "Could not persist encrypted profiles" }
  }

  fun load(context: Context): String? {
    val stored = context.getSharedPreferences(PROFILE_PREFS, Context.MODE_PRIVATE)
      .getString(PROFILE_KEY, null) ?: return null
    require(stored.length <= MAX_STORED_PAYLOAD_CHARS) { "Stored profile data is too large" }
    val parts = stored.split(":", limit = 2)
    require(parts.size == 2) { "Stored profile data is invalid" }

    val iv = Base64.decode(parts[0], Base64.NO_WRAP)
    val encrypted = Base64.decode(parts[1], Base64.NO_WRAP)
    require(iv.size == GCM_IV_BYTES) { "Stored profile data is invalid" }
    require(encrypted.size in GCM_TAG_BYTES..(MAX_PROFILE_JSON_BYTES + GCM_TAG_BYTES)) { "Stored profile data is invalid" }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
    val json = String(cipher.doFinal(encrypted), StandardCharsets.UTF_8)
    validate(json)
    return json
  }

  fun clear(context: Context) {
    check(
      context.getSharedPreferences(PROFILE_PREFS, Context.MODE_PRIVATE)
        .edit()
        .remove(PROFILE_KEY)
        .commit()
    ) { "Could not clear encrypted profiles" }
  }
}

class VlessHubVpnModule : Module() {
  private var permissionPromise: Promise? = null
  @Volatile
  private var networkObserver: AndroidNetworkObserver? = null

  override fun definition() = ModuleDefinition {
    Name("VlessHubVpn")

    Events("onNetworkObservation")

    OnCreate {
      val context = appContext.reactContext
      if (context != null) SubscriptionSyncScheduler.schedule(context)
      if (context != null) {
        networkObserver = AndroidNetworkObserver(context) { observation ->
          sendEvent("onNetworkObservation", observation.asMap())
        }.also { observer ->
          try {
            observer.start()
          } catch (_: SecurityException) {
            observer.close()
            networkObserver = null
          }
        }
      }
    }

    OnDestroy {
      networkObserver?.close()
      networkObserver = null
      permissionPromise?.reject("VPN_MODULE_DESTROYED", "VPN module was destroyed", null)
      permissionPromise = null
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == VPN_PERMISSION_REQUEST_CODE) {
        val promise = permissionPromise
        permissionPromise = null
        promise?.resolve(
          payload.resultCode == Activity.RESULT_OK &&
            appContext.reactContext?.let { VpnService.prepare(it) == null } == true
        )
      }
    }

    Function("hasPermission") {
      val context = appContext.reactContext
        ?: throw IllegalStateException("Android context is unavailable")
      VpnService.prepare(context) == null
    }

    AsyncFunction("requestPermission") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("VPN_CONTEXT_UNAVAILABLE", "Android context is unavailable", null)
        return@AsyncFunction
      }

      val intent = VpnService.prepare(context)
      if (intent == null) {
        promise.resolve(true)
        return@AsyncFunction
      }

      if (permissionPromise != null) {
        promise.reject("VPN_PERMISSION_IN_PROGRESS", "A VPN permission request is already active", null)
        return@AsyncFunction
      }

      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("VPN_ACTIVITY_UNAVAILABLE", "An Android activity is not available", null)
        return@AsyncFunction
      }

      permissionPromise = promise
      try {
        @Suppress("DEPRECATION")
        activity.startActivityForResult(intent, VPN_PERMISSION_REQUEST_CODE)
      } catch (error: Exception) {
        permissionPromise = null
        promise.reject("VPN_PERMISSION_LAUNCH_FAILED", error.message ?: "Could not open VPN permission dialog", error)
      }
    }

    AsyncFunction("saveProfiles") { json: String, promise: Promise ->
      try {
        val context = appContext.reactContext
          ?: throw IllegalStateException("Android context is unavailable")
        SecureProfileStorage.save(context, json)
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("PROFILE_STORAGE_SAVE_FAILED", "Could not securely save profiles", error)
      }
    }

    AsyncFunction("loadProfiles") { promise: Promise ->
      try {
        val context = appContext.reactContext
          ?: throw IllegalStateException("Android context is unavailable")
        promise.resolve(SecureProfileStorage.load(context))
      } catch (error: Exception) {
        promise.reject("PROFILE_STORAGE_LOAD_FAILED", "Could not securely load profiles", error)
      }
    }

    AsyncFunction("clearProfiles") { promise: Promise ->
      try {
        val context = appContext.reactContext
          ?: throw IllegalStateException("Android context is unavailable")
        SecureProfileStorage.clear(context)
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("PROFILE_STORAGE_CLEAR_FAILED", "Could not clear saved profiles", error)
      }
    }

    Function("loadUiPreferences") {
      val context = appContext.reactContext
        ?: throw IllegalStateException("Android context is unavailable")
      val prefs = context.getSharedPreferences("vlesshub_ui_preferences", Context.MODE_PRIVATE)
      mapOf(
        "compactCards" to prefs.getBoolean("compact_cards", false),
        "hideAddresses" to prefs.getBoolean("hide_addresses", false)
      )
    }

    AsyncFunction("saveUiPreferences") { json: String, promise: Promise ->
      try {
        require(json.toByteArray(StandardCharsets.UTF_8).size <= 1024) { "Preferences payload is too large" }
        val value = org.json.JSONObject(json)
        require(value.length() == 2 && value.has("compactCards") && value.has("hideAddresses")) {
          "Preferences payload has an invalid shape"
        }
        require(value.get("compactCards") is Boolean && value.get("hideAddresses") is Boolean) {
          "Preferences must be boolean values"
        }
        val context = appContext.reactContext
          ?: throw IllegalStateException("Android context is unavailable")
        check(
          context.getSharedPreferences("vlesshub_ui_preferences", Context.MODE_PRIVATE)
            .edit()
            .putBoolean("compact_cards", value.getBoolean("compactCards"))
            .putBoolean("hide_addresses", value.getBoolean("hideAddresses"))
            .commit()
        ) { "Could not persist UI preferences" }
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("UI_PREFERENCES_SAVE_FAILED", "Could not save UI preferences", error)
      }
    }

    AsyncFunction("start") { configJson: String, promise: Promise ->
      try {
        require(configJson.isNotBlank() && configJson.toByteArray(StandardCharsets.UTF_8).size <= MAX_PROFILE_JSON_BYTES) {
          "Xray configuration is empty or too large"
        }
        val context = appContext.reactContext
          ?: throw IllegalStateException("Android context is unavailable")
        if (VpnService.prepare(context) != null) {
          throw SecurityException("VPN permission has not been granted")
        }

        val intent = Intent(context, VlessHubVpnService::class.java).apply {
          action = VlessHubVpnService.ACTION_START
          putExtra(VlessHubVpnService.EXTRA_CONFIG_JSON, configJson)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
        promise.resolve(null)
      } catch (error: SecurityException) {
        promise.reject("VPN_PERMISSION_REQUIRED", error.message ?: "VPN permission is required", error)
      } catch (error: Exception) {
        promise.reject("VPN_START_FAILED", error.message ?: "Could not start VPN service", error)
      }
    }

    Function("stop") {
      val context = appContext.reactContext
      if (context == null || VlessHubVpnService.state == VlessHubVpnService.STATE_IDLE) {
        false
      } else {
        try {
          context.startService(
            Intent(context, VlessHubVpnService::class.java).setAction(VlessHubVpnService.ACTION_STOP)
          )
          true
        } catch (_: Exception) {
          false
        }
      }
    }


    AsyncFunction("addSubscriptionSource") { name: String, url: String, promise: Promise ->
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val context = appContext.reactContext ?: error("Android context unavailable")
          val source = SubscriptionStore(context).addSource(name, url)
          promise.resolve(mapOf("id" to source.id, "name" to source.name, "url" to source.url,
            "createdAt" to source.createdAt, "lastSyncAt" to source.lastSyncAt,
            "lastSha256" to source.lastSha256, "lastError" to source.lastError))
        } catch (error: Exception) {
          promise.reject("SUBSCRIPTION_ADD_FAILED", error.message ?: "Could not add source", error)
        }
      }
    }

    AsyncFunction("listSubscriptionSources") { promise: Promise ->
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val context = appContext.reactContext ?: error("Android context unavailable")
          val result = SubscriptionStore(context).listSources().map { s ->
            mapOf("id" to s.id, "name" to s.name, "url" to s.url,
              "createdAt" to s.createdAt, "lastSyncAt" to s.lastSyncAt,
              "lastSha256" to s.lastSha256, "lastError" to s.lastError)
          }
          promise.resolve(result)
        } catch (error: Exception) {
          promise.reject("SUBSCRIPTION_LIST_FAILED", error.message ?: "Could not list sources", error)
        }
      }
    }

    AsyncFunction("renameSubscriptionSource") { id: String, name: String, promise: Promise ->
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val context = appContext.reactContext ?: error("Android context unavailable")
          SubscriptionStore(context).renameSource(id, name)
          promise.resolve(null)
        } catch (error: Exception) {
          promise.reject("SUBSCRIPTION_RENAME_FAILED", error.message ?: "Could not rename source", error)
        }
      }
    }

    AsyncFunction("updateSubscriptionSource") { id: String, name: String, url: String, promise: Promise ->
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val context = appContext.reactContext ?: error("Android context unavailable")
          SubscriptionStore(context).updateSource(id, name, url)
          promise.resolve(null)
        } catch (error: Exception) {
          promise.reject("SUBSCRIPTION_UPDATE_FAILED", error.message ?: "Could not update source", error)
        }
      }
    }

    AsyncFunction("deleteSubscriptionSource") { id: String, promise: Promise ->
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val context = appContext.reactContext ?: error("Android context unavailable")
          SubscriptionStore(context).deleteSource(id)
          promise.resolve(null)
        } catch (error: Exception) {
          promise.reject("SUBSCRIPTION_DELETE_FAILED", error.message ?: "Could not delete source", error)
        }
      }
    }

    AsyncFunction("syncSubscriptionSource") { id: String, promise: Promise ->
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val context = appContext.reactContext ?: error("Android context unavailable")
          val store = SubscriptionStore(context)
          val source = store.listSources().firstOrNull { it.id == id } ?: error("Источник не найден")
          val snapshot = SubscriptionSync(store).sync(source)
          promise.resolve(mapOf("sourceId" to snapshot.sourceId, "sha256" to snapshot.sha256,
            "sizeBytes" to snapshot.sizeBytes, "createdAt" to snapshot.createdAt, "fileName" to snapshot.fileName))
        } catch (error: Exception) {
          promise.reject("SUBSCRIPTION_SYNC_FAILED", error.message ?: "Could not sync source", error)
        }
      }
    }

    AsyncFunction("scheduleSubscriptionSync") { promise: Promise ->
      try {
        val context = appContext.reactContext ?: error("Android context unavailable")
        SubscriptionSyncScheduler.syncNow(context)
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("SUBSCRIPTION_SCHEDULE_FAILED", error.message ?: "Could not schedule sync", error)
      }
    }

    AsyncFunction("listSubscriptionSnapshots") { sourceId: String?, promise: Promise ->
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val context = appContext.reactContext ?: error("Android context unavailable")
          val result = SubscriptionStore(context).listSnapshots(sourceId).map { s ->
            mapOf("sourceId" to s.sourceId, "sha256" to s.sha256,
              "sizeBytes" to s.sizeBytes, "createdAt" to s.createdAt, "fileName" to s.fileName)
          }
          promise.resolve(result)
        } catch (error: Exception) {
          promise.reject("SUBSCRIPTION_HISTORY_FAILED", error.message ?: "Could not list snapshots", error)
        }
      }
    }

    AsyncFunction("readSubscriptionSnapshot") { sourceId: String, fileName: String, promise: Promise ->
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val context = appContext.reactContext ?: error("Android context unavailable")
          promise.resolve(SubscriptionStore(context).readSnapshot(sourceId, fileName))
        } catch (error: Exception) {
          promise.reject("SUBSCRIPTION_READ_FAILED", error.message ?: "Could not read snapshot", error)
        }
      }
    }

    Function("getNetworkObservation") {
      networkObserver?.snapshot()?.asMap() ?: mapOf(
        "accessNetworkKind" to "unknown",
        "validated" to false,
        "metered" to true
      )
    }

    Function("getNetworkDiagnostics") {
      networkObserver?.diagnosticsSnapshot()?.asMap() ?: mapOf(
        "accessNetworkKind" to "unknown",
        "validated" to false,
        "metered" to true,
        "observedDurationMs" to 0L,
        "networkChangesLast15Min" to 0,
        "millisecondsSinceLastChange" to null,
        "latencyMs" to null,
        "packetLossPercent" to null
      )
    }

    Function("getStatus") {
      VlessHubVpnService.status()
    }
  }
}
