package com.art412.myvpn.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.SystemClock
import java.util.ArrayDeque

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

data class NetworkDiagnosticsSnapshot(
  val observation: NetworkObservation,
  val observedDurationMs: Long,
  val networkChangesLast15Min: Int,
  val millisecondsSinceLastChange: Long?,
  // Active RTT and packet-loss probes are deliberately not performed.
  val latencyMs: Long? = null,
  val packetLossPercent: Double? = null
) {
  fun asMap(): Map<String, Any?> = mapOf(
    "accessNetworkKind" to observation.accessNetworkKind,
    "validated" to observation.validated,
    "metered" to observation.metered,
    "observedDurationMs" to observedDurationMs,
    "networkChangesLast15Min" to networkChangesLast15Min,
    "millisecondsSinceLastChange" to millisecondsSinceLastChange,
    "latencyMs" to latencyMs,
    "packetLossPercent" to packetLossPercent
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

  // Track network identity so same-type network switches are counted.
  @Volatile
  private var currentNetwork: Network? = null
  private var hasNetworkSnapshot = false

  private val startedAtMs = SystemClock.elapsedRealtime()
  private var lastChangedAtMs: Long? = null
  private val changeTimesMs = ArrayDeque<Long>()
  private val diagnosticsLock = Any()

  private val callback = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) {
      publish(readObservation(network), network)
    }

    override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
      publish(toObservation(capabilities), network)
    }

    override fun onLost(network: Network) {
      val active = connectivityManager.activeNetwork
      publish(readObservation(active), active)
    }

    override fun onUnavailable() {
      publish(NetworkObservation("none", false, true), null)
    }
  }

  @Synchronized
  fun start(): NetworkObservation {
    if (!registered) {
      connectivityManager.registerDefaultNetworkCallback(callback)
      registered = true
    }
    val active = connectivityManager.activeNetwork
    publish(readObservation(active), active)
    return current
  }

  fun snapshot(): NetworkObservation = current

  fun diagnosticsSnapshot(): NetworkDiagnosticsSnapshot {
    val now = SystemClock.elapsedRealtime()
    synchronized(diagnosticsLock) {
      pruneOldChanges(now)
      return NetworkDiagnosticsSnapshot(
        observation = current,
        observedDurationMs = (now - startedAtMs).coerceAtLeast(0L),
        networkChangesLast15Min = changeTimesMs.size,
        millisecondsSinceLastChange = lastChangedAtMs?.let { (now - it).coerceAtLeast(0L) }
      )
    }
  }

  private fun pruneOldChanges(now: Long) {
    val windowStart = now - 15L * 60L * 1000L
    while (changeTimesMs.isNotEmpty() && changeTimesMs.peekFirst() < windowStart) {
      changeTimesMs.removeFirst()
    }
  }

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

  @Synchronized
  private fun publish(observation: NetworkObservation, network: Network?) {
    // The first callback establishes a baseline; it is not counted as a change.
    val networkChanged = hasNetworkSnapshot && network != currentNetwork
    hasNetworkSnapshot = true
    val observationChanged = observation != current
    if (observationChanged || networkChanged) {
      current = observation
      currentNetwork = network
      if (networkChanged) {
        val now = SystemClock.elapsedRealtime()
        synchronized(diagnosticsLock) {
          lastChangedAtMs = now
          changeTimesMs.addLast(now)
          pruneOldChanges(now)
        }
      }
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
