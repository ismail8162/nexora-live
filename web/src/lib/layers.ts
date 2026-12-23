import type { StripBounds } from './bridge'
import { itemSize } from './layout'
import {
  CHAT_SCALE_MAX, CHAT_SCALE_MIN, chatSize, fitChat, fitInside, fitScoreboard, IMAGE_W_MAX, IMAGE_W_MIN, pageHeightPct,
  SB_SCALE_MAX, SB_SCALE_MIN, TEXT_SIZE_MAX, TEXT_SIZE_MIN,
  type Canvas, type ChatPlace, type OverlayItem, type ScoreboardBox,
} from './scene'

/** Ids of the two layers that are not items (item ids are random letters and digits, never these). */
export const SCOREBOARD_ID = 'scoreboard'
export const CHAT_ID = 'live-chat'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * One thing on the picture that a finger can move and resize. The functions work from the place the layer
 * had when this object was made, so a drag keeps using the object it started with.
 */
export interface Layer {
  id: string
  name: string
  /** percent of the picture */
  rect: Rect
  /** the scoreboard's strip has not been measured yet: the box is its whole page */
  loose?: boolean
  /** a place it likes to snap to */
  home?: { x: number; y: number }
  place(x: number, y: number): void
  /** factor 1 = as it was. center: grow around the middle, otherwise from the top-left corner */
  resize(factor: number, center: boolean): void
  hide(): void
  reset?(): void
  remove?(): void
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** Top-left corner after a resize from w×h to w2×h2. */
const corner = (r: Rect, w2: number, h2: number, center: boolean) =>
  center ? { x: r.x + (r.w - w2) / 2, y: r.y + (r.h - h2) / 2 } : { x: r.x, y: r.y }

export function scoreboardLayer(
  box: ScoreboardBox, strip: StripBounds | null, home: ScoreboardBox, c: Canvas, set: (b: ScoreboardBox) => void, hide: () => void,
): Layer {
  const loose = !(strip && strip.w > 0 && strip.h > 0)
  const s = loose ? { x: 0, y: 0, w: 1, h: 1 } : strip!
  const ph = pageHeightPct(c)
  const rectOf = (b: ScoreboardBox): Rect => ({ x: b.x + s.x * 100 * b.scale, y: b.y + s.y * ph * b.scale, w: s.w * 100 * b.scale, h: s.h * ph * b.scale })
  const put = (x: number, y: number, scale: number) => set(fitScoreboard({ scale, x: x - s.x * 100 * scale, y: y - s.y * ph * scale }, c))
  const rect = rectOf(box)
  const at = rectOf(home)
  return {
    id: SCOREBOARD_ID, name: 'Scoreboard', rect, loose, hide,
    home: home.scale === box.scale ? { x: at.x, y: at.y } : undefined,
    place: (x, y) => put(x, y, box.scale),
    resize: (f, center) => {
      const scale = clamp(box.scale * f, SB_SCALE_MIN, SB_SCALE_MAX)
      const k = scale / box.scale
      const p = corner(rect, rect.w * k, rect.h * k, center)
      put(p.x, p.y, scale)
    },
    reset: () => set(home),
  }
}

export function chatLayer(place: ChatPlace, home: ChatPlace, c: Canvas, set: (p: ChatPlace) => void, hide: () => void): Layer {
  const rect: Rect = { x: place.x, y: place.y, ...chatSize(place.scale, c) }
  return {
    id: CHAT_ID, name: 'Live chat', rect, hide,
    place: (x, y) => set(fitChat({ x, y, scale: place.scale }, home, c)),
    resize: (f, center) => {
      const scale = clamp(place.scale * f, CHAT_SCALE_MIN, CHAT_SCALE_MAX)
      const n = chatSize(scale, c)
      set(fitChat({ ...corner(rect, n.w, n.h, center), scale }, home, c))
    },
    reset: () => set(home),
  }
}

export const itemName = (i: OverlayItem): string => (i.kind === 'text' ? i.text || 'Text' : i.name)

export function itemLayer(item: OverlayItem, c: Canvas, set: (i: OverlayItem) => void, remove: () => void): Layer {
  const size = itemSize(item, c)
  const rect: Rect = { x: item.x, y: item.y, ...size }
  return {
    id: item.id, name: itemName(item), rect, remove,
    hide: () => set({ ...item, visible: false }),
    place: (x, y) => set(fitInside({ ...item, x, y }, c)),
    resize: (f, center) => {
      if (item.kind === 'image') {
        const w = clamp(item.w * f, IMAGE_W_MIN, IMAGE_W_MAX)
        const k = w / item.w
        set(fitInside({ ...item, w, ...corner(rect, size.w * k, size.h * k, center) }, c))
      } else {
        const px = Math.round(clamp(item.size * f, TEXT_SIZE_MIN, TEXT_SIZE_MAX))
        const k = px / item.size
        set(fitInside({ ...item, size: px, ...corner(rect, size.w * k, size.h * k, center) }, c))
      }
    },
  }
}

/** The topmost layer under a finger at x, y (percent). pad: how far outside a small layer still counts. */
export function layerAt(layers: Layer[], x: number, y: number, pad: { x: number; y: number }): Layer | undefined {
  return [...layers].reverse().find(({ rect: r }) => x >= r.x - pad.x && x <= r.x + r.w + pad.x && y >= r.y - pad.y && y <= r.y + r.h + pad.y)
}
