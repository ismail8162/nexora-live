import type { CSSProperties } from 'react'
import { imageHeightPct, LANDSCAPE, TEXT_BGS, type Canvas, type OverlayItem, type TextItem } from './scene'

/** Text look on the 1920×1080 canvas (all values are strings so the DOM measurer can use them too). */
function textLook(item: TextItem) {
  const bg = TEXT_BGS.find((b) => b.value === item.bg)?.css ?? 'transparent'
  const boxed = item.bg !== 'none'
  return {
    fontFamily: '"Inter Variable", system-ui, sans-serif',
    fontSize: `${item.size}px`,
    fontWeight: item.bold ? '800' : '500',
    lineHeight: '1.15',
    letterSpacing: '-0.01em',
    color: item.color,
    background: bg,
    padding: boxed ? '0.22em 0.55em' : '0',
    borderRadius: boxed ? '0.28em' : '0',
    whiteSpace: 'pre',
    textShadow: boxed ? 'none' : '0 2px 10px rgb(0 0 0 / 0.65)',
  } satisfies CSSProperties
}

export function textStyle(item: TextItem): CSSProperties {
  return { ...textLook(item), left: `${item.x}%`, top: `${item.y}%` }
}

/** Size of a text item in percent of the canvas, measured with the real font. */
export function measureText(item: TextItem, c: Canvas = LANDSCAPE): { w: number; h: number } {
  const el = document.createElement('div')
  Object.assign(el.style, textLook(item), { position: 'absolute', left: '-20000px', top: '0', visibility: 'hidden' })
  el.textContent = item.text || ' '
  document.body.appendChild(el)
  const size = { w: (el.offsetWidth / c.w) * 100, h: (el.offsetHeight / c.h) * 100 }
  el.remove()
  return size
}

/** Width and height of any layer in percent of the canvas. */
export function itemSize(item: OverlayItem, c: Canvas = LANDSCAPE): { w: number; h: number } {
  return item.kind === 'image' ? { w: item.w, h: imageHeightPct(item, c) } : measureText(item, c)
}
