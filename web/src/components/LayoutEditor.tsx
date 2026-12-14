import { useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { Check } from 'lucide-react'
import {
  fitInside,
  IMAGE_W_MAX,
  IMAGE_W_MIN,
  TEXT_SIZE_MAX,
  TEXT_SIZE_MIN,
  type OverlayItem,
} from '../lib/scene'
import { useFrame } from '../lib/useFrame'
import { itemSize } from '../lib/layout'

const SNAP = 1.2 // percent
const EDGE = 2.5

/** Pulls a position onto the edge margins or the centre line when it is close. */
function snap(pos: number, size: number): number {
  const targets = [EDGE, 100 - size - EDGE, (100 - size) / 2, 0, 100 - size]
  for (const t of targets) if (Math.abs(pos - t) < SNAP) return t
  return pos
}

/**
 * Move and resize overlays with a finger, over the video picture.
 * Boxes show where each visible layer is; drag a box to move it, drag its corner to resize.
 */
export function LayoutEditor({
  items,
  selectedId,
  onSelect,
  onChange,
  onDone,
}: {
  items: OverlayItem[]
  selectedId: string | null
  onSelect: (id: string) => void
  onChange: (item: OverlayItem) => void
  onDone: () => void
}) {
  const frame = useFrame()
  const drag = useRef<{
    mode: 'move' | 'resize'
    id: string
    startX: number
    startY: number
    item: OverlayItem
    size: { w: number; h: number }
  } | null>(null)

  const begin = (e: ReactPointerEvent, item: OverlayItem, mode: 'move' | 'resize') => {
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    onSelect(item.id)
    drag.current = { mode, id: item.id, startX: e.clientX, startY: e.clientY, item, size: itemSize(item) }
  }

  const moveTo = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = ((e.clientX - d.startX) / frame.width) * 100
    const dy = ((e.clientY - d.startY) / frame.height) * 100
    const it = d.item
    if (d.mode === 'move') {
      const x = snap(it.x + dx, d.size.w)
      const y = snap(it.y + dy, d.size.h)
      onChange(fitInside({ ...it, x, y }))
      return
    }
    // Resize from the bottom-right corner, keeping the shape.
    const factor = Math.max(0.1, (d.size.w + dx) / d.size.w)
    if (it.kind === 'image') {
      const w = Math.min(IMAGE_W_MAX, Math.max(IMAGE_W_MIN, it.w * factor))
      onChange(fitInside({ ...it, w }))
    } else {
      const size = Math.round(Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, it.size * factor)))
      onChange({ ...it, size })
    }
  }

  const end = () => {
    drag.current = null
  }

  const visible = items.filter((i) => i.visible)

  return (
    <div className="fixed inset-0 z-30 touch-none select-none">
      {/* darken the side bars so the video area is clear */}
      <div className="absolute inset-0 bg-black/35" />
      <div
        className="absolute border border-dashed border-white/50"
        style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height, boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.35)' }}
      >
        {/* centre guides */}
        <div className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-white/10" />
        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-white/10" />

        {visible.map((item) => {
          const size = itemSize(item)
          const sel = item.id === selectedId
          return (
            <div
              key={item.id}
              role="button"
              aria-label={`Drag ${item.name}`}
              onPointerDown={(e) => begin(e, item, 'move')}
              onPointerMove={moveTo}
              onPointerUp={end}
              onPointerCancel={end}
              className={`absolute cursor-move rounded-[3px] ${
                sel ? 'border-2 border-accent bg-accent/10' : 'border border-white/70 bg-white/5'
              }`}
              style={{ left: `${item.x}%`, top: `${item.y}%`, width: `${size.w}%`, height: `${size.h}%` }}
            >
              <span
                className={`absolute -top-5 left-0 max-w-[160px] truncate rounded px-1 text-[10px] leading-4 font-semibold ${
                  sel ? 'bg-accent text-on-accent' : 'bg-black/70 text-white'
                }`}
              >
                {item.kind === 'text' ? item.text || 'Text' : item.name}
              </span>
              {sel && (
                <span
                  role="button"
                  aria-label={`Resize ${item.name}`}
                  onPointerDown={(e) => begin(e, item, 'resize')}
                  onPointerMove={moveTo}
                  onPointerUp={end}
                  onPointerCancel={end}
                  className="absolute -right-3.5 -bottom-3.5 grid size-7 cursor-nwse-resize place-items-center rounded-full border-2 border-white bg-accent shadow"
                >
                  <span className="size-1.5 rounded-full bg-white" />
                </span>
              )}
            </div>
          )
        })}
      </div>

      <div className="safe-pad pointer-events-none absolute inset-x-0 top-0 flex justify-center">
        <div className="pointer-events-auto glass flex items-center gap-3 rounded-xl py-1.5 pr-1.5 pl-3 text-xs text-fg">
          <span>{visible.length ? 'Drag to move · drag the corner to resize' : 'No visible layers to move'}</span>
          <button type="button" className="btn btn-primary h-8 px-3 text-xs" onClick={onDone}>
            <Check size={15} /> Done
          </button>
        </div>
      </div>
    </div>
  )
}
