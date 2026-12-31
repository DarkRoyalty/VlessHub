package com.art412.myvpn.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build

/**
 * Passive network observation for diagnostics only.
 *
 * It never binds sockets, selects a route, starts/restarts a VPN, or changes
 * the device's network configuration.
 */
data class NetworkObservation(
  val accessNetworkKind: String,
  val validated: Boolean,
  val metered: Boolean
) {
  fun asMap(): Map<String, Any> = mapOf(
    "accessNetworkKind" to accessNetworkKind,
    "validated" to validated,
    "metered" to metered
  )
}

class AndroidNetworkObserver(
  context: Context,
  private val onChanged: (NetworkObservation) -> Unit
) : AutoCloseable {
  private val connectivityManager =
    context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

  @Volatile
  private var current = NetworkObservation(
    accessNetworkKind = "unknown",
    validated = false,
    metered = true
  )

  @Volatile
  private var registered = false

  private val callback = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) {
      publish(readObservation(network))
    }

    override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
      publish(toObservation(capabilities))
    }

    override fun onLost(network: Network) {
      publish(readObservation(connectivityManager.activeNetwork))
    }

    override fun onUnavailable() {
      publish(NetworkObservation("none", false, true))
    }
  }

  @Synchronized
  fun start(): NetworkObservation {
    if (!registered) {
      connectivityManager.registerDefaultNetworkCallback(callback)
      registered = true
    }
    publish(readObservation(connectivityManager.activeNetwork))
    return current
  }

  fun snapshot(): NetworkObservation = current

  private fun readObservation(network: Network?): NetworkObservation {
    if (network == null) return NetworkObservation("none", false, true)
    val capabilities = connectivityManager.getNetworkCapabilities(network)
      ?: return NetworkObservation("unknown", false, true)
    return toObservation(capabilities)
  }

  private fun toObservation(capabilities: NetworkCapabilities): NetworkObservation {
    val kind = when {
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_BLUETOOTH) -> "bluetooth"
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI_AWARE) -> "wifi_aware"
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN) -> "vpn"
      else -> "other"
    }
    return NetworkObservation(
      accessNetworkKind = kind,
      validated = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED),
      metered = !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    )
  }

  private fun publish(observation: NetworkObservation) {
    if (observation != current) {
      current = observation
      onChanged(observation)
    }
  }

  @Synchronized
  override fun close() {
    if (!registered) return
    try {
      connectivityManager.unregisterNetworkCallback(callback)
    } catch (_: IllegalArgumentException) {
      // Already unregistered by the platform; close remains idempotent.
    } finally {
      registered = false
    }
  }
}
