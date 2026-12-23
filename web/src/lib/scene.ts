/**
 * Overlay layers (logos, images, text) and saved scenes.
 *
 * Everything is laid out on a 1920×1080 canvas (1080×1920 when the phone films upright).
 * Positions and sizes are stored in percent of that canvas, so they stay right at any resolution.
 * Image pixels are not stored here: only an `imageId` that points into the phone's image store
 * (IndexedDB, see imageStore.ts).
 */

export interface Canvas {
  w: number
  h: number
}
export const LANDSCAPE: Canvas = { w: 1920, h: 1080 }
export const PORTRAIT: Canvas = { w: 1080, h: 1920 }
export const canvasOf = (portrait: boolean): Canvas => (portrait ? PORTRAIT : LANDSCAPE)

/** The scoreboard page is always 1920×1080. Its height in percent of the canvas, at full canvas width. */
export const pageHeightPct = (c: Canvas): number => (((c.w * 9) / 16) / c.h) * 100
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
  /** Its place in upright video, once moved there. size: image width in percent, or font size. */
  v?: { x: number; y: number; size: number }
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

/**
 * Where the scoreboard page sits. The page is always laid out at a full 1920×1080 (as its designer
 * made it) and then shrunk by `scale`, with its top-left corner at x/y (percent of the canvas).
 * It may stick out past an edge, so a strip at the bottom of the page can be moved up to the top.
 * In upright video scale 1 is the page as wide as the picture.
 */
export interface ScoreboardBox {
  x: number
  y: number
  scale: number
}

export const SB_SCALE_MIN = 0.3
/** The app redraws the scoreboard page at the bigger size, so the strip stays sharp up to here. */
export const SB_SCALE_MAX = 3
export const DEFAULT_SB_BOX: ScoreboardBox = { x: 0, y: 0, scale: 1 }
/** Upright video: the page's strip sits a little above the bottom, where apps put their own buttons. */
export const DEFAULT_SB_BOX_V: ScoreboardBox = { x: 0, y: 88 - pageHeightPct(PORTRAIT), scale: 1 }
export const defaultBox = (c: Canvas): ScoreboardBox => (c.h > c.w ? DEFAULT_SB_BOX_V : DEFAULT_SB_BOX)

export interface SavedScene {
  id: string
  name: string
  scoreboardVisible: boolean
  /** Missing in scenes saved before the scoreboard could be moved: those keep it where it is. */
  scoreboardBox?: ScoreboardBox
  /** The same for upright video. */
  scoreboardBoxV?: ScoreboardBox
  items: OverlayItem[]
}

/** Place and size of the live chat on the picture. */
export interface ChatPlace {
  x: number
  y: number
  scale: number
}
/** The live chat (Facebook and YouTube) drawn on the video; the messages come from the phone while live. */
export interface CommentsBox extends ChatPlace {
  visible: boolean
  /** Its place in upright video. */
  v: ChatPlace
}

export type ChatFrom = 'facebook' | 'youtube'
/** One chat message as drawn in the box (public text). */
export interface ShownComment {
  id: string
  name: string
  message: string
  from?: ChatFrom
}

/** The chat box at scale 1, in canvas pixels. */
export const CHAT_W = 560
export const CHAT_H = 430
export const CHAT_SCALE_MIN = 0.5
export const CHAT_SCALE_MAX = 2.2
export const DEFAULT_COMMENTS: CommentsBox = {
  visible: false,
  x: 2.5,
  y: 14,
  scale: 1,
  v: { x: 3, y: 30, scale: 1.1 },
}
export const MAX_SHOWN_COMMENTS = 4
const MAX_COMMENT_CHARS = 160

/** Shown only in the preview while not live, so the box can be placed before going live. */
export const SAMPLE_COMMENTS: ShownComment[] = [
  { id: 's1', name: 'Ali', message: 'What a shot! 🔥', from: 'facebook' },
  { id: 's2', name: 'Sara', message: 'Watching from Lahore, good luck to both teams', from: 'youtube' },
]

/** The layer that is drawn as the NEXORA name (free trial of NEXORA Scoreboard); see SceneCanvas. */
export const BRAND_ID = 'nx-brand'

/** What the phone (and the browser preview) draws. */
export interface ComposedScene {
  /** The video is upright (1080×1920). */
  portrait?: boolean
  scoreboard: { url: string; visible: boolean } & ScoreboardBox
  items: OverlayItem[]
  /** Missing before app 0.4.0 web builds. list is newest first. */
  comments?: CommentsBox & { list: ShownComment[] }
}

export function sanitizeCommentsBox(raw: unknown): CommentsBox {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  // before 0.7.0 the box had only a side and a size
  const old = typeof o.side === 'string' || typeof o.size === 'string'
  const scale = o.size === 's' ? 0.8 : o.size === 'l' ? 1.25 : 1
  const start = old ? { x: o.side === 'right' ? 97.5 - ((CHAT_W * scale) / LANDSCAPE.w) * 100 : 2.5, y: 14, scale } : DEFAULT_COMMENTS
  return { visible: o.visible === true, ...fitChat(o, start, LANDSCAPE), v: fitChat(o.v, DEFAULT_COMMENTS.v, PORTRAIT) }
}

/** Width and height of the chat box in percent of the canvas. */
export const chatSize = (scale: number, c: Canvas): { w: number; h: number } => ({
  w: ((CHAT_W * scale) / c.w) * 100,
  h: ((CHAT_H * scale) / c.h) * 100,
})

/** Cleans the chat's place and keeps it on the picture. */
export function fitChat(raw: unknown, fallback: ChatPlace, c: Canvas): ChatPlace {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const scale = clamp(num(o.scale, fallback.scale), CHAT_SCALE_MIN, Math.min(CHAT_SCALE_MAX, c.w / CHAT_W, c.h / CHAT_H))
  const s = chatSize(scale, c)
  return { x: clamp(num(o.x, fallback.x), 0, 100 - s.w), y: clamp(num(o.y, fallback.y), 0, 100 - s.h), scale }
}

export function sanitizeComments(raw: unknown): ShownComment[] {
  if (!Array.isArray(raw)) return []
  const out: ShownComment[] = []
  for (const c of raw) {
    if (out.length >= MAX_SHOWN_COMMENTS) break
    if (!c || typeof c !== 'object') continue
    const o = c as Record<string, unknown>
    const message = str(o.message, '').replace(/\s+/g, ' ').trim().slice(0, MAX_COMMENT_CHARS)
    if (!message) continue
    out.push({ id: str(o.id, '').slice(0, 80) || String(out.length), name: str(o.name, '').trim().slice(0, 60), message, ...(o.from === 'facebook' || o.from === 'youtube' ? { from: o.from } : {}) })
  }
  return out
}

const COMMENTS_KEY = 'nxl-comments-box'

export function loadCommentsBox(): CommentsBox {
  try {
    return sanitizeCommentsBox(JSON.parse(localStorage.getItem(COMMENTS_KEY) ?? '{}'))
  } catch {
    return DEFAULT_COMMENTS
  }
}

export function saveCommentsBox(b: CommentsBox): void {
  localStorage.setItem(COMMENTS_KEY, JSON.stringify(b))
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
/** At least this much of the scoreboard page (percent of its own size) stays on the canvas. */
const SB_KEEP = 0.12

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback)

/** Height of an image item in percent of the canvas height. */
export function imageHeightPct(item: Pick<ImageItem, 'w' | 'aspect'>, c: Canvas = LANDSCAPE): number {
  return (item.w * item.aspect * c.w) / c.h
}

/** A logo keeps a readable size on the narrower upright picture. */
const V_IMAGE = 1.5

/** The layer as it is placed in this video shape. */
export function forShape<T extends OverlayItem>(item: T, portrait: boolean): T {
  if (!portrait) return item
  if (item.v) return item.kind === 'image' ? { ...item, x: item.v.x, y: item.v.y, w: item.v.size } : { ...item, x: item.v.x, y: item.v.y, size: item.v.size }
  return item.kind === 'image' ? fitInside({ ...item, w: item.w * V_IMAGE }, PORTRAIT) : item
}

/** Puts an edited layer back: its place in upright video is kept apart from its place in landscape video. */
export function keepShape(old: OverlayItem | undefined, edited: OverlayItem, portrait: boolean): OverlayItem {
  if (!portrait) return edited
  const size = edited.kind === 'image' ? edited.w : edited.size
  const base = old ?? (edited.kind === 'image' ? fitInside({ ...edited, w: edited.w / V_IMAGE }) : edited)
  const was = old && forShape(old, true)
  const moved = !was || was.x !== edited.x || was.y !== edited.y || (was.kind === 'image' ? was.w : was.size) !== size
  const place = { x: base.x, y: base.y, ...(moved ? { v: { x: edited.x, y: edited.y, size } } : {}) }
  return edited.kind === 'image'
    ? { ...edited, ...place, w: (base as ImageItem).w }
    : { ...edited, ...place, size: (base as TextItem).size }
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

export function newImageItem(imageId: string, aspect: number, name: string, c: Canvas = LANDSCAPE): ImageItem {
  const a = clamp(aspect, 0.05, 20)
  // Logos start small in the top-right corner; tall images get a smaller width so they fit.
  const w = clamp(Math.min(c.h > c.w ? 21 : 14, (80 * c.h) / c.w / a), IMAGE_W_MIN, IMAGE_W_MAX)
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
  }, c)
}

/** Keeps an image fully on the canvas (text can't be measured here, so only its corner is kept inside). */
export function fitInside<T extends OverlayItem>(item: T, c: Canvas = LANDSCAPE): T {
  if (item.kind === 'image') {
    const w = clamp(item.w, IMAGE_W_MIN, IMAGE_W_MAX)
    const h = imageHeightPct({ w, aspect: item.aspect }, c)
    return { ...item, w, x: clamp(item.x, 0, Math.max(0, 100 - w)), y: clamp(item.y, 0, Math.max(0, 100 - h)) }
  }
  return { ...item, x: clamp(item.x, 0, 96), y: clamp(item.y, 0, 96) }
}

/** Cleans a scoreboard position and keeps enough of it on the canvas to grab it again. */
export function fitScoreboard(raw: unknown, c: Canvas = LANDSCAPE): ScoreboardBox {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const scale = clamp(num(o.scale, 1), SB_SCALE_MIN, SB_SCALE_MAX)
  const home = defaultBox(c)
  const keep = (v: number, size: number) => clamp(v, -size * scale * (1 - SB_KEEP), 100 - size * scale * SB_KEEP)
  return { x: keep(num(o.x, home.x), 100), y: keep(num(o.y, home.y), pageHeightPct(c)), scale }
}

/**
 * Resizes the scoreboard around a point of its page (fractions 0-1; default its centre, or the
 * middle of the strip when known), so the strip doesn't jump away while it is made smaller.
 */
export function scaleScoreboard(
  box: ScoreboardBox,
  scale: number,
  anchor: { x: number; y: number } = { x: 0.5, y: 0.5 },
  c: Canvas = LANDSCAPE,
): ScoreboardBox {
  const s = clamp(scale, SB_SCALE_MIN, SB_SCALE_MAX)
  const ax = box.x + 100 * box.scale * anchor.x
  const ph = pageHeightPct(c)
  const ay = box.y + ph * box.scale * anchor.y
  return fitScoreboard({ scale: s, x: ax - 100 * s * anchor.x, y: ay - ph * s * anchor.y }, c)
}

/**
 * The first place for a new scoreboard: as its designer made it (its own size and place), only
 * made smaller if its strip would not fit on the picture. strip is where the strip is (0-1).
 */
export function autoFitScoreboard(strip: { x: number; y: number; w: number; h: number }, c: Canvas = LANDSCAPE): ScoreboardBox {
  const home = defaultBox(c)
  if (!(strip.w > 0 && strip.h > 0)) return home
  const scale = Math.min(1, 0.98 / strip.w, 0.98 / strip.h)
  if (scale >= 1) return home
  return scaleScoreboard(home, scale, { x: strip.x + strip.w / 2, y: strip.y + strip.h / 2 }, c)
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
  const pv = o.v && typeof o.v === 'object' ? (o.v as Record<string, unknown>) : null
  const place = (size: number, lo: number, hi: number) =>
    pv ? { v: { x: clamp(num(pv.x, base.x), 0, 100), y: clamp(num(pv.y, base.y), 0, 100), size: clamp(num(pv.size, size), lo, hi) } } : {}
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
      ...place(num(o.w, 14), IMAGE_W_MIN, IMAGE_W_MAX),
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
      ...place(num(o.size, 56), TEXT_SIZE_MIN, TEXT_SIZE_MAX),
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
  const portrait = o.portrait === true
  return {
    ...(portrait ? { portrait } : {}),
    scoreboard: { url: okUrl, visible: !!okUrl && sb.visible === true, ...fitScoreboard(sb, canvasOf(portrait)) },
    items: sanitizeItems(o.items),
    ...(o.comments && typeof o.comments === 'object'
      ? {
          comments: {
            ...sanitizeCommentsBox(o.comments),
            list: sanitizeComments((o.comments as Record<string, unknown>).list),
          },
        }
      : {}),
  }
}

export function composeScene(
  overlayUrl: string,
  scoreboardVisible: boolean,
  items: OverlayItem[],
  box: ScoreboardBox = DEFAULT_SB_BOX,
  comments?: CommentsBox & { list: ShownComment[] },
  portrait = false,
): ComposedScene {
  const url = overlayUrl.trim()
  return {
    ...(portrait ? { portrait } : {}),
    scoreboard: { url, visible: !!url && scoreboardVisible, ...fitScoreboard(box, canvasOf(portrait)) },
    items,
    ...(comments ? { comments: { ...sanitizeCommentsBox(comments), list: sanitizeComments(comments.list) } } : {}),
  }
}

const sameBox = (a: ScoreboardBox, b: ScoreboardBox) => a.x === b.x && a.y === b.y && a.scale === b.scale

export function sceneMatches(
  s: SavedScene,
  scoreboardVisible: boolean,
  items: OverlayItem[],
  box: ScoreboardBox = DEFAULT_SB_BOX,
  boxV: ScoreboardBox = DEFAULT_SB_BOX_V,
): boolean {
  return (
    s.scoreboardVisible === scoreboardVisible &&
    (!s.scoreboardBox || sameBox(s.scoreboardBox, box)) &&
    (!s.scoreboardBoxV || sameBox(s.scoreboardBoxV, boxV)) &&
    JSON.stringify(s.items) === JSON.stringify(items)
  )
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

const SB_FIT_KEY = 'nxl-scoreboard-fitted'

/** The scoreboard link the first-time fit was done for ('' when none yet). */
export function loadFittedUrl(): string {
  try {
    return localStorage.getItem(SB_FIT_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveFittedUrl(url: string) {
  try {
    localStorage.setItem(SB_FIT_KEY, url)
  } catch {
    // storage full or blocked: the fit just runs again next time
  }
}

const ITEMS_KEY = 'nxl-items'
const SCENES_KEY = 'nxl-scenes'
const SB_BOX_KEY = 'nxl-scoreboard-box'
const boxKey = (portrait: boolean) => (portrait ? `${SB_BOX_KEY}-v` : SB_BOX_KEY)

export function loadScoreboardBox(portrait = false): ScoreboardBox {
  try {
    return fitScoreboard(JSON.parse(localStorage.getItem(boxKey(portrait)) ?? 'null'), canvasOf(portrait))
  } catch {
    return defaultBox(canvasOf(portrait))
  }
}

export function saveScoreboardBox(box: ScoreboardBox, portrait = false): void {
  localStorage.setItem(boxKey(portrait), JSON.stringify(box))
}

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
        ...(s.scoreboardBox ? { scoreboardBox: fitScoreboard(s.scoreboardBox) } : {}),
        ...(s.scoreboardBoxV ? { scoreboardBoxV: fitScoreboard(s.scoreboardBoxV, PORTRAIT) } : {}),
        items: sanitizeItems(s.items),
      }))
  } catch {
    return []
  }
}

export function saveScenes(scenes: SavedScene[]): void {
  localStorage.setItem(SCENES_KEY, JSON.stringify(scenes))
}
