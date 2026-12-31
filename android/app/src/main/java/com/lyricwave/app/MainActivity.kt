package com.LyricWave.app

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.core.view.WindowInsetsControllerCompat

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  private var launchOverlay: View? = null
  private var launchFadeStarted = false

  override fun onCreate(savedInstanceState: Bundle?) {
    // Apply exact saved theme BEFORE super.onCreate so there is zero dark/light flash at frame 0.
    val isDark = ThemePrefsModule.resolveEffectiveIsDark(this)
    val bgColor = if (isDark) Color.BLACK else Color.WHITE
    setTheme(if (isDark) R.style.AppTheme_Dark else R.style.AppTheme_Light)
    window.setBackgroundDrawable(ColorDrawable(bgColor))

    super.onCreate(null)

    val insetsController = WindowInsetsControllerCompat(window, window.decorView)
    insetsController.isAppearanceLightStatusBars = !isDark
    insetsController.isAppearanceLightNavigationBars = !isDark

    requestHighestRefreshRate()
    attachLaunchFadeOverlay(isDark, bgColor)
  }

  private fun requestHighestRefreshRate() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
    try {
      val currentDisplay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        display
      } else {
        @Suppress("DEPRECATION")
        windowManager.defaultDisplay
      } ?: return
      val activeMode = currentDisplay.mode ?: return
      val bestMode = currentDisplay.supportedModes
        ?.filter {
          it.physicalWidth == activeMode.physicalWidth &&
            it.physicalHeight == activeMode.physicalHeight
        }
        ?.maxByOrNull { it.refreshRate }
        ?: return
      val lp = window.attributes
      if (lp.preferredDisplayModeId != bestMode.modeId) {
        lp.preferredDisplayModeId = bestMode.modeId
        window.attributes = lp
      }
    } catch (_: Exception) {
      // Ignore on devices that disallow preferredDisplayModeId overrides
    }
  }

  private fun attachLaunchFadeOverlay(isDark: Boolean, bgColor: Int) {
    val decor = window.decorView as? ViewGroup ?: return
    val density = resources.displayMetrics.density
    val iconPx = (104f * density).toInt()

    val overlay = FrameLayout(this).apply {
      layoutParams = FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
      setBackgroundColor(bgColor)
      isClickable = false
      isFocusable = false
      elevation = 999f
    }

    val glyph = ImageView(this).apply {
      setImageResource(R.drawable.ic_splash_glyph)
      setColorFilter(if (isDark) Color.WHITE else Color.rgb(10, 10, 12))
      scaleType = ImageView.ScaleType.FIT_CENTER
      alpha = 0.96f
      layoutParams = FrameLayout.LayoutParams(iconPx, iconPx, Gravity.CENTER)
    }

    overlay.addView(glyph)
    decor.addView(overlay)
    launchOverlay = overlay

    val startFadeOut = Runnable {
      if (launchFadeStarted || launchOverlay == null || isFinishing || isDestroyed) return@Runnable
      launchFadeStarted = true
      overlay.setLayerType(View.LAYER_TYPE_HARDWARE, null)
      val interp = PathInterpolator(0.25f, 0.88f, 0.25f, 1f)
      val fadeAlpha = ObjectAnimator.ofFloat(overlay, View.ALPHA, 1f, 0f)
      val scaleX = ObjectAnimator.ofFloat(glyph, View.SCALE_X, 1f, 1.06f)
      val scaleY = ObjectAnimator.ofFloat(glyph, View.SCALE_Y, 1f, 1.06f)
      AnimatorSet().apply {
        playTogether(fadeAlpha, scaleX, scaleY)
        duration = 320L
        interpolator = interp
        addListener(object : AnimatorListenerAdapter() {
          override fun onAnimationEnd(animation: Animator) {
            overlay.setLayerType(View.LAYER_TYPE_NONE, null)
            (overlay.parent as? ViewGroup)?.removeView(overlay)
            launchOverlay = null
          }
        })
        start()
      }
    }

    // Trigger smoothly after first React frames settle (with hard ceiling so launch stays snappy).
    overlay.postDelayed(startFadeOut, 260L)
  }

  override fun onDestroy() {
    launchOverlay = null
    super.onDestroy()
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
