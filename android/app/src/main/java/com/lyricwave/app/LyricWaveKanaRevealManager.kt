package com.LyricWave.app

import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewGroupManager
import com.facebook.react.uimanager.annotations.ReactProp

class LyricWaveKanaRevealManager : ViewGroupManager<LyricWaveKanaRevealView>() {
  override fun getName(): String = REACT_CLASS

  override fun createViewInstance(reactContext: ThemedReactContext): LyricWaveKanaRevealView {
    return LyricWaveKanaRevealView(reactContext)
  }

  @ReactProp(name = "revealActive", defaultBoolean = true)
  fun setRevealActive(view: LyricWaveKanaRevealView, active: Boolean) {
    view.setRevealActive(active)
  }

  @ReactProp(name = "slideOffsetDp", defaultFloat = 8f)
  fun setSlideOffsetDp(view: LyricWaveKanaRevealView, offsetDp: Float) {
    view.setSlideOffsetDp(offsetDp)
  }

  @ReactProp(name = "durationMs", defaultInt = 220)
  fun setDurationMs(view: LyricWaveKanaRevealView, durationMs: Int) {
    view.setDurationMs(durationMs)
  }

  @ReactProp(name = "animated", defaultBoolean = true)
  fun setAnimated(view: LyricWaveKanaRevealView, animated: Boolean) {
    view.setAnimated(animated)
  }

  companion object {
    const val REACT_CLASS = "LyricWaveKanaReveal"
  }
}
