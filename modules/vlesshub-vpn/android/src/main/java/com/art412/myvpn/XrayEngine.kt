package com.art412.myvpn

import android.content.Context
import java.lang.reflect.InvocationTargetException

/**
 * Reflection-based adapter for the gomobile-generated Xray AAR.
 * Keeping the AAR at app level avoids embedding a local AAR inside this Expo library.
 */
internal object XrayEngine {
  private const val BRIDGE_CLASS = "com.vlesshub.xray.xraybridge.Xraybridge"
  private const val SEQ_CLASS = "go.Seq"

  @Volatile
  private var initialized = false

  @Synchronized
  fun initialize(context: Context) {
    if (initialized) return
    try {
      val seq = Class.forName(SEQ_CLASS)
      seq.getMethod("setContext", Context::class.java).invoke(null, context.applicationContext)
      Class.forName(BRIDGE_CLASS).getMethod("touch").invoke(null)
      initialized = true
    } catch (error: Exception) {
      throw IllegalStateException("Xray Android library could not be initialized", unwrap(error))
    }
  }

  fun start(configJson: String, tunFd: Int) {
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
