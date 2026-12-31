package com.art412.myvpn

import android.content.Intent
import android.net.VpnService
import android.os.IBinder

/**
 * Android VPN service registration point.
 *
 * The VLESS data plane is intentionally not started here. The service must only
 * establish a TUN interface after the native engine has been integrated and
 * successfully initialized. This prevents a dead-end TUN interface from
 * intercepting device traffic.
 */
class VlessHubVpnService : VpnService() {
  override fun onBind(intent: Intent?): IBinder? {
    return super.onBind(intent)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    stopSelf(startId)
    return START_NOT_STICKY
  }

  override fun onRevoke() {
    stopSelf()
    super.onRevoke()
  }
}
