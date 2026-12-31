package com.LyricWave.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.LruCache
import android.view.Choreographer
import android.view.View
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Hardware-accelerated dynamic color-extracted mesh gradient backdrop.
 * - Extracts up to 5 proportional color clusters from the artwork bitmap off the UI thread.
 * - Preserves each color's area ratio via blob radius & alpha weighting so dominant tones
 *   lead while smaller accents drift organically around the canvas.
 * - Animates smoothly on VSync via Choreographer (pauses cleanly when inactive or detached)
 *   and crossfades smoothly between tracks without bitmap blur overhead.
 */
class LyricWaveDynamicBackdropView(context: Context) : View(context) {

  data class Swatch(val color: Int, val weight: Float)
  data class ExtractedPalette(val baseColor: Int, val swatches: List<Swatch>)

  companion object {
    private const val BLOB_COUNT = 5
    private const val CROSSFADE_MS = 420.0
    private val extractorExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val paletteCache = object : LruCache<String, ExtractedPalette>(48) {}

    private val defaultPalette = ExtractedPalette(
      baseColor = Color.rgb(18, 18, 22),
      swatches = listOf(
        Swatch(Color.rgb(66, 52, 46), 0.34f),
        Swatch(Color.rgb(48, 56, 48), 0.24f),
        Swatch(Color.rgb(74, 38, 32), 0.18f),
        Swatch(Color.rgb(42, 42, 50), 0.14f),
        Swatch(Color.rgb(58, 50, 42), 0.10f)
      )
    )

    private fun clampSwatchColor(color: Int): Int {
      val hsv = FloatArray(3)
      Color.colorToHSV(color, hsv)
      // Lift vibrant colors subtly instead of flattening toward gray
      if (hsv[1] > 0.08f) {
        hsv[1] = (hsv[1] * 1.32f).coerceIn(0.22f, 0.92f)
      }
      hsv[2] = hsv[2].coerceIn(0.22f, 0.80f)
      return Color.HSVToColor(hsv)
    }

    private fun hueDiffDeg(h1: Float, h2: Float): Float {
      val d = kotlin.math.abs(h1 - h2) % 360f
      return if (d > 180f) 360f - d else d
    }

    private fun blendColor(a: Int, b: Int, t: Float): Int {
      val u = t.coerceIn(0f, 1f)
      val r = (Color.red(a) + (Color.red(b) - Color.red(a)) * u).toInt().coerceIn(0, 255)
      val g = (Color.green(a) + (Color.green(b) - Color.green(a)) * u).toInt().coerceIn(0, 255)
      val bl = (Color.blue(a) + (Color.blue(b) - Color.blue(a)) * u).toInt().coerceIn(0, 255)
      return Color.rgb(r, g, bl)
    }

    private fun colorDistSq(c1: Int, c2: Int): Int {
      val dr = Color.red(c1) - Color.red(c2)
      val dg = Color.green(c1) - Color.green(c2)
      val db = Color.blue(c1) - Color.blue(c2)
      return dr * dr + dg * dg + db * db
    }

    private fun extractPaletteFromBitmap(bitmap: Bitmap): ExtractedPalette {
      val target = 48
      val scaled = try {
        Bitmap.createScaledBitmap(bitmap, target, target, true)
      } catch (_: Throwable) {
        return defaultPalette
      }
      val pixels = IntArray(target * target)
      scaled.getPixels(pixels, 0, target, 0, 0, target, target)
      if (scaled !== bitmap) {
        scaled.recycle()
      }

      // 4-bit-per-channel quantized RGB histogram (16x16x16 = 4096 buckets)
      val bucketCount = IntArray(4096)
      val bucketR = LongArray(4096)
      val bucketG = LongArray(4096)
      val bucketB = LongArray(4096)
      var totalCount = 0L
      var avgR = 0L
      var avgG = 0L
      var avgB = 0L

      for (p in pixels) {
        if (Color.alpha(p) < 128) continue
        val r = Color.red(p)
        val g = Color.green(p)
        val b = Color.blue(p)
        val idx = ((r shr 4) shl 8) or ((g shr 4) shl 4) or (b shr 4)
        bucketCount[idx]++
        bucketR[idx] += r.toLong()
        bucketG[idx] += g.toLong()
        bucketB[idx] += b.toLong()
        totalCount++
        avgR += r.toLong()
        avgG += g.toLong()
        avgB += b.toLong()
      }

      if (totalCount == 0L) return defaultPalette

      data class Cluster(var rSum: Long, var gSum: Long, var bSum: Long, var count: Int) {
        fun color(): Int = Color.rgb(
          (rSum / count).toInt().coerceIn(0, 255),
          (gSum / count).toInt().coerceIn(0, 255),
          (bSum / count).toInt().coerceIn(0, 255)
        )
      }

      val sortedBuckets = ArrayList<Cluster>(64)
      for (i in 0 until 4096) {
        val c = bucketCount[i]
        if (c >= 4) {
          sortedBuckets.add(Cluster(bucketR[i], bucketG[i], bucketB[i], c))
        }
      }
      sortedBuckets.sortByDescending { it.count }

      // Merge nearby buckets (tight radius 34 so distinct colors like red/blue/gold never collapse to brown)
      val merged = ArrayList<Cluster>(24)
      val mergeDistSq = 34 * 34
      for (b in sortedBuckets) {
        val bCol = b.color()
        var absorbed = false
        for (m in merged) {
          if (colorDistSq(m.color(), bCol) < mergeDistSq) {
            m.rSum += b.rSum
            m.gSum += b.gSum
            m.bSum += b.bSum
            m.count += b.count
            absorbed = true
            break
          }
        }
        if (!absorbed) {
          merged.add(b)
          if (merged.size >= 24) break
        }
      }

      if (merged.isEmpty()) return defaultPalette

      // Score clusters favoring vibrant, well-represented tones so accents (red flag, blue sky, gold)
      // stay vividly separated instead of being drowned by neutral shadows.
      data class ScoredCluster(
        val cluster: Cluster,
        val color: Int,
        val hsv: FloatArray,
        val score: Double
      )

      val scored = merged.map { cl ->
        val col = cl.color()
        val hsv = FloatArray(3)
        Color.colorToHSV(col, hsv)
        val satBoost = 1.0 + Math.pow(hsv[1].toDouble(), 1.35) * 4.5
        val lumPenalty = if (hsv[2] < 0.10f || hsv[2] > 0.96f) 0.45 else 1.0
        ScoredCluster(cl, col, hsv, cl.count.toDouble() * satBoost * lumPenalty)
      }.sortedByDescending { it.score }

      // Greedily pick up to BLOB_COUNT well-separated colors (RGB + Hue separation)
      val chosen = ArrayList<ScoredCluster>(BLOB_COUNT)
      for (cand in scored) {
        if (chosen.size >= BLOB_COUNT) break
        val tooClose = chosen.any { existing ->
          val rgbClose = colorDistSq(existing.color, cand.color) < 62 * 62
          val hueClose =
            existing.hsv[1] > 0.18f &&
              cand.hsv[1] > 0.18f &&
              hueDiffDeg(existing.hsv[0], cand.hsv[0]) < 32f &&
              kotlin.math.abs(existing.hsv[2] - cand.hsv[2]) < 0.25f
          rgbClose || hueClose
        }
        if (!tooClose) {
          chosen.add(cand)
        }
      }
      // Backfill if monochrome / very narrow palette
      for (cand in scored) {
        if (chosen.size >= BLOB_COUNT) break
        if (chosen.none { it.color == cand.color }) {
          chosen.add(cand)
        }
      }

      val sumWeights = chosen.sumOf { it.cluster.count.toDouble() }.coerceAtLeast(1.0)
      val rawSwatches = chosen.map { sc ->
        val rawRatio = (sc.cluster.count.toDouble() / sumWeights).toFloat().coerceIn(0.10f, 0.55f)
        Swatch(clampSwatchColor(sc.color), rawRatio)
      }.toMutableList()

      while (rawSwatches.size < BLOB_COUNT) {
        val src = rawSwatches[rawSwatches.size % chosen.size]
        rawSwatches.add(Swatch(blendColor(src.color, Color.rgb(10, 10, 16), 0.30f), src.weight * 0.72f))
      }

      val finalTotal = rawSwatches.sumOf { it.weight.toDouble() }.toFloat().coerceAtLeast(0.01f)
      val normalized = rawSwatches.map { Swatch(it.color, it.weight / finalTotal) }

      // Anchor base to the darkest extracted cluster (NOT the gray global average!)
      val darkest = chosen.minByOrNull { it.hsv[2] }?.color ?: Color.rgb(
        (avgR / totalCount).toInt().coerceIn(0, 255),
        (avgG / totalCount).toInt().coerceIn(0, 255),
        (avgB / totalCount).toInt().coerceIn(0, 255)
      )
      val darkBase = blendColor(darkest, Color.rgb(6, 6, 10), 0.62f)
      return ExtractedPalette(darkBase, normalized)
    }

    private fun openUriStream(context: Context, uriStr: String): InputStream? {
      if (uriStr.startsWith("data:image")) {
        val commaIdx = uriStr.indexOf(',')
        if (commaIdx < 0) return null
        val bytes = Base64.decode(uriStr.substring(commaIdx + 1), Base64.DEFAULT)
        return ByteArrayInputStream(bytes)
      }
      if (uriStr.startsWith("http://") || uriStr.startsWith("https://")) {
        val conn = URL(uriStr).openConnection() as HttpURLConnection
        conn.connectTimeout = 5000
        conn.readTimeout = 5000
        conn.instanceFollowRedirects = true
        return conn.inputStream
      }
      val uri = Uri.parse(uriStr)
      return context.contentResolver.openInputStream(uri)
    }

    private fun decodeSmallBitmap(context: Context, uriStr: String): Bitmap? {
      val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      openUriStream(context, uriStr)?.use { BitmapFactory.decodeStream(it, null, boundsOpts) }
      val maxDim = max(boundsOpts.outWidth, boundsOpts.outHeight)
      var sample = 1
      while (maxDim > 0 && maxDim / (sample * 2) >= 64) {
        sample *= 2
      }
      val decodeOpts = BitmapFactory.Options().apply {
        inSampleSize = sample
        inPreferredConfig = Bitmap.Config.ARGB_8888
      }
      return openUriStream(context, uriStr)?.use { BitmapFactory.decodeStream(it, null, decodeOpts) }
    }
  }

  private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG)
  private var artworkUri: String? = null
  private var activeFlag: Boolean = true
  private var dimAmount: Float = 0.25f

  private var prevPalette: ExtractedPalette = defaultPalette
  private var targetPalette: ExtractedPalette = defaultPalette
  private var crossfadeStartNanos: Long = 0L
  private var crossfadeActive: Boolean = false
  private var startNanos: Long = System.nanoTime()
  private var currentTimeSec: Float = 0f
  private var choreographerPosted: Boolean = false

  // Distinct corner/edge orbits so vivid hues stay separated while drifting smoothly
  private val baseX = floatArrayOf(0.14f, 0.86f, 0.20f, 0.84f, 0.52f)
  private val baseY = floatArrayOf(0.18f, 0.24f, 0.84f, 0.78f, 0.48f)
  private val ampX = floatArrayOf(0.10f, 0.10f, 0.11f, 0.10f, 0.09f)
  private val ampY = floatArrayOf(0.10f, 0.11f, 0.10f, 0.11f, 0.09f)
  private val freqX = floatArrayOf(0.32f, 0.26f, 0.23f, 0.35f, 0.29f)
  private val freqY = floatArrayOf(0.28f, 0.34f, 0.29f, 0.22f, 0.25f)
  private val phase = floatArrayOf(0.0f, 1.5f, 3.0f, 4.4f, 5.6f)

  private val frameCallback = object : Choreographer.FrameCallback {
    override fun doFrame(frameTimeNanos: Long) {
      choreographerPosted = false
      if (!isAttachedToWindow) return

      currentTimeSec = ((frameTimeNanos - startNanos) / 1_000_000_000.0).toFloat()
      if (crossfadeActive) {
        val elapsedMs = (frameTimeNanos - crossfadeStartNanos) / 1_000_000.0
        if (elapsedMs >= CROSSFADE_MS) {
          crossfadeActive = false
          prevPalette = targetPalette
        }
      }

      invalidate()
      if (activeFlag || crossfadeActive) {
        scheduleFrame()
      }
    }
  }

  init {
    setWillNotDraw(false)
  }

  private fun scheduleFrame() {
    if (choreographerPosted || !isAttachedToWindow) return
    choreographerPosted = true
    Choreographer.getInstance().postFrameCallback(frameCallback)
  }

  private fun stopFrame() {
    if (choreographerPosted) {
      choreographerPosted = false
      Choreographer.getInstance().removeFrameCallback(frameCallback)
    }
  }

  private fun applyTargetPalette(next: ExtractedPalette, animate: Boolean) {
    if (!animate) {
      prevPalette = next
      targetPalette = next
      crossfadeActive = false
      invalidate()
      return
    }
    prevPalette = currentBlendedPalette(System.nanoTime())
    targetPalette = next
    crossfadeStartNanos = System.nanoTime()
    crossfadeActive = true
    scheduleFrame()
  }

  private fun currentBlendedPalette(nowNanos: Long): ExtractedPalette {
    if (!crossfadeActive) return targetPalette
    val t = ((nowNanos - crossfadeStartNanos) / 1_000_000.0 / CROSSFADE_MS).toFloat().coerceIn(0f, 1f)
    val smooth = t * t * (3f - 2f * t)
    val base = blendColor(prevPalette.baseColor, targetPalette.baseColor, smooth)
    val swatches = List(BLOB_COUNT) { i ->
      val a = prevPalette.swatches.getOrElse(i) { prevPalette.swatches.last() }
      val b = targetPalette.swatches.getOrElse(i) { targetPalette.swatches.last() }
      Swatch(
        color = blendColor(a.color, b.color, smooth),
        weight = a.weight + (b.weight - a.weight) * smooth
      )
    }
    return ExtractedPalette(base, swatches)
  }

  fun setArtworkUri(uri: String?) {
    val normalized = uri?.takeIf { it.isNotBlank() }
    if (artworkUri == normalized) return
    artworkUri = normalized
    if (normalized == null) return

    val cached = paletteCache.get(normalized)
    if (cached != null) {
      applyTargetPalette(cached, animate = isAttachedToWindow)
      return
    }

    val expectedUri = normalized
    val appCtx = context.applicationContext
    extractorExecutor.execute {
      val extracted = try {
        val bmp = decodeSmallBitmap(appCtx, expectedUri)
        if (bmp != null) {
          val pal = extractPaletteFromBitmap(bmp)
          bmp.recycle()
          pal
        } else {
          null
        }
      } catch (_: Throwable) {
        null
      }
      if (extracted != null) {
        paletteCache.put(expectedUri, extracted)
        mainHandler.post {
          if (artworkUri == expectedUri) {
            applyTargetPalette(extracted, animate = isAttachedToWindow)
          }
        }
      }
    }
  }

  fun setFallbackPaletteCsv(csv: String?) {
    if (csv.isNullOrBlank()) return
    // Only use fallback immediately when no artwork cache has settled yet
    val currentUri = artworkUri
    if (currentUri != null && paletteCache.get(currentUri) != null) return

    val parts = csv.split(',').map { it.trim() }.filter { it.isNotEmpty() }
    val parsedColors = parts.mapNotNull { hex ->
      try {
        clampSwatchColor(Color.parseColor(hex))
      } catch (_: IllegalArgumentException) {
        null
      }
    }
    if (parsedColors.isEmpty()) return

    val c0 = parsedColors[0]
    val c1 = parsedColors.getOrElse(1) { c0 }
    val c2 = parsedColors.getOrElse(2) { c1 }
    val base = blendColor(c2, Color.rgb(12, 12, 16), 0.5f)
    val fallback = ExtractedPalette(
      baseColor = base,
      swatches = listOf(
        Swatch(c0, 0.34f),
        Swatch(c1, 0.24f),
        Swatch(c2, 0.18f),
        Swatch(blendColor(c0, c1, 0.5f), 0.14f),
        Swatch(blendColor(c1, c2, 0.5f), 0.10f)
      )
    )
    applyTargetPalette(fallback, animate = false)
  }

  fun setActive(active: Boolean) {
    if (activeFlag == active) return
    activeFlag = active
    if (active && isAttachedToWindow) {
      scheduleFrame()
    } else if (!crossfadeActive) {
      stopFrame()
    }
  }

  fun setDimAmount(dim: Float) {
    val clamped = dim.coerceIn(0f, 0.85f)
    if (dimAmount == clamped) return
    dimAmount = clamped
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val w = width.toFloat()
    val h = height.toFloat()
    if (w <= 1f || h <= 1f) return

    val nowNanos = System.nanoTime()
    val pal = currentBlendedPalette(nowNanos)
    val maxDim = max(w, h)

    // Base fill anchored to darkest extracted tone (never flat gray average)
    canvas.drawColor(pal.baseColor)

    // Draw tighter, well-separated quadrant radial gradients so distinct colors remain clear
    val twoPi = (PI * 2.0).toFloat()
    for (i in 0 until min(BLOB_COUNT, pal.swatches.size)) {
      val sw = pal.swatches[i]
      val cx = (baseX[i] + sin(currentTimeSec * freqX[i] * twoPi * 0.24f + phase[i]) * ampX[i]) * w
      val cy = (baseY[i] + cos(currentTimeSec * freqY[i] * twoPi * 0.22f + phase[i] * 1.3f) * ampY[i]) * h
      // Keep radii compact enough that neighboring colors meet smoothly without averaging into mud
      val weightScale = sqrt(sw.weight.coerceIn(0.08f, 0.55f) / 0.20f).coerceIn(0.76f, 1.24f)
      val radius = maxDim * 0.46f * weightScale

      val alphaStrong = ((0.68f + sw.weight * 0.55f).coerceIn(0.62f, 0.96f) * 255f).toInt()
      val alphaMid = (alphaStrong * 0.58f).toInt()
      val alphaOuter = (alphaStrong * 0.18f).toInt()
      val cStrong = Color.argb(alphaStrong, Color.red(sw.color), Color.green(sw.color), Color.blue(sw.color))
      val cMid = Color.argb(alphaMid, Color.red(sw.color), Color.green(sw.color), Color.blue(sw.color))
      val cOuter = Color.argb(alphaOuter, Color.red(sw.color), Color.green(sw.color), Color.blue(sw.color))
      val cClear = Color.argb(0, Color.red(sw.color), Color.green(sw.color), Color.blue(sw.color))

      paint.shader = RadialGradient(
        cx,
        cy,
        radius,
        intArrayOf(cStrong, cMid, cOuter, cClear),
        floatArrayOf(0f, 0.36f, 0.72f, 1f),
        Shader.TileMode.CLAMP
      )
      canvas.drawRect(0f, 0f, w, h, paint)
    }

    paint.shader = null
    if (dimAmount > 0.005f) {
      val scrimAlpha = (dimAmount * 255f).toInt().coerceIn(0, 140)
      canvas.drawColor(Color.argb(scrimAlpha, 6, 6, 10))
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (activeFlag || crossfadeActive) {
      scheduleFrame()
    }
  }

  override fun onDetachedFromWindow() {
    stopFrame()
    super.onDetachedFromWindow()
  }
}
