package com.art412.myvpn

import android.app.Activity
import android.net.VpnService
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val VPN_PERMISSION_REQUEST_CODE = 7412

class VlessHubVpnModule : Module() {
  private var permissionPromise: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("VlessHubVpn")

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

    AsyncFunction("start") { promise: Promise ->
      // Fail closed until a real VLESS engine is bundled and wired to the TUN descriptor.
      promise.reject(
        "VPN_ENGINE_NOT_READY",
        "The VLESS engine is not integrated yet. No VPN tunnel was started.",
        null
      )
    }

    Function("stop") {
      // No tunnel can be running in this foundation-only build.
      false
    }

    Function("getStatus") {
      mapOf(
        "state" to "engine_not_ready",
        "connected" to false,
        "tunnelEstablished" to false
      )
    }
  }
}
