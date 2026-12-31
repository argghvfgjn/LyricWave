package com.LyricWave.app

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import androidx.core.view.WindowInsetsControllerCompat
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class ThemePrefsModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = NAME

  @ReactMethod(isBlockingSynchronousMethod = true)
  fun getThemePreferenceSync(): String {
    return getSavedThemePreference(reactContext)
  }

  @ReactMethod
  fun setThemePreference(preference: String) {
    val normalized = when (preference) {
      "light", "dark", "system" -> preference
      else -> "system"
    }
    reactContext
      .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_THEME_PREFERENCE, normalized)
      .apply()

    val activity = reactContext.currentActivity ?: return
    activity.runOnUiThread {
      val isDark = resolveEffectiveIsDark(activity, normalized)
      val bg = if (isDark) Color.BLACK else Color.WHITE
      activity.window.setBackgroundDrawable(ColorDrawable(bg))
      val controller = WindowInsetsControllerCompat(activity.window, activity.window.decorView)
      controller.isAppearanceLightStatusBars = !isDark
      controller.isAppearanceLightNavigationBars = !isDark
    }
  }

  companion object {
    const val NAME = "ThemePrefsModule"
    const val PREFS_NAME = "lw_prefs"
    const val KEY_THEME_PREFERENCE = "theme_preference"

    fun getSavedThemePreference(context: Context): String {
      val raw = context
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .getString(KEY_THEME_PREFERENCE, "system")
      return when (raw) {
        "light", "dark", "system" -> raw
        else -> "system"
      }
    }

    fun resolveEffectiveIsDark(context: Context, pref: String = getSavedThemePreference(context)): Boolean {
      return when (pref) {
        "light" -> false
        "dark" -> true
        else -> {
          val uiMode = context.resources.configuration.uiMode and
            android.content.res.Configuration.UI_MODE_NIGHT_MASK
          uiMode == android.content.res.Configuration.UI_MODE_NIGHT_YES
        }
      }
    }
  }
}
