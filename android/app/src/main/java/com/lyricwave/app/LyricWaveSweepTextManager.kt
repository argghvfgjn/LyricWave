package com.LyricWave.app

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

class LyricWaveSweepTextManager : SimpleViewManager<LyricWaveSweepTextView>() {
  override fun getName(): String = REACT_CLASS

  override fun createViewInstance(reactContext: ThemedReactContext): LyricWaveSweepTextView {
    return LyricWaveSweepTextView(reactContext)
  }

  @ReactProp(name = "text")
  fun setText(view: LyricWaveSweepTextView, value: String?) {
    view.setTextValue(value)
  }

  @ReactProp(name = "fontSize", defaultFloat = 36f)
  fun setFontSize(view: LyricWaveSweepTextView, value: Float) {
    view.setFontSizeSp(value)
  }

  @ReactProp(name = "lineHeight", defaultFloat = 43f)
  fun setLineHeight(view: LyricWaveSweepTextView, value: Float) {
    view.setLineHeightSp(value)
  }

  @ReactProp(name = "fontWeight", defaultInt = 800)
  fun setFontWeight(view: LyricWaveSweepTextView, value: Int) {
    view.setFontWeightInt(value)
  }

  @ReactProp(name = "letterSpacing", defaultFloat = -0.6f)
  fun setLetterSpacing(view: LyricWaveSweepTextView, value: Float) {
    view.setLetterSpacingDp(value)
  }

  @ReactProp(name = "baseAlpha", defaultFloat = 0.21f)
  fun setBaseAlpha(view: LyricWaveSweepTextView, value: Float) {
    view.setBaseAlpha(value)
  }

  @ReactProp(name = "featherRatio", defaultFloat = 0.22f)
  fun setFeatherRatio(view: LyricWaveSweepTextView, value: Float) {
    view.setFeatherRatio(value)
  }

  @ReactProp(name = "startMs", defaultDouble = 0.0)
  fun setStartMs(view: LyricWaveSweepTextView, value: Double) {
    view.setStartMs(value)
  }

  @ReactProp(name = "endMs", defaultDouble = 1000.0)
  fun setEndMs(view: LyricWaveSweepTextView, value: Double) {
    view.setEndMs(value)
  }

  @ReactProp(name = "anchorPosMs", defaultDouble = 0.0)
  fun setAnchorPosMs(view: LyricWaveSweepTextView, value: Double) {
    view.setAnchorPosMs(value)
  }

  @ReactProp(name = "anchorWallMs", defaultDouble = 0.0)
  fun setAnchorWallMs(view: LyricWaveSweepTextView, value: Double) {
    view.setAnchorWallMs(value)
  }

  @ReactProp(name = "isPlaying", defaultBoolean = false)
  fun setIsPlaying(view: LyricWaveSweepTextView, value: Boolean) {
    view.setIsPlaying(value)
  }

  @ReactProp(name = "isLineActive", defaultBoolean = false)
  fun setIsLineActive(view: LyricWaveSweepTextView, value: Boolean) {
    view.setIsLineActive(value)
  }

  @ReactProp(name = "fadeOutMs", defaultInt = 45)
  fun setFadeOutMs(view: LyricWaveSweepTextView, value: Int) {
    view.setFadeOutMs(value)
  }

  @ReactProp(name = "syncNonce", defaultInt = 0)
  fun setSyncNonce(view: LyricWaveSweepTextView, value: Int) {
    view.setSyncNonce(value)
  }

  override fun onAfterUpdateTransaction(view: LyricWaveSweepTextView) {
    super.onAfterUpdateTransaction(view)
    view.commitProps()
  }

  companion object {
    const val REACT_CLASS = "LyricWaveSweepText"
  }
}
