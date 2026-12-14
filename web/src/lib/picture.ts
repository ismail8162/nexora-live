/**
 * Picture adjustments applied to the camera on the phone (before the overlay, so the
 * scoreboard keeps its real colours). Every value is -100..100 except sharpness (0..100);
 * 0 means unchanged, and unchanged settings cost nothing on the phone.
 */
export interface Picture {
  brightness: number
  contrast: number
  saturation: number
  sharpness: number
  warmth: number
  /** A colour effect on top (app 0.3.1+); missing means none. */
  effect?: PictureEffect
}

export type PictureEffect = "none" | "bw" | "sepia"

export const PICTURE_EFFECTS: { value: PictureEffect; label: string }[] = [
  { value: "none", label: "None" },
  { value: "bw", label: "Black & white" },
  { value: "sepia", label: "Old photo" },
]

export const NEUTRAL: Picture = { brightness: 0, contrast: 0, saturation: 0, sharpness: 0, warmth: 0, effect: "none" }

export const PICTURE_PRESETS: { id: string; label: string; hint: string; value: Picture }[] = [
  { id: 'natural', label: 'Natural', hint: 'Camera as it is', value: NEUTRAL },
  { id: 'vivid', label: 'Vivid', hint: 'Richer colours', value: { brightness: 0, contrast: 15, saturation: 35, sharpness: 20, warmth: 0 } },
  { id: 'sports', label: 'Sports', hint: 'Crisp ground and kits', value: { brightness: 5, contrast: 20, saturation: 20, sharpness: 40, warmth: 0 } },
  { id: 'evening', label: 'Evening', hint: 'Lifts a dim picture', value: { brightness: 30, contrast: -10, saturation: 10, sharpness: 10, warmth: 10 } },
  { id: 'warm', label: 'Warm', hint: 'Golden tone', value: { brightness: 0, contrast: 5, saturation: 10, sharpness: 0, warmth: 40 } },
  { id: 'cool', label: 'Cool', hint: 'Blue tone', value: { brightness: 0, contrast: 5, saturation: 0, sharpness: 0, warmth: -40 } },
]

export const PICTURE_SLIDERS: { key: Exclude<keyof Picture, 'effect'>; label: string; min: number }[] = [
  { key: 'brightness', label: 'Brightness', min: -100 },
  { key: 'contrast', label: 'Contrast', min: -100 },
  { key: 'saturation', label: 'Colour', min: -100 },
  { key: 'sharpness', label: 'Sharpness', min: 0 },
  { key: 'warmth', label: 'Warm / cool', min: -100 },
]

const clamp = (v: unknown, lo: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(100, Math.max(lo, v))) : 0

export function sanitizePicture(raw: unknown): Picture {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    brightness: clamp(o.brightness, -100),
    contrast: clamp(o.contrast, -100),
    saturation: clamp(o.saturation, -100),
    sharpness: clamp(o.sharpness, 0),
    warmth: clamp(o.warmth, -100),
    effect: PICTURE_EFFECTS.some((e) => e.value === o.effect) ? (o.effect as PictureEffect) : "none",
  }
}

/** Same slider values (the effect is chosen on its own). */
export function samePicture(a: Picture, b: Picture): boolean {
  return PICTURE_SLIDERS.every(({ key }) => a[key] === b[key])
}

/** The preset these values match, or null when they were changed by hand. */
export function matchingPreset(p: Picture): string | null {
  return PICTURE_PRESETS.find((x) => samePicture(x.value, p))?.id ?? null
}

/** Rough CSS stand-in for the browser preview only (the phone uses real GPU filters). */
export function pictureCssFilter(p: Picture): string {
  const effect = p.effect === "bw" ? "grayscale(1)" : p.effect === "sepia" ? "sepia(0.85)" : ""
  if (samePicture(p, NEUTRAL)) return effect || "none"
  const parts = [
    `brightness(${1 + p.brightness / 400})`,
    `contrast(${1 + (p.contrast / 100) * 0.4})`,
    `saturate(${1 + (p.saturation / 100) * 0.8})`,
  ]
  if (p.warmth > 0) parts.push(`sepia(${(p.warmth / 100) * 0.35})`)
  if (p.warmth < 0) parts.push(`hue-rotate(${(p.warmth / 100) * 12}deg)`)
  if (effect) parts.push(effect)
  return parts.join(' ')
}

const KEY = 'nxl-picture'

export function loadPicture(): Picture {
  try {
    return sanitizePicture(JSON.parse(localStorage.getItem(KEY) ?? '{}'))
  } catch {
    return NEUTRAL
  }
}

export function savePicture(p: Picture): void {
  localStorage.setItem(KEY, JSON.stringify(p))
}
