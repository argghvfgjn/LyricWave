package com.LyricWave.app

import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * Reports the active Android audio output route (Bluetooth device name, wired headset,
 * USB audio, HDMI, or internal speaker) without requiring dangerous Bluetooth permissions.
 */
class AudioOutputModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  private val audioManager =
    reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val mainHandler = Handler(Looper.getMainLooper())
  private var callbackRegistered = false
  private var lastPayloadKey: String = ""

  private val deviceCallback = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
      emitCurrentOutputIfChanged()
    }

    override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
      emitCurrentOutputIfChanged()
    }
  }

  override fun getName(): String = NAME

  override fun initialize() {
    super.initialize()
    registerCallbackIfNeeded()
  }

  override fun invalidate() {
    unregisterCallback()
    super.invalidate()
  }

  private fun registerCallbackIfNeeded() {
    if (callbackRegistered) return
    try {
      audioManager.registerAudioDeviceCallback(deviceCallback, mainHandler)
      callbackRegistered = true
    } catch (_: Throwable) {
      // Safe fallback
    }
  }

  private fun unregisterCallback() {
    if (!callbackRegistered) return
    try {
      audioManager.unregisterAudioDeviceCallback(deviceCallback)
    } catch (_: Throwable) {
      // Safe fallback
    }
    callbackRegistered = false
  }

  @ReactMethod
  fun getCurrentOutput(promise: Promise) {
    try {
      val info = resolveActiveOutput(audioManager)
      promise.resolve(info.toWritableMap())
    } catch (_: Throwable) {
      promise.resolve(OutputInfo("speaker", "").toWritableMap())
    }
  }

  @ReactMethod
  fun addListener(eventName: String) {
    registerCallbackIfNeeded()
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Managed by module lifecycle
  }

  private fun emitCurrentOutputIfChanged() {
    try {
      val info = resolveActiveOutput(audioManager)
      val key = "${info.kind}|${info.name}"
      if (key == lastPayloadKey) return
      lastPayloadKey = key
      if (!reactContext.hasActiveReactInstance()) return
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_NAME, info.toWritableMap())
    } catch (_: Throwable) {
      // Ignore if bridge tearing down
    }
  }

  private data class OutputInfo(val kind: String, val name: String) {
    fun toWritableMap(): WritableMap {
      return Arguments.createMap().apply {
        putString("kind", kind)
        putString("name", name)
      }
    }
  }

  companion object {
    const val NAME = "AudioOutputModule"
    const val EVENT_NAME = "onAudioOutputChanged"

    private fun cleanProductName(dev: AudioDeviceInfo): String {
      val raw = dev.productName?.toString()?.trim().orEmpty()
      if (raw.isEmpty()) return ""
      // Ignore generic Android model strings on built-in speakers
      if (raw.equals(Build.MODEL, ignoreCase = true)) return ""
      if (raw.equals("built-in speaker", ignoreCase = true)) return ""
      return raw
    }

    private fun resolveActiveOutput(audioManager: AudioManager): OutputInfo {
      val devices = try {
        audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
      } catch (_: Throwable) {
        return OutputInfo("speaker", "")
      }

      // Priority: Bluetooth LE/A2DP/SCO -> Wired -> USB -> HDMI/Dock -> Built-in Speaker
      val bleHeadset = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        devices.firstOrNull {
          it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
            it.type == AudioDeviceInfo.TYPE_BLE_SPEAKER ||
            it.type == AudioDeviceInfo.TYPE_BLE_BROADCAST
        }
      } else {
        null
      }
      if (bleHeadset != null) {
        return OutputInfo("bluetooth", cleanProductName(bleHeadset))
      }

      val btA2dp = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP }
      if (btA2dp != null) {
        return OutputInfo("bluetooth", cleanProductName(btA2dp))
      }

      val btSco = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
      if (btSco != null) {
        return OutputInfo("bluetooth", cleanProductName(btSco))
      }

      val wired = devices.firstOrNull {
        it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
          it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
          it.type == AudioDeviceInfo.TYPE_LINE_ANALOG
      }
      if (wired != null) {
        return OutputInfo("wired", cleanProductName(wired))
      }

      val usb = devices.firstOrNull {
        it.type == AudioDeviceInfo.TYPE_USB_HEADSET ||
          it.type == AudioDeviceInfo.TYPE_USB_DEVICE ||
          it.type == AudioDeviceInfo.TYPE_USB_ACCESSORY
      }
      if (usb != null) {
        return OutputInfo("usb", cleanProductName(usb))
      }

      val hdmi = devices.firstOrNull {
        it.type == AudioDeviceInfo.TYPE_HDMI ||
          it.type == AudioDeviceInfo.TYPE_HDMI_ARC ||
          (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            it.type == AudioDeviceInfo.TYPE_HDMI_EARC)
      }
      if (hdmi != null) {
        return OutputInfo("external", cleanProductName(hdmi))
      }

      val hearingAid = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_HEARING_AID }
      } else {
        null
      }
      if (hearingAid != null) {
        return OutputInfo("bluetooth", cleanProductName(hearingAid))
      }

      return OutputInfo("speaker", "")
    }
  }
}
