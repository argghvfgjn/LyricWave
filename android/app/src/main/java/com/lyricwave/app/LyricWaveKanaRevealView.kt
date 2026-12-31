package com.LyricWave.app

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.view.View
import android.view.animation.PathInterpolator
import com.facebook.react.views.view.ReactViewGroup

/**
 * Fabric-safe native ViewGroup animating ONLY its own RenderNode alpha and translationY
 * via Kotlin ValueAnimator for 120Hz katakana furigana reveal/hide.
 * Deliberately avoids LAYER_TYPE_HARDWARE so hundreds of mounted word groups allocate
 * zero offscreen GPU textures.
 */
class LyricWaveKanaRevealView(context: Context) : ReactViewGroup(context) {
  private var revealActive: Boolean = true
  private var slideOffsetDp: Float = 8f
  private var durationMs: Int = 220
  private var animated: Boolean = true
  private var animator: ValueAnimator? = null
  private var currentProgress: Float = 0f
  private var hasInitializedAttach: Boolean = false

  private val revealInterpolator = PathInterpolator(0.16f, 1f, 0.3f, 1f)

  private fun offsetPx(): Float = slideOffsetDp * resources.displayMetrics.density

  private fun applyProgress(progress: Float) {
    currentProgress = progress.coerceIn(0f, 1f)
    alpha = currentProgress
    translationY = -offsetPx() * (1f - currentProgress)
  }

  private fun animateTo(target: Float, durMs: Int) {
    animator?.cancel()
    animator = null

    if (!animated || durMs <= 0) {
      applyProgress(target)
      return
    }

    val startVal = currentProgress
    if (kotlin.math.abs(target - startVal) < 0.005f) {
      applyProgress(target)
      return
    }

    val anim = ValueAnimator.ofFloat(startVal, target)
    anim.duration = durMs.toLong()
    anim.interpolator = revealInterpolator
    anim.addUpdateListener { va ->
      applyProgress(va.animatedValue as Float)
    }
    anim.addListener(object : AnimatorListenerAdapter() {
      override fun onAnimationEnd(animation: Animator) {
        if (animator === anim) {
          animator = null
        }
        applyProgress(target)
      }

      override fun onAnimationCancel(animation: Animator) {
        if (animator === anim) {
          animator = null
        }
      }
    })
    animator = anim
    anim.start()
  }

  fun setRevealActive(active: Boolean) {
    if (revealActive == active && hasInitializedAttach) return
    revealActive = active
    if (!hasInitializedAttach) return
    val target = if (active) 1f else 0f
    val dur = if (active) durationMs else (durationMs * 0.64f).toInt().coerceAtLeast(90)
    animateTo(target, dur)
  }

  fun setSlideOffsetDp(offset: Float) {
    slideOffsetDp = offset.coerceAtLeast(0f)
    applyProgress(currentProgress)
  }

  fun setDurationMs(duration: Int) {
    durationMs = duration.coerceIn(0, 1200)
  }

  fun setAnimated(enabled: Boolean) {
    animated = enabled
    if (!enabled) {
      animator?.cancel()
      animator = null
      applyProgress(if (revealActive) 1f else 0f)
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (!hasInitializedAttach) {
      hasInitializedAttach = true
      // Keep steady 120Hz on initial song load: only animate explicit runtime toggles
      applyProgress(if (revealActive) 1f else 0f)
    }
  }

  override fun onDetachedFromWindow() {
    animator?.cancel()
    animator = null
    super.onDetachedFromWindow()
  }
}
