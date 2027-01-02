package com.art412.myvpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.os.IBinder
import android.os.ParcelFileDescriptor
import javax.net.ssl.HttpsURLConnection
import java.net.URL
import java.util.concurrent.Executors

class VlessHubVpnService : VpnService() {
  private val worker = Executors.newSingleThreadExecutor()
  @Volatile
  private var tunInterface: ParcelFileDescriptor? = null

  override fun onBind(intent: Intent?): IBinder? = super.onBind(intent)

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_START -> {
        val configJson = intent.getStringExtra(EXTRA_CONFIG_JSON)
        if (configJson.isNullOrBlank()) {
          publishState(STATE_ERROR, "Xray configuration is missing", false)
          stopSelf(startId)
          return START_NOT_STICKY
        }

        startForeground(NOTIFICATION_ID, createNotification())
        publishState(STATE_STARTING, null, false)
        worker.execute { startTunnel(configJson, startId) }
      }

      ACTION_STOP -> {
        worker.execute {
          stopTunnel()
          stopForeground(STOP_FOREGROUND_REMOVE)
          stopSelf(startId)
        }
      }

      else -> {
        stopSelf(startId)
        return START_NOT_STICKY
      }
    }
    return START_NOT_STICKY
  }

  private fun startTunnel(configJson: String, startId: Int) {
    try {
      XrayEngine.initialize(this)
      stopTunnel()
      publicIpBefore = null
      publicIpAfter = null
      VlessHubVpnService.verificationError = null
      val checkErrors = mutableListOf<String>()
      val ipBeforeResult = runCatching { queryPublicIp() }
      val ipBefore = ipBeforeResult.getOrNull()
      ipBeforeResult.exceptionOrNull()?.let { checkErrors.add("IP до подключения: ${it.message ?: "сервис недоступен"}") }
      publishState(STATE_STARTING, null, false, ipBefore)
      val established = Builder()
        .setSession("VlessHub")
        .setMtu(TUN_MTU)
        .addAddress(IPV4_TUN_ADDRESS, 30)
        .addRoute("0.0.0.0", 0)
        .addDnsServer(IPV4_DNS)
        .addAddress(IPV6_TUN_ADDRESS, 126)
        .addRoute("::", 0)
        .addDnsServer(IPV6_DNS)
        .establish()
        ?: throw IllegalStateException("Android did not establish the VPN interface")

      tunInterface = established
      publishState(STATE_STARTING, null, true)

      XrayEngine.start(configJson, established.fd)
      check(XrayEngine.isRunning()) { "Xray did not enter the running state" }

      publishState(STATE_VERIFYING, null, true, ipBefore)
      val ipAfterResult = runCatching { queryPublicIp() }
      val ipAfter = ipAfterResult.getOrNull()
      ipAfterResult.exceptionOrNull()?.let { checkErrors.add("IP через VPN: ${it.message ?: "сервис недоступен"}") }
      publishState(
        STATE_CONNECTED,
        null,
        true,
        ipBefore,
        ipAfter,
        checkErrors.takeIf { it.isNotEmpty() }?.joinToString("; ")
      )
    } catch (error: Exception) {
      runCatching { XrayEngine.stop() }
      runCatching { tunInterface?.close() }
      tunInterface = null
      publishState(STATE_ERROR, error.message ?: "Xray failed to start or pass the traffic check", false)
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf(startId)
    }
  }

  private fun stopTunnel(publishIdle: Boolean = true) {
    try {
      runCatching { if (XrayEngine.isRunning()) XrayEngine.stop() }
    } finally {
      runCatching { tunInterface?.close() }
      tunInterface = null
      if (publishIdle) publishState(STATE_IDLE, null, false)
    }
  }

  override fun onRevoke() {
    worker.execute {
      stopTunnel()
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
    }
    super.onRevoke()
  }

  override fun onDestroy() {
    worker.execute {
      stopTunnel(publishIdle = false)
      worker.shutdown()
    }
    super.onDestroy()
  }

  private fun createNotification(): Notification {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(NotificationManager::class.java)
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "VPN connection", NotificationManager.IMPORTANCE_LOW)
      )
    }

    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
      .setSmallIcon(android.R.drawable.ic_lock_lock)
      .setContentTitle("VlessHub")
      .setContentText("VPN service is active")
      .setOngoing(true)
      .build()
  }

  private fun queryPublicIp(): String {
    val connection = (URL(PUBLIC_IP_CHECK_URL).openConnection() as HttpsURLConnection).apply {
      connectTimeout = PUBLIC_IP_TIMEOUT_MS
      readTimeout = PUBLIC_IP_TIMEOUT_MS
      requestMethod = "GET"
      setRequestProperty("Accept", "text/plain")
      setRequestProperty("Cache-Control", "no-cache")
    }
    try {
      val value = connection.inputStream.bufferedReader().use { it.readText() }.trim()
      require(value.matches(Regex("[0-9a-fA-F:.]{3,45}"))) {
        "Public IP check returned an invalid address"
      }
      return value
    } finally {
      connection.disconnect()
    }
  }

  private fun publishState(
    nextState: String,
    error: String?,
    tunnelEstablished: Boolean,
    ipBefore: String? = null,
    ipAfter: String? = null,
    verificationError: String? = null
  ) {
    state = nextState
    lastError = error
    isTunnelEstablished = tunnelEstablished
    if (ipBefore != null) publicIpBefore = ipBefore
    if (ipAfter != null) publicIpAfter = ipAfter
    VlessHubVpnService.verificationError = verificationError
    if (nextState == STATE_IDLE || nextState == STATE_ERROR) {
      publicIpAfter = null
      VlessHubVpnService.verificationError = null
    }
  }

  companion object {
    const val ACTION_START = "com.art412.myvpn.action.START"
    const val ACTION_STOP = "com.art412.myvpn.action.STOP"
    const val EXTRA_CONFIG_JSON = "com.art412.myvpn.extra.CONFIG_JSON"

    private const val CHANNEL_ID = "vlesshub_vpn"
    private const val NOTIFICATION_ID = 7413
    private const val TUN_MTU = 1500
    private const val IPV4_TUN_ADDRESS = "10.111.0.1"
    private const val IPV6_TUN_ADDRESS = "fd11:5:0:1::1"
    private const val IPV4_DNS = "1.1.1.1"
    private const val IPV6_DNS = "2606:4700:4700::1111"
    private const val PUBLIC_IP_CHECK_URL = "https://api.ipify.org"
    private const val PUBLIC_IP_TIMEOUT_MS = 8000

    const val STATE_IDLE = "idle"
    const val STATE_STARTING = "starting"
    const val STATE_VERIFYING = "verifying"
    const val STATE_CONNECTED = "connected"
    const val STATE_ERROR = "error"

    @Volatile
    var state: String = STATE_IDLE
      private set

    @Volatile
    var lastError: String? = null
      private set

    @Volatile
    var isTunnelEstablished: Boolean = false
      private set

    @Volatile
    var publicIpBefore: String? = null
      private set

    @Volatile
    var publicIpAfter: String? = null
      private set

    @Volatile
    var verificationError: String? = null
      private set

    fun status(): Map<String, Any?> = mapOf(
      "state" to state,
      "connected" to (state == STATE_CONNECTED),
      "tunnelEstablished" to isTunnelEstablished,
      "ipBefore" to publicIpBefore,
      "ipAfter" to publicIpAfter,
      "trafficVerified" to (state == STATE_CONNECTED && publicIpAfter != null),
      "verificationError" to verificationError,
      "error" to lastError
    )
  }
}
