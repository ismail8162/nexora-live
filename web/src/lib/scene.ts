/**
 * Overlay layers (logos, images, text) and saved scenes.
 *
 * Everything is laid out on a 1920×1080 canvas, the same size overlay pages are designed for.
 * Positions and sizes are stored in percent of that canvas, so they stay right at any resolution.
 * Image pixels are not stored here: only an `imageId` that points into the phone's image store
 * (IndexedDB, see imageStore.ts).
 */

export const CANVAS_W = 1920
export const CANVAS_H = 1080
export const MAX_ITEMS = 12
export const MAX_SCENES = 20
export const MAX_TEXT = 120

export type TextBg = 'none' | 'dark' | 'light' | 'accent' | 'live'

interface ItemBase {
  id: string
  name: string
  visible: boolean
  /** Left edge, percent of canvas width. */
  x: number
  /** Top edge, percent of canvas height. */
  y: number
}

export interface ImageItem extends ItemBase {
  kind: 'image'
  imageId: string
  /** Width, percent of canvas width. */
  w: number
  /** Image height divided by its width. */
  aspect: number
  /** 0.1 to 1. */
  opacity: number
}

export interface TextItem extends ItemBase {
  kind: 'text'
  text: string
  /** Font size in pixels on the 1080p canvas. */
  size: number
  color: string
  bg: TextBg
  bold: boolean
}

export type OverlayItem = ImageItem | TextItem

export interface SavedScene {
  id: string
  name: string
  scoreboardVisible: boolean
  items: OverlayItem[]
}

/** What the phone (and the browser preview) draws. */
export interface ComposedScene {
  scoreboard: { url: string; visible: boolean }
  items: OverlayItem[]
}

export const TEXT_COLORS = ['#ffffff', '#ffd54a', '#ff3b51', '#a897ff', '#3ccf7f', '#4cc2ff', '#0b0b0d'] as const

export const TEXT_BGS: { value: TextBg; label: string; css: string }[] = [
  { value: 'none', label: 'None', css: 'transparent' },
  { value: 'dark', label: 'Dark', css: 'rgb(9 9 10 / 0.78)' },
  { value: 'light', label: 'Light', css: 'rgb(255 255 255 / 0.92)' },
  { value: 'accent', label: 'Purple', css: '#8b74ff' },
  { value: 'live', label: 'Red', css: '#ff3b51' },
]

export const TEXT_SIZE_MIN = 20
export const TEXT_SIZE_MAX = 200
export const IMAGE_W_MIN = 3
export const IMAGE_W_MAX = 100

const MARGIN = 2.5

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback)

/** Height of an image item in percent of the canvas height. */
export function imageHeightPct(item: Pick<ImageItem, 'w' | 'aspect'>): number {
  return (item.w * item.aspect * CANVAS_W) / CANVAS_H
}

export function newTextItem(count: number): TextItem {
  return {
    id: newId(),
    kind: 'text',
    name: `Text ${count + 1}`,
    visible: true,
    // Lower third, above the scoreboard strip.
    x: MARGIN,
    y: 70,
    text: 'NEXORA Live',
    size: 56,
    color: '#ffffff',
    bg: 'dark',
    bold: true,
  }
}

export function newImageItem(imageId: string, aspect: number, name: string): ImageItem {
  const a = clamp(aspect, 0.05, 20)
  // Logos start small in the top-right corner; tall images get a smaller width so they fit.
  const w = clamp(Math.min(14, (80 * CANVAS_H) / CANVAS_W / a), IMAGE_W_MIN, IMAGE_W_MAX)
  return fitInside({
    id: newId(),
    kind: 'image',
    name: name.slice(0, 40) || 'Image',
    visible: true,
    imageId,
    w,
    aspect: a,
    opacity: 1,
    x: 100 - w - MARGIN,
    y: MARGIN + 1,
  })
}

/** Keeps an image fully on the canvas (text can't be measured here, so only its corner is kept inside). */
export function fitInside<T extends OverlayItem>(item: T): T {
  if (item.kind === 'image') {
    const w = clamp(item.w, IMAGE_W_MIN, IMAGE_W_MAX)
    const h = imageHeightPct({ w, aspect: item.aspect })
    return { ...item, w, x: clamp(item.x, 0, Math.max(0, 100 - w)), y: clamp(item.y, 0, Math.max(0, 100 - h)) }
  }
  return { ...item, x: clamp(item.x, 0, 96), y: clamp(item.y, 0, 96) }
}

export type Spot = 'tl' | 'tc' | 'tr' | 'cl' | 'c' | 'cr' | 'bl' | 'bc' | 'br'
export const SPOTS: Spot[] = ['tl', 'tc', 'tr', 'cl', 'c', 'cr', 'bl', 'bc', 'br']

/** Moves an item of the given size (percent) to one of nine places on the canvas. */
export function placeAt<T extends OverlayItem>(item: T, spot: Spot, size: { w: number; h: number }): T {
  const col = spot === 'c' ? 'c' : spot[1]
  const row = spot === 'c' ? 'c' : spot[0]
  const x = col === 'l' ? MARGIN : col === 'r' ? 100 - size.w - MARGIN : (100 - size.w) / 2
  const y = row === 't' ? MARGIN + 1 : row === 'b' ? 100 - size.h - MARGIN - 1 : (100 - size.h) / 2
  return { ...item, x: clamp(x, 0, 100), y: clamp(y, 0, 100) }
}

function sanitizeItem(raw: unknown): OverlayItem | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const base = {
    id: str(o.id, '') || newId(),
    name: str(o.name, '').slice(0, 40),
    visible: o.visible !== false,
    x: clamp(num(o.x, 0), 0, 100),
    y: clamp(num(o.y, 0), 0, 100),
  }
  if (o.kind === 'image') {
    const imageId = str(o.imageId, '')
    if (!/^[a-z0-9]{1,40}$/i.test(imageId)) return null
    return {
      ...base,
      kind: 'image',
      name: base.name || 'Image',
      imageId,
      w: clamp(num(o.w, 14), IMAGE_W_MIN, IMAGE_W_MAX),
      aspect: clamp(num(o.aspect, 1), 0.05, 20),
      opacity: clamp(num(o.opacity, 1), 0.1, 1),
    }
  }
  if (o.kind === 'text') {
    const color = str(o.color, '#ffffff')
    const bg = str(o.bg, 'dark') as TextBg
    return {
      ...base,
      kind: 'text',
      name: base.name || 'Text',
      text: str(o.text, '').slice(0, MAX_TEXT),
      size: clamp(num(o.size, 56), TEXT_SIZE_MIN, TEXT_SIZE_MAX),
      color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#ffffff',
      bg: TEXT_BGS.some((b) => b.value === bg) ? bg : 'dark',
      bold: o.bold !== false,
    }
  }
  return null
}

/** Cleans items read from storage or received from another page. Drops anything malformed. */
export function sanitizeItems(raw: unknown): OverlayItem[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: OverlayItem[] = []
  for (const r of raw) {
    const item = sanitizeItem(r)
    if (!item || seen.has(item.id)) continue
    seen.add(item.id)
    out.push(item)
    if (out.length >= MAX_ITEMS) break
  }
  return out
}

export function sanitizeScene(raw: unknown): ComposedScene {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const sb = (o.scoreboard && typeof o.scoreboard === 'object' ? o.scoreboard : {}) as Record<string, unknown>
  const url = str(sb.url, '').trim()
  const okUrl = /^https?:\/\//i.test(url) ? url : ''
  return { scoreboard: { url: okUrl, visible: !!okUrl && sb.visible === true }, items: sanitizeItems(o.items) }
}

export function composeScene(overlayUrl: string, scoreboardVisible: boolean, items: OverlayItem[]): ComposedScene {
  const url = overlayUrl.trim()
  return { scoreboard: { url, visible: !!url && scoreboardVisible }, items }
}

export function sceneMatches(s: SavedScene, scoreboardVisible: boolean, items: OverlayItem[]): boolean {
  return s.scoreboardVisible === scoreboardVisible && JSON.stringify(s.items) === JSON.stringify(items)
}

/** Image ids still in use by the current layers or any saved scene. */
export function usedImageIds(items: OverlayItem[], scenes: SavedScene[]): Set<string> {
  const ids = new Set<string>()
  for (const list of [items, ...scenes.map((s) => s.items)]) {
    for (const i of list) if (i.kind === 'image') ids.add(i.imageId)
  }
  return ids
}

// ---------------------------------------------------------------- storage

const ITEMS_KEY = 'nxl-items'
const SCENES_KEY = 'nxl-scenes'

export function loadItems(): OverlayItem[] {
  try {
    return sanitizeItems(JSON.parse(localStorage.getItem(ITEMS_KEY) ?? '[]'))
  } catch {
    return []
  }
}

export function saveItems(items: OverlayItem[]): void {
  localStorage.setItem(ITEMS_KEY, JSON.stringify(items))
}

export function loadScenes(): SavedScene[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SCENES_KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter((s) => s && typeof s === 'object')
      .slice(0, MAX_SCENES)
      .map((s) => ({
        id: str(s.id, '') || newId(),
        name: str(s.name, 'Scene').slice(0, 30) || 'Scene',
        scoreboardVisible: s.scoreboardVisible !== false,
        items: sanitizeItems(s.items),
      }))
  } catch {
    return []
  }
}

export function saveScenes(scenes: SavedScene[]): void {
  localStorage.setItem(SCENES_KEY, JSON.stringify(scenes))
}
