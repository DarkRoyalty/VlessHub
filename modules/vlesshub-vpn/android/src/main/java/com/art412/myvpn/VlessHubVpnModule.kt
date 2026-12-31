package com.art412.myvpn

import android.app.Activity
import android.content.Intent
import android.net.VpnService
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class VlessHubVpnModule : Module() {
  private var permissionLauncher: ActivityResultLauncher<Intent>? = null
  private var permissionPromise: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("VlessHubVpn")

    RegisterActivityContracts {
      permissionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
      ) { _, result: ActivityResult ->
        val promise = permissionPromise
        permissionPromise = null
        promise?.resolve(
          result.resultCode == Activity.RESULT_OK &&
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

      val launcher = permissionLauncher
      if (launcher == null) {
        promise.reject("VPN_PERMISSION_UNAVAILABLE", "VPN permission launcher is not ready", null)
        return@AsyncFunction
      }

      permissionPromise = promise
      launcher.launch(intent)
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
