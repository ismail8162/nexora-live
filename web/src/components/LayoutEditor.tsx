import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { Check, EyeOff, RotateCcw, Trash2 } from 'lucide-react'
import {
  fitInside,
  SB_SCALE_MAX,
  SB_SCALE_MIN,
  fitScoreboard,
  IMAGE_W_MAX,
  IMAGE_W_MIN,
  TEXT_SIZE_MAX,
  TEXT_SIZE_MIN,
  type OverlayItem,
  type ScoreboardBox,
} from '../lib/scene'
import { useFrame } from '../lib/useFrame'
import type { StripBounds } from '../lib/bridge'
import { itemSize } from '../lib/layout'

/** selectedId for the scoreboard (item ids are random letters and digits, never this). */
export const SCOREBOARD_ID = 'scoreboard'

const SNAP = 1.2 // percent
const EDGE = 2.5

/** Pulls a position onto the edge margins or the centre line (or an extra spot) when it is close. */
function snap(pos: number, size: number, extra: number[] = []): number {
  const targets = [...extra, 0, 100 - size, EDGE, 100 - size - EDGE, (100 - size) / 2]
  for (const t of targets) if (Math.abs(pos - t) < SNAP) return t
  return pos
}

type DragStart = {
  mode: 'move' | 'resize'
  size: { w: number; h: number }
} & ({ kind: 'item'; item: OverlayItem } | { kind: 'scoreboard'; box: ScoreboardBox; strip: StripBounds })
type Drag = DragStart & { startX: number; startY: number }

const WHOLE_PAGE: StripBounds = { x: 0, y: 0, w: 1, h: 1 }

/** The strip's place on the picture, in percent, for a scoreboard box. */
function stripRect(box: ScoreboardBox, strip: StripBounds) {
  return {
    x: box.x + strip.x * 100 * box.scale,
    y: box.y + strip.y * 100 * box.scale,
    w: strip.w * 100 * box.scale,
    h: strip.h * 100 * box.scale,
  }
}

/**
 * Move and resize the scoreboard and the overlays with a finger, over the video picture.
 * Boxes show where each visible layer is; drag a box to move it, drag its round corner to resize.
 * The bar at the top has the actions for the picked layer (hide, delete, reset).
 */
export function LayoutEditor({
  items,
  scoreboard,
  stripBounds,
  scoreboardHome,
  onScoreboard,
  selectedId,
  onSelect,
  onChange,
  onDelete,
  onDone,
}: {
  items: OverlayItem[]
  /** null when the scoreboard is hidden or has no link. */
  scoreboard: ScoreboardBox | null
  /** Where the strip is inside the scoreboard page (from the phone); null: use the whole page. */
  stripBounds: StripBounds | null
  /** Where Reset puts the scoreboard. */
  scoreboardHome: ScoreboardBox
  onScoreboard: (box: ScoreboardBox) => void
  selectedId: string
  onSelect: (id: string) => void
  onChange: (item: OverlayItem) => void
  onDelete: (id: string) => void
  onDone: () => void
}) {
  const frame = useFrame()
  const drag = useRef<Drag | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const pick = (id: string) => {
    if (id !== selectedId) setConfirmDelete(false)
    onSelect(id)
  }

  const grab = (e: ReactPointerEvent, d: DragStart, id: string) => {
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pick(id)
    drag.current = { ...d, startX: e.clientX, startY: e.clientY }
  }

  const moveTo = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = ((e.clientX - d.startX) / frame.width) * 100
    const dy = ((e.clientY - d.startY) / frame.height) * 100
    // Resizing keeps the top-left corner and the shape.
    const factor = Math.max(0.1, (d.size.w + dx) / d.size.w)

    if (d.kind === 'scoreboard') {
      // Work on the strip (what the user sees and holds), then turn it back into the page's box.
      const b = d.box
      const st = d.strip
      const r = stripRect(b, st)
      if (d.mode === 'move') {
        // the strip's own place (where its design puts it) pulls hardest, so it is easy to put back
        const home = d.box.scale === scoreboardHome.scale ? stripRect(scoreboardHome, st) : null
        const x = snap(r.x + dx, r.w, home ? [home.x] : [])
        const y = snap(r.y + dy, r.h, home ? [home.y] : [])
        onScoreboard(fitScoreboard({ ...b, x: x - st.x * 100 * b.scale, y: y - st.y * 100 * b.scale }))
      } else {
        // the strip's top-left corner stays put
        const scale = Math.min(SB_SCALE_MAX, Math.max(SB_SCALE_MIN, b.scale * factor))
        onScoreboard(fitScoreboard({ scale, x: r.x - st.x * 100 * scale, y: r.y - st.y * 100 * scale }))
      }
      return
    }

    const it = d.item
    if (d.mode === 'move') {
      onChange(fitInside({ ...it, x: snap(it.x + dx, d.size.w), y: snap(it.y + dy, d.size.h) }))
    } else if (it.kind === 'image') {
      onChange(fitInside({ ...it, w: Math.min(IMAGE_W_MAX, Math.max(IMAGE_W_MIN, it.w * factor)) }))
    } else {
      onChange({ ...it, size: Math.round(Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, it.size * factor))) })
    }
  }

  const end = () => {
    drag.current = null
  }

  const handlers = { onPointerMove: moveTo, onPointerUp: end, onPointerCancel: end }
  const strip = stripBounds && stripBounds.w > 0 && stripBounds.h > 0 ? stripBounds : WHOLE_PAGE
  const sbRect = scoreboard ? stripRect(scoreboard, strip) : null
  const visible = items.filter((i) => i.visible)
  const selItem = items.find((i) => i.id === selectedId)
  const sbSelected = selectedId === SCOREBOARD_ID && !!scoreboard
  const label = (i: OverlayItem) => (i.kind === 'text' ? i.text || 'Text' : i.name)

  return (
    <div className="fixed inset-0 z-30 touch-none select-none">
      {/* darken the side bars so the video area is clear; tapping outside the boxes picks nothing */}
      <div className="absolute inset-0 bg-black/35" onPointerDown={() => pick('')} />
      <div
        className="absolute border border-dashed border-white/50"
        style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height, boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.35)' }}
        onPointerDown={(e) => e.target === e.currentTarget && pick('')}
      >
        {/* centre guides */}
        <div className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-white/10" />
        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-white/10" />

        {scoreboard && sbRect && (
          <Box
            name="Scoreboard"
            selected={sbSelected}
            scoreboard
            wholePage={strip === WHOLE_PAGE}
            style={{ left: `${sbRect.x}%`, top: `${sbRect.y}%`, width: `${sbRect.w}%`, height: `${sbRect.h}%` }}
            onMove={(e) =>
              grab(e, { kind: 'scoreboard', mode: 'move', box: scoreboard, strip, size: { w: sbRect.w, h: sbRect.h } }, SCOREBOARD_ID)
            }
            onResize={(e) =>
              grab(e, { kind: 'scoreboard', mode: 'resize', box: scoreboard, strip, size: { w: sbRect.w, h: sbRect.h } }, SCOREBOARD_ID)
            }
            handlers={handlers}
          />
        )}

        {visible.map((item) => {
          const size = itemSize(item)
          return (
            <Box
              key={item.id}
              name={label(item)}
              selected={item.id === selectedId}
              style={{ left: `${item.x}%`, top: `${item.y}%`, width: `${size.w}%`, height: `${size.h}%` }}
              onMove={(e) => grab(e, { kind: 'item', mode: 'move', item, size }, item.id)}
              onResize={(e) => grab(e, { kind: 'item', mode: 'resize', item, size }, item.id)}
              handlers={handlers}
            />
          )
        })}
      </div>

      <div className="safe-pad pointer-events-none absolute inset-x-0 top-0 flex justify-center">
        <div className="pointer-events-auto glass flex max-w-full items-center gap-1.5 rounded-xl py-1.5 pr-1.5 pl-3 text-xs text-fg">
          {selItem ? (
            <>
              <span className="max-w-[150px] truncate font-semibold">{label(selItem)}</span>
              <button
                type="button"
                className="btn btn-ghost h-8 px-2.5 text-xs"
                onClick={() => {
                  onChange({ ...selItem, visible: false })
                  pick('')
                }}
              >
                <EyeOff size={14} /> Hide
              </button>
              {confirmDelete ? (
                <button type="button" className="btn btn-danger h-8 px-2.5 text-xs" onClick={() => onDelete(selItem.id)}>
                  <Trash2 size={14} /> Delete it?
                </button>
              ) : (
                <button type="button" className="btn btn-ghost h-8 px-2.5 text-xs text-danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 size={14} /> Delete
                </button>
              )}
            </>
          ) : sbSelected ? (
            <>
              <span className="font-semibold">Scoreboard</span>
              <span className="text-muted">{Math.round(scoreboard.scale * 100)}%</span>
              <button type="button" className="btn btn-ghost h-8 px-2.5 text-xs" onClick={() => onScoreboard(scoreboardHome)}>
                <RotateCcw size={14} /> Reset
              </button>
            </>
          ) : (
            <span className="pr-1.5">
              {visible.length || scoreboard ? 'Tap a box to pick it · drag to move · drag the round corner to resize' : 'Nothing visible to move'}
            </span>
          )}
          <button type="button" className="btn btn-primary h-8 px-3 text-xs" onClick={onDone}>
            <Check size={15} /> Done
          </button>
        </div>
      </div>
    </div>
  )
}

function Box({
  name,
  selected,
  scoreboard = false,
  wholePage = false,
  style,
  onMove,
  onResize,
  handlers,
}: {
  name: string
  selected: boolean
  scoreboard?: boolean
  /** The box is the whole scoreboard page (strip not measured): keep labels and handle inside. */
  wholePage?: boolean
  style: CSSProperties
  onMove: (e: ReactPointerEvent) => void
  onResize: (e: ReactPointerEvent) => void
  handlers: {
    onPointerMove: (e: ReactPointerEvent) => void
    onPointerUp: () => void
    onPointerCancel: () => void
  }
}) {
  const look = selected
    ? 'border-2 border-accent bg-accent/10'
    : scoreboard
      ? 'border border-dashed border-warning/80'
      : 'border border-white/70 bg-white/5'
  return (
    <div
      role="button"
      aria-label={`Drag ${name}`}
      onPointerDown={onMove}
      {...handlers}
      className={`absolute cursor-move rounded-[3px] ${look}`}
      style={style}
    >
      <span
        className={`absolute left-0 max-w-[160px] truncate rounded px-1 text-[10px] leading-4 font-semibold ${
          wholePage ? 'top-1 left-1' : '-top-5'
        } ${selected ? 'bg-accent text-on-accent' : scoreboard ? 'bg-warning text-black' : 'bg-black/70 text-white'}`}
      >
        {name}
      </span>
      {selected && (
        <span
          role="button"
          aria-label={`Resize ${name}`}
          onPointerDown={onResize}
          {...handlers}
          // a box as big as the picture keeps its handle inside, where a finger can reach it
          className={`absolute ${wholePage ? 'right-1.5 bottom-1.5' : '-right-3.5 -bottom-3.5'} grid size-7 cursor-nwse-resize place-items-center rounded-full border-2 border-white bg-accent shadow`}
        >
          <span className="size-1.5 rounded-full bg-white" />
        </span>
      )}
    </div>
  )
}
