package com.LyricWave.app

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

class LyricWaveDynamicBackdropManager : SimpleViewManager<LyricWaveDynamicBackdropView>() {
  override fun getName(): String = REACT_CLASS

  override fun createViewInstance(reactContext: ThemedReactContext): LyricWaveDynamicBackdropView {
    return LyricWaveDynamicBackdropView(reactContext)
  }

  @ReactProp(name = "artworkUri")
  fun setArtworkUri(view: LyricWaveDynamicBackdropView, uri: String?) {
    view.setArtworkUri(uri)
  }

  @ReactProp(name = "fallbackPaletteCsv")
  fun setFallbackPaletteCsv(view: LyricWaveDynamicBackdropView, csv: String?) {
    view.setFallbackPaletteCsv(csv)
  }

  @ReactProp(name = "active", defaultBoolean = true)
  fun setActive(view: LyricWaveDynamicBackdropView, active: Boolean) {
    view.setActive(active)
  }

  @ReactProp(name = "dimAmount", defaultFloat = 0.25f)
  fun setDimAmount(view: LyricWaveDynamicBackdropView, dimAmount: Float) {
    view.setDimAmount(dimAmount)
  }

  companion object {
    const val REACT_CLASS = "LyricWaveDynamicBackdrop"
  }
}
