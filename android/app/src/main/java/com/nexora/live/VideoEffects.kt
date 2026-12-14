package com.nexora.live

import com.pedro.encoder.input.gl.render.filters.BaseFilterRender
import com.pedro.encoder.input.gl.render.filters.BrightnessFilterRender
import com.pedro.encoder.input.gl.render.filters.ContrastFilterRender
import com.pedro.encoder.input.gl.render.filters.GreyScaleFilterRender
import com.pedro.encoder.input.gl.render.filters.SepiaFilterRender
import com.pedro.encoder.input.gl.render.filters.SaturationFilterRender
import com.pedro.encoder.input.gl.render.filters.SharpnessFilterRender
import com.pedro.encoder.input.gl.render.filters.TemperatureFilterRender
import com.pedro.library.view.GlStreamInterface
import org.json.JSONObject

/** Picture adjustments from the web app; every value is -100..100 (sharpness 0..100), 0 = unchanged. */
data class Picture(
  val brightness: Int = 0,
  val contrast: Int = 0,
  val saturation: Int = 0,
  val sharpness: Int = 0,
  val warmth: Int = 0,
  /** "none", "bw" (black & white) or "sepia". */
  val effect: String = "none",
) {
  companion object {
    fun from(json: String): Picture = runCatching {
      val o = JSONObject(json)
      Picture(
        brightness = o.optInt("brightness").coerceIn(-100, 100),
        contrast = o.optInt("contrast").coerceIn(-100, 100),
        saturation = o.optInt("saturation").coerceIn(-100, 100),
        sharpness = o.optInt("sharpness").coerceIn(0, 100),
        warmth = o.optInt("warmth").coerceIn(-100, 100),
        effect = o.optString("effect", "none").takeIf { it in EFFECTS } ?: "none",
      )
    }.getOrDefault(Picture())

    val EFFECTS = setOf("none", "bw", "sepia")
  }
}

/**
 * The GL filter chain: picture filters first (camera only), the overlay last, so the
 * scoreboard, logos and text keep their real colours. Only non-neutral filters run, to save
 * battery and heat; while the set of active filters stays the same, slider moves only update values.
 */
class VideoEffects(private val gl: GlStreamInterface, private val overlay: OverlayRenderer) {

  var picture = Picture(); private set
  private val active = linkedMapOf<String, BaseFilterRender>()

  /** Rebuild the whole chain. Call while the GL pipeline is running. */
  fun rebuild() {
    runCatching { gl.clearFilters() }
    active.clear()
    for (key in activeKeys(picture)) {
      val f = create(key)
      setValue(f, picture)
      active[key] = f
      gl.addFilter(f)
    }
    gl.addFilter(overlay.newFilter())
  }

  fun setPicture(p: Picture, running: Boolean) {
    val sameSet = activeKeys(p) == active.keys.toList()
    picture = p
    if (!running) return
    if (sameSet) active.values.forEach { setValue(it, p) } else rebuild()
  }

  private fun activeKeys(p: Picture) = buildList {
    if (p.effect == "bw") add("bw")
    if (p.effect == "sepia") add("sepia")
    if (p.brightness != 0) add("brightness")
    if (p.contrast != 0) add("contrast")
    if (p.saturation != 0) add("saturation")
    if (p.warmth != 0) add("warmth")
    if (p.sharpness != 0) add("sharpness")
  }

  private fun create(key: String): BaseFilterRender = when (key) {
    "brightness" -> BrightnessFilterRender()
    "contrast" -> ContrastFilterRender()
    "saturation" -> SaturationFilterRender()
    "warmth" -> TemperatureFilterRender()
    "bw" -> GreyScaleFilterRender()
    "sepia" -> SepiaFilterRender()
    else -> SharpnessFilterRender()
  }

  /** Maps the -100..100 sliders onto gentle ranges so no setting looks broken. */
  private fun setValue(f: BaseFilterRender, p: Picture) {
    when (f) {
      is BrightnessFilterRender -> f.setBrightness(p.brightness / 100f * 0.25f)
      is ContrastFilterRender -> f.setContrast(1f + p.contrast / 100f * 0.4f)
      is SaturationFilterRender -> f.setSaturation(p.saturation / 100f * 0.6f)
      is TemperatureFilterRender -> f.setTemperature(0.5f + p.warmth / 100f * 0.25f)
      is SharpnessFilterRender -> f.setSharpness(p.sharpness / 100f * 0.5f)
    }
  }
}
