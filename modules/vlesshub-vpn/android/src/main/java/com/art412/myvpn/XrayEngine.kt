package com.art412.myvpn

import android.net.VpnService
import java.lang.reflect.InvocationHandler
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Proxy

/**
 * Reflection adapter for the gomobile-generated Xray AAR.
 * The Go bridge registers VpnService.protect as Xray's outbound socket controller.
 */
internal object XrayEngine {
  private const val BRIDGE_CLASS = "com.vlesshub.xray.xraybridge.Xraybridge"
  private const val PROTECTOR_CLASS = "com.vlesshub.xray.xraybridge.SocketProtector"
  private const val SEQ_CLASS = "go.Seq"

  @Volatile
  private var initialized = false

  @Synchronized
  fun initialize(service: VpnService) {
    try {
      val seq = Class.forName(SEQ_CLASS)
      seq.getMethod("setContext", android.content.Context::class.java)
        .invoke(null, service.applicationContext)

      val bridge = Class.forName(BRIDGE_CLASS)
      val protectorType = Class.forName(PROTECTOR_CLASS)
      val callback = Proxy.newProxyInstance(
        protectorType.classLoader,
        arrayOf(protectorType),
        InvocationHandler { proxy, method, args ->
          when (method.name) {
            "protect" -> {
              val socketFd = (args?.firstOrNull() as? Number)?.toInt()
                ?: throw IllegalArgumentException("Xray passed an invalid socket descriptor")
              service.protect(socketFd)
            }
            "toString" -> "VlessHubVpnSocketProtector"
            "hashCode" -> System.identityHashCode(proxy)
            "equals" -> proxy === args?.firstOrNull()
            else -> throw UnsupportedOperationException("Unsupported protector method: ${method.name}")
          }
        }
      )
      bridge.getMethod("setSocketProtector", protectorType).invoke(null, callback)
      initialized = true
    } catch (error: Exception) {
      initialized = false
      throw IllegalStateException("Xray Android library or socket protector could not be initialized", unwrap(error))
    }
  }

  fun start(configJson: String, tunFd: Int) {
    check(initialized) { "Xray engine has not been initialized with Android socket protection" }
    require(configJson.isNotBlank() && configJson.length <= 1_048_576) {
      "Invalid Xray configuration"
    }
    require(tunFd >= 0) { "Invalid Android TUN descriptor" }
    invokeBridge("start", arrayOf(String::class.java, java.lang.Long.TYPE), configJson, tunFd.toLong())
  }

  fun stop() {
    invokeBridge("stop", emptyArray())
  }

  fun isRunning(): Boolean {
    return invokeBridge("isRunning", emptyArray()) as? Boolean ?: false
  }

  fun version(): String {
    return invokeBridge("version", emptyArray()) as? String
      ?: throw IllegalStateException("Xray version is unavailable")
  }

  private fun invokeBridge(name: String, parameterTypes: Array<Class<*>>, vararg args: Any): Any? {
    try {
      val bridge = Class.forName(BRIDGE_CLASS)
      return bridge.getMethod(name, *parameterTypes).invoke(null, *args)
    } catch (error: Exception) {
      throw IllegalStateException("Xray operation failed", unwrap(error))
    }
  }

  private fun unwrap(error: Exception): Throwable {
    return if (error is InvocationTargetException) error.targetException else error
  }
}
