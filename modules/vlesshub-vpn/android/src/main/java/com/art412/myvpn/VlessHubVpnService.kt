package com.art412.myvpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.os.IBinder
import android.os.ParcelFileDescriptor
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
      XrayEngine.initialize(applicationContext)
      stopTunnel()
      publishState(STATE_STARTING, null, false)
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

      publishState(STATE_CONNECTED, null, true)
    } catch (error: Exception) {
      runCatching { XrayEngine.stop() }
      runCatching { tunInterface?.close() }
      tunInterface = null
      publishState(STATE_ERROR, error.message ?: "Xray failed to start", false)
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

  private fun publishState(nextState: String, error: String?, tunnelEstablished: Boolean) {
    state = nextState
    lastError = error
    isTunnelEstablished = tunnelEstablished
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

    const val STATE_IDLE = "idle"
    const val STATE_STARTING = "starting"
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

    fun status(): Map<String, Any?> = mapOf(
      "state" to state,
      "connected" to (state == STATE_CONNECTED),
      "tunnelEstablished" to isTunnelEstablished,
      "error" to lastError
    )
  }
}
