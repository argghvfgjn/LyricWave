package com.LyricWave.app

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.view.Choreographer
import android.view.View
import android.view.animation.DecelerateInterpolator
import com.facebook.react.uimanager.PixelUtil
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * High-efficiency native Android word/katakana sweep renderer.
 * - Shares a SINGLE Choreographer frame ticker across all active instances so
 *   overlapping lines run in one VSync callback instead of dozens of independent loops.
 * - Uses a DPI-independent 12-stop smoothstep LinearGradient Shader (with Paint.DITHER_FLAG)
 *   translated via LocalMatrix only for words actively sweeping (0 < progress < 1).
 * - Preserves exact partial-sweep state during exit fade-out so unlit trailing characters
 *   can never flash solid white when a line ends early.
 * - Ignores stale/zeroed clock props while inactive and freezes cleanly on pause.
 */
class LyricWaveSweepTextView(context: Context) : View(context) {
  companion object {
    private val activeViews = LinkedHashSet<LyricWaveSweepTextView>()
    private val frameSnapshot = ArrayList<LyricWaveSweepTextView>(48)
    private var sharedCallbackPosted = false

    private val sharedFrameCallback = object : Choreographer.FrameCallback {
      override fun doFrame(frameTimeNanos: Long) {
        sharedCallbackPosted = false
        if (activeViews.isEmpty()) return

        frameSnapshot.clear()
        frameSnapshot.addAll(activeViews)
        for (i in 0 until frameSnapshot.size) {
          val view = frameSnapshot[i]
          if (!view.onSharedClockFrame(frameTimeNanos)) {
            activeViews.remove(view)
          }
        }
        frameSnapshot.clear()

        if (activeViews.isNotEmpty() && !sharedCallbackPosted) {
          sharedCallbackPosted = true
          Choreographer.getInstance().postFrameCallback(this)
        }
      }
    }

    private fun registerClock(view: LyricWaveSweepTextView) {
      if (activeViews.add(view) && !sharedCallbackPosted) {
        sharedCallbackPosted = true
        Choreographer.getInstance().postFrameCallback(sharedFrameCallback)
      }
    }

    private fun unregisterClock(view: LyricWaveSweepTextView) {
      activeViews.remove(view)
      if (activeViews.isEmpty() && sharedCallbackPosted) {
        sharedCallbackPosted = false
        Choreographer.getInstance().removeFrameCallback(sharedFrameCallback)
      }
    }
  }

  private val textPaint = TextPaint(
    TextPaint.ANTI_ALIAS_FLAG or TextPaint.SUBPIXEL_TEXT_FLAG or Paint.DITHER_FLAG
  )
  private val shaderMatrix = Matrix()
  private val fadeInterpolator = DecelerateInterpolator()

  private var textValue: String = ""
  private var fontSizeSp: Float = 36f
  private var lineHeightSp: Float = 43f
  private var fontWeightInt: Int = 800
  private var letterSpacingDp: Float = -0.6f
  private var baseAlpha: Float = 0.21f
  private var featherRatio: Float = 0.22f
  private var startMs: Double = 0.0
  private var endMs: Double = 1000.0
  private var anchorPosMs: Double = 0.0
  private var anchorWallMs: Double = 0.0
  private var anchorNanoTime: Long = System.nanoTime()
  private var isPlayingFlag: Boolean = false
  private var isLineActiveFlag: Boolean = false
  private var fadeOutMs: Int = 45
  private var syncNonce: Int = 0
  private var useProgressOverride: Boolean = false
  private var progressOverrideStartMs: Double = 0.0

  private var dirtyTypography: Boolean = true
  private var dirtyLayout: Boolean = true
  private var dirtyShader: Boolean = true
  private var dirtyPlayback: Boolean = true

  private var layout: StaticLayout? = null
  private var layoutWidthPx: Int = 0
  private var textWidthPx: Float = 0f
  private var gradientShader: LinearGradient? = null
  private var gradientFeatherPx: Float = 0f
  private var gradientBaseAlpha: Float = -1f
  private var gradientPeakAlpha: Float = -1f
  private var lastRenderedPosMs: Double = 0.0

  private var currentProgress: Float = 0f
  private var lastLitAlpha: Float = 0f
  private var exitFrozenProgress: Float = 0f
  private var fadeAlpha: Float = 0f
  private var isFadingOut: Boolean = false
  private var fadeAnimator: ValueAnimator? = null
  private var wasLineActive: Boolean = false

  private fun onSharedClockFrame(frameTimeNanos: Long): Boolean {
    if (!isAttachedToWindow || !isLineActiveFlag || !isPlayingFlag) return false

    val elapsedMs = max(0.0, (frameTimeNanos - anchorNanoTime) / 1_000_000.0)
    val posMs = anchorPosMs + elapsedMs
    lastRenderedPosMs = posMs

    val effectiveStart = if (useProgressOverride) progressOverrideStartMs else startMs
    if (posMs < effectiveStart - 8.0 && currentProgress <= 0.001f) {
      // Unstarted future word in active line: keep clock running, skip shader/invalidate!
      return true
    }

    val nextP = computeProgressAt(posMs)
    val changed = abs(nextP - currentProgress) > 0.0015f || (nextP >= 0.999f && currentProgress < 0.999f)
    currentProgress = nextP
    lastLitAlpha = currentProgress

    if (changed) {
      updateShaderForCurrentState()
      invalidate()
    }

    return currentProgress < 0.999f
  }

  init {
    setWillNotDraw(false)
    applyTypography()
    dirtyTypography = false
  }

  private fun refreshAnchorNanoTime() {
    val nowWall = System.currentTimeMillis().toDouble()
    val lagMs = if (anchorWallMs > 0.0) (nowWall - anchorWallMs).coerceIn(0.0, 260.0) else 0.0
    anchorNanoTime = System.nanoTime() - (lagMs * 1_000_000.0).toLong()
  }

  private fun applyTypography() {
    val fontSizePx = PixelUtil.toPixelFromSP(max(1f, fontSizeSp))
    textPaint.textSize = fontSizePx
    textPaint.typeface = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      Typeface.create(Typeface.DEFAULT, fontWeightInt.coerceIn(100, 900), false)
    } else {
      if (fontWeightInt >= 600) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
    }
    textPaint.letterSpacing = if (fontSizeSp > 0f) letterSpacingDp / fontSizeSp else 0f
    textPaint.color = Color.WHITE
    dirtyLayout = true
  }

  private fun rebuildLayout(availWidthPx: Int) {
    if (textValue.isEmpty()) {
      layout = null
      textWidthPx = 0f
      return
    }
    val measuredLine = max(1f, textPaint.measureText(textValue))
    textWidthPx = measuredLine
    val targetWidth = max(measuredLine.toInt() + 16, availWidthPx).coerceAtLeast(1)
    val builder = StaticLayout.Builder.obtain(
      textValue,
      0,
      textValue.length,
      textPaint,
      targetWidth
    )
      .setAlignment(Layout.Alignment.ALIGN_NORMAL)
      .setIncludePad(false)
      .setMaxLines(1)
    layout = builder.build()
    dirtyShader = true
  }

  private fun ensureShader(peakAlpha: Float = 1f) {
    val minFeatherPx = PixelUtil.toPixelFromDIP(10f)
    val maxFeatherPx = PixelUtil.toPixelFromDIP(20f)
    val featherPx = max(minFeatherPx, min(maxFeatherPx, textWidthPx * featherRatio))
    val clampedPeak = peakAlpha.coerceIn(baseAlpha.coerceIn(0f, 1f), 1f)
    if (
      gradientShader != null &&
      abs(featherPx - gradientFeatherPx) < 0.5f &&
      abs(baseAlpha - gradientBaseAlpha) < 0.005f &&
      abs(clampedPeak - gradientPeakAlpha) < 0.01f
    ) {
      return
    }
    gradientFeatherPx = featherPx
    gradientBaseAlpha = baseAlpha
    gradientPeakAlpha = clampedPeak

    val stopCount = 12
    val colors = IntArray(stopCount)
    val positions = FloatArray(stopCount)
    val clampedBase = baseAlpha.coerceIn(0f, 1f)
    for (i in 0 until stopCount) {
      val t = i.toFloat() / (stopCount - 1).toFloat()
      val smooth = t * t * (3f - 2f * t)
      val alphaF = (clampedPeak + (clampedBase - clampedPeak) * smooth).coerceIn(0f, 1f)
      colors[i] = Color.argb((alphaF * 255f).toInt().coerceIn(0, 255), 255, 255, 255)
      positions[i] = t
    }

    gradientShader = LinearGradient(
      0f,
      0f,
      featherPx,
      0f,
      colors,
      positions,
      Shader.TileMode.CLAMP
    )
  }

  private fun computeProgressAt(posMs: Double): Float {
    val effectiveStart = if (useProgressOverride) progressOverrideStartMs else startMs
    val dur = max(50.0, endMs - effectiveStart)
    val raw = ((posMs - effectiveStart) / dur).toFloat().coerceIn(0f, 1f)
    return if (raw >= 0.985f || posMs >= endMs - 18.0) 1f else raw
  }

  private fun applySweepShaderAt(progress: Float, peakAlpha: Float) {
    ensureShader(peakAlpha)
    val featherPx = gradientFeatherPx
    val rawEdge = (textWidthPx + featherPx) * progress
    val startX = rawEdge - featherPx
    shaderMatrix.setTranslate(startX, 0f)
    gradientShader?.setLocalMatrix(shaderMatrix)
    textPaint.shader = gradientShader
    textPaint.color = Color.WHITE
  }

  private fun updateShaderForCurrentState() {
    if (isLineActiveFlag) {
      if (currentProgress >= 0.999f) {
        textPaint.shader = null
        textPaint.color = Color.WHITE
      } else if (currentProgress <= 0.001f) {
        textPaint.shader = null
        val dimAlpha = (baseAlpha.coerceIn(0f, 1f) * 255f).toInt().coerceIn(0, 255)
        textPaint.color = Color.argb(dimAlpha, 255, 255, 255)
      } else {
        applySweepShaderAt(currentProgress, 1f)
      }
      return
    }

    if (isFadingOut) {
      val clampedBase = baseAlpha.coerceIn(0f, 1f)
      val peakAlpha = clampedBase + (1f - clampedBase) * fadeAlpha
      if (exitFrozenProgress >= 0.995f) {
        // Word was completely lit -> smoothly dim full word from white to baseAlpha
        textPaint.shader = null
        val aInt = (peakAlpha * 255f).toInt().coerceIn(0, 255)
        textPaint.color = Color.argb(aInt, 255, 255, 255)
      } else if (exitFrozenProgress > 0.02f) {
        // Word exited mid-sweep -> preserve exact gradient boundary and dim ONLY the sung left portion
        applySweepShaderAt(exitFrozenProgress, peakAlpha)
      } else {
        textPaint.shader = null
        val dimAlpha = (clampedBase * 255f).toInt().coerceIn(0, 255)
        textPaint.color = Color.argb(dimAlpha, 255, 255, 255)
      }
      return
    }

    textPaint.shader = null
    val dimAlpha = (baseAlpha.coerceIn(0f, 1f) * 255f).toInt().coerceIn(0, 255)
    textPaint.color = Color.argb(dimAlpha, 255, 255, 255)
  }

  private fun scheduleNextFrame() {
    if (!isAttachedToWindow) return
    registerClock(this)
  }

  private fun stopChoreographer() {
    unregisterClock(this)
  }

  private fun startFadeOut() {
    fadeAnimator?.cancel()
    fadeAnimator = null
    exitFrozenProgress = currentProgress.coerceIn(0f, 1f)
    if (exitFrozenProgress <= 0.02f || fadeOutMs <= 0) {
      isFadingOut = false
      fadeAlpha = 0f
      currentProgress = 0f
      lastLitAlpha = 0f
      updateShaderForCurrentState()
      invalidate()
      return
    }
    isFadingOut = true
    fadeAlpha = 1f
    updateShaderForCurrentState()
    invalidate()
    val anim = ValueAnimator.ofFloat(1f, 0f)
    anim.duration = fadeOutMs.toLong()
    anim.interpolator = fadeInterpolator
    anim.addUpdateListener { va ->
      fadeAlpha = va.animatedValue as Float
      updateShaderForCurrentState()
      invalidate()
    }
    anim.addListener(object : AnimatorListenerAdapter() {
      override fun onAnimationEnd(animation: Animator) {
        if (fadeAnimator === anim) {
          fadeAnimator = null
        }
        isFadingOut = false
        fadeAlpha = 0f
        currentProgress = 0f
        lastLitAlpha = 0f
        exitFrozenProgress = 0f
        updateShaderForCurrentState()
        invalidate()
      }

      override fun onAnimationCancel(animation: Animator) {
        if (fadeAnimator === anim) {
          fadeAnimator = null
        }
        isFadingOut = false
      }
    })
    fadeAnimator = anim
    anim.start()
  }

  private fun syncPlaybackState() {
    if (isLineActiveFlag) {
      fadeAnimator?.cancel()
      fadeAnimator = null
      isFadingOut = false
      fadeAlpha = 0f
      val posMs = if (isPlayingFlag) {
        anchorPosMs + max(0.0, (System.nanoTime() - anchorNanoTime) / 1_000_000.0)
      } else {
        // Freeze precisely at the provided anchorPosMs (or current rendered position if newer)
        max(anchorPosMs, if (wasLineActive && abs(lastRenderedPosMs - anchorPosMs) < 350.0) lastRenderedPosMs else anchorPosMs)
      }
      lastRenderedPosMs = posMs
      currentProgress = computeProgressAt(posMs)
      lastLitAlpha = currentProgress
      updateShaderForCurrentState()
      invalidate()
      if (isPlayingFlag && isAttachedToWindow && currentProgress < 0.999f) {
        scheduleNextFrame()
      } else {
        stopChoreographer()
      }
    } else {
      stopChoreographer()
      if (wasLineActive) {
        startFadeOut()
      } else if (!isFadingOut) {
        currentProgress = 0f
        lastLitAlpha = 0f
        exitFrozenProgress = 0f
        updateShaderForCurrentState()
        invalidate()
      }
    }
    wasLineActive = isLineActiveFlag
  }

  /**
   * Apply all batched React prop updates once per transaction, eliminating redundant
   * StaticLayout rebuilds and duplicate invalidations during word mounts.
   */
  fun commitProps() {
    var needsInvalidate = false
    if (dirtyTypography) {
      dirtyTypography = false
      applyTypography()
      needsInvalidate = true
    }
    if (dirtyLayout) {
      dirtyLayout = false
      rebuildLayout(layoutWidthPx)
      needsInvalidate = true
    }
    if (dirtyShader) {
      dirtyShader = false
      ensureShader()
      updateShaderForCurrentState()
      needsInvalidate = true
    }
    if (dirtyPlayback) {
      dirtyPlayback = false
      syncPlaybackState()
      return
    }
    if (needsInvalidate) {
      updateShaderForCurrentState()
      invalidate()
    }
  }

  fun setTextValue(value: String?) {
    val next = value ?: ""
    if (textValue == next) return
    textValue = next
    dirtyLayout = true
  }

  fun setFontSizeSp(value: Float) {
    if (abs(fontSizeSp - value) < 0.01f) return
    fontSizeSp = value
    dirtyTypography = true
  }

  fun setLineHeightSp(value: Float) {
    if (abs(lineHeightSp - value) < 0.01f) return
    lineHeightSp = value
    dirtyLayout = true
  }

  fun setFontWeightInt(value: Int) {
    if (fontWeightInt == value) return
    fontWeightInt = value
    dirtyTypography = true
  }

  fun setLetterSpacingDp(value: Float) {
    if (abs(letterSpacingDp - value) < 0.01f) return
    letterSpacingDp = value
    dirtyTypography = true
  }

  fun setBaseAlpha(value: Float) {
    val clamped = value.coerceIn(0f, 1f)
    if (abs(baseAlpha - clamped) < 0.005f) return
    baseAlpha = clamped
    dirtyShader = true
  }

  fun setFeatherRatio(value: Float) {
    val clamped = value.coerceIn(0.05f, 0.5f)
    if (abs(featherRatio - clamped) < 0.005f) return
    featherRatio = clamped
    dirtyShader = true
  }

  fun setStartMs(value: Double) {
    if (startMs == value) return
    startMs = value
    dirtyPlayback = true
  }

  fun setEndMs(value: Double) {
    if (endMs == value) return
    endMs = value
    dirtyPlayback = true
  }

  fun setAnchorPosMs(value: Double) {
    if (anchorPosMs == value) return
    anchorPosMs = value
    refreshAnchorNanoTime()
    dirtyPlayback = true
  }

  fun setAnchorWallMs(value: Double) {
    if (anchorWallMs == value) return
    anchorWallMs = value
    refreshAnchorNanoTime()
    dirtyPlayback = true
  }

  fun setIsPlaying(value: Boolean) {
    if (isPlayingFlag == value) return
    isPlayingFlag = value
    dirtyPlayback = true
  }

  fun setIsLineActive(value: Boolean) {
    if (isLineActiveFlag == value && wasLineActive == value) return
    isLineActiveFlag = value
    dirtyPlayback = true
  }

  fun setFadeOutMs(value: Int) {
    fadeOutMs = value.coerceIn(0, 500)
  }

  fun setSyncNonce(value: Int) {
    if (syncNonce == value) return
    syncNonce = value
    refreshAnchorNanoTime()
    dirtyPlayback = true
  }

  fun setUseProgressOverride(enabled: Boolean) {
    useProgressOverride = enabled
    dirtyPlayback = true
  }

  fun setProgressOverrideStartMs(value: Double) {
    progressOverrideStartMs = value
    dirtyPlayback = true
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    layoutWidthPx = w
    if (w > 0 && w != oldw) {
      rebuildLayout(w)
      dirtyLayout = false
      dirtyShader = false
      updateShaderForCurrentState()
    }
  }

  override fun onDraw(canvas: Canvas) {
    val l = layout ?: return
    val lineH = PixelUtil.toPixelFromSP(max(1f, lineHeightSp))
    val verticalOffset = ((lineH - l.height) / 2f).coerceAtLeast(0f)
    canvas.save()
    canvas.translate(0f, verticalOffset)
    l.draw(canvas)
    canvas.restore()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    wasLineActive = isLineActiveFlag
    if (isLineActiveFlag && isPlayingFlag && currentProgress < 0.999f) {
      scheduleNextFrame()
    }
  }

  override fun onDetachedFromWindow() {
    stopChoreographer()
    fadeAnimator?.cancel()
    fadeAnimator = null
    super.onDetachedFromWindow()
  }
}
