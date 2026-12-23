import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Check, EyeOff, Minus, Plus, RotateCcw, Trash2 } from 'lucide-react'
import type { FrameRect } from '../lib/useFrame'
import type { Layer } from '../lib/layers'

const SNAP = 1.2 // percent
const EDGE = 2.5

/** Pulls a position onto the edge margins or the centre line (or an extra spot) when it is close. */
function snap(pos: number, size: number, extra?: number): number {
  const targets = [...(extra == null ? [] : [extra]), 0, 100 - size, EDGE, 100 - size - EDGE, (100 - size) / 2]
  for (const t of targets) if (Math.abs(pos - t) < SNAP) return t
  return pos
}

type Gesture =
  | { mode: 'move' | 'corner'; layer: Layer; x: number; y: number }
  | { mode: 'pinch'; layer: Layer; span: number }

/**
 * Move and resize what is on the picture with fingers: drag to move, two fingers (or the round corner, or − and +)
 * to resize. Opens when a layer is tapped on the picture. A tap on an empty place closes it.
 */
export function LayoutEditor({ frame, layers, selectedId, onSelect, onDone }: {
  frame: FrameRect
  layers: Layer[]
  selectedId: string
  onSelect: (id: string) => void
  onDone: () => void
}) {
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<Gesture | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const sel = layers.find((l) => l.id === selectedId)

  const pick = (id: string) => {
    if (id !== selectedId) setConfirmDelete(false)
    onSelect(id)
  }
  const span = () => {
    const [a, b] = [...fingers.current.values()]
    return Math.max(20, Math.hypot(a.x - b.x, a.y - b.y))
  }

  const down = (e: ReactPointerEvent, layer: Layer | undefined, corner = false) => {
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (fingers.current.size === 2) {
      const l = sel ?? layer
      gesture.current = l ? { mode: 'pinch', layer: l, span: span() } : null
      return
    }
    if (!layer) return
    pick(layer.id)
    gesture.current = { mode: corner ? 'corner' : 'move', layer, x: e.clientX, y: e.clientY }
  }

  const move = (e: ReactPointerEvent) => {
    const f = fingers.current.get(e.pointerId)
    if (!f) return
    f.x = e.clientX
    f.y = e.clientY
    const g = gesture.current
    if (!g) return
    if (g.mode === 'pinch') {
      if (fingers.current.size >= 2) g.layer.resize(span() / g.span, true)
      return
    }
    const r = g.layer.rect
    const dx = ((e.clientX - g.x) / frame.width) * 100
    const dy = ((e.clientY - g.y) / frame.height) * 100
    if (g.mode === 'corner') g.layer.resize(Math.max(0.1, (r.w + dx) / r.w), false)
    else g.layer.place(snap(r.x + dx, r.w, g.layer.home?.x), snap(r.y + dy, r.h, g.layer.home?.y))
  }

  const up = (e: ReactPointerEvent) => {
    fingers.current.delete(e.pointerId)
    gesture.current = null // after a pinch the finger still down does not start dragging
  }
  const track = { onPointerMove: move, onPointerUp: up, onPointerCancel: up }

  /** A tap on an empty place closes; two fingers there resize the picked layer. */
  const emptyTap = useRef(false)
  const empty = {
    onPointerDown: (e: ReactPointerEvent) => {
      emptyTap.current = fingers.current.size === 0
      down(e, undefined)
    },
    onPointerMove: move,
    onPointerUp: (e: ReactPointerEvent) => {
      up(e)
      if (emptyTap.current && fingers.current.size === 0) onDone()
      emptyTap.current = false
    },
    onPointerCancel: up,
  }

  return (
    <div className="fixed inset-0 z-30 touch-none select-none">
      <div className="absolute inset-0 bg-black/30" {...empty} />
      <div
        className="pointer-events-none absolute border border-dashed border-white/40"
        style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}
      >
        <div className="absolute inset-y-0 left-1/2 border-l border-white/10" />
        <div className="absolute inset-x-0 top-1/2 border-t border-white/10" />
        {layers.map((l) => (
          <Box key={l.id} layer={l} selected={l.id === selectedId} track={track} onMove={(e) => down(e, l)} onResize={(e) => down(e, l, true)} />
        ))}
      </div>

      <div className="safe-pad pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center gap-1.5">
        <div className="pointer-events-auto glass flex max-w-full items-center gap-1 rounded-2xl p-1.5 text-fg">
          {sel ? (
            <>
              <span className="max-w-24 truncate px-2 text-[13px] font-semibold">{sel.name}</span>
              <Tool label="Smaller" onClick={() => sel.resize(1 / 1.1, true)}><Minus size={18} /></Tool>
              <Tool label="Bigger" onClick={() => sel.resize(1.1, true)}><Plus size={18} /></Tool>
              {sel.reset && <Tool label="Put back" onClick={sel.reset}><RotateCcw size={17} /></Tool>}
              <Tool label="Hide" onClick={() => { sel.hide(); onDone() }}><EyeOff size={17} /></Tool>
              {sel.remove && (confirmDelete
                ? <button type="button" className="btn btn-danger h-10 px-3 text-xs" onClick={() => { sel.remove!(); onDone() }}>Delete?</button>
                : <Tool label="Delete" onClick={() => setConfirmDelete(true)}><Trash2 size={17} className="text-danger" /></Tool>)}
            </>
          ) : (
            <span className="px-2 text-xs">{layers.length ? 'Tap something on the picture to move it' : 'Nothing on the picture to move'}</span>
          )}
          <button type="button" className="btn btn-primary h-10 px-3.5 text-[13px]" onClick={onDone}><Check size={16} /> Done</button>
        </div>
        {sel && <p className="text-xs font-medium text-white/85 [text-shadow:0_1px_3px_#000]">Drag to move · two fingers to resize</p>}
      </div>
    </div>
  )
}

function Tool({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-10 shrink-0 place-items-center rounded-xl active:bg-white/15">
      {children}
    </button>
  )
}

type Track = Record<'onPointerMove' | 'onPointerUp' | 'onPointerCancel', (e: ReactPointerEvent) => void>

function Box({ layer: l, selected, track, onMove, onResize }: {
  layer: Layer
  selected: boolean
  track: Track
  onMove: (e: ReactPointerEvent) => void
  onResize: (e: ReactPointerEvent) => void
}) {
  return (
    <div
      role="button"
      aria-label={`Move ${l.name}`}
      onPointerDown={onMove}
      {...track}
      className={`pointer-events-auto absolute cursor-move rounded-md ${selected ? 'border-2 border-accent bg-accent/10' : 'border border-white/60'}`}
      style={{ left: `${l.rect.x}%`, top: `${l.rect.y}%`, width: `${l.rect.w}%`, height: `${l.rect.h}%` }}
    >
      {selected && (
        <span
          role="button"
          aria-label={`Resize ${l.name}`}
          onPointerDown={onResize}
          {...track}
          // a box as big as the picture keeps its handle inside, where a finger can reach it
          className={`absolute ${l.loose ? 'right-1.5 bottom-1.5' : '-right-4 -bottom-4'} grid size-8 cursor-nwse-resize place-items-center rounded-full border-2 border-white bg-accent shadow`}
        >
          <span className="size-2 rounded-full bg-white" />
        </span>
      )}
    </div>
  )
}
