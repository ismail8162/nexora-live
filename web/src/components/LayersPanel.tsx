import { useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Eye,
  EyeOff,
  ImagePlus,
  Move,
  PanelBottom,
  RotateCcw,
  Trash2,
  Type,
  Image as ImageIcon,
} from 'lucide-react'
import { supportsStudio, type NexoraNative, type StripBounds } from '../lib/bridge'
import { prepareImage, putImage } from '../lib/imageStore'
import { itemSize } from '../lib/layout'
import {
  fitInside,
  IMAGE_W_MAX,
  IMAGE_W_MIN,
  MAX_ITEMS,
  MAX_TEXT,
  newImageItem,
  newTextItem,
  placeAt,
  scaleScoreboard,
  SB_SCALE_MAX,
  SB_SCALE_MIN,
  SPOTS,
  TEXT_BGS,
  TEXT_COLORS,
  TEXT_SIZE_MAX,
  TEXT_SIZE_MIN,
  type OverlayItem,
  type ScoreboardBox,
  type Spot,
} from '../lib/scene'
import { SCOREBOARD_ID } from './LayoutEditor'
import { Chip, NeedsUpdate, Panel, Section, Slider } from './Panel'
import { Switch } from './ui'

export function LayersPanel({
  open,
  onClose,
  native,
  overlayUrl,
  scoreboardVisible,
  onScoreboardVisible,
  scoreboardBox,
  stripBounds,
  scoreboardHome,
  onScoreboardBox,
  items,
  onItems,
  onMove,
  onOpenSettings,
  say,
}: {
  open: boolean
  onClose: () => void
  native: NexoraNative | null
  overlayUrl: string
  scoreboardVisible: boolean
  onScoreboardVisible: (v: boolean) => void
  scoreboardBox: ScoreboardBox
  stripBounds: StripBounds | null
  /** Where Reset puts the scoreboard. */
  scoreboardHome: ScoreboardBox
  onScoreboardBox: (b: ScoreboardBox) => void
  items: OverlayItem[]
  onItems: (items: OverlayItem[]) => void
  onMove: (id: string) => void
  onOpenSettings: () => void
  say: (text: string, level?: 'info' | 'error') => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const sbMoved =
    Math.abs(scoreboardBox.x - scoreboardHome.x) > 0.05 ||
    Math.abs(scoreboardBox.y - scoreboardHome.y) > 0.05 ||
    Math.abs(scoreboardBox.scale - scoreboardHome.scale) > 0.002
  const remove = (id: string) => {
    onItems(items.filter((i) => i.id !== id))
    setConfirmDelete(null)
    if (selected === id) setSelected(null)
  }
  const fileRef = useRef<HTMLInputElement>(null)
  const full = items.length >= MAX_ITEMS
  const oldApp = !!native && !supportsStudio(native)

  const update = (item: OverlayItem) => onItems(items.map((i) => (i.id === item.id ? item : i)))

  const addText = () => {
    const item = newTextItem(items.filter((i) => i.kind === 'text').length)
    onItems([...items, item])
    setSelected(item.id)
  }

  const addImage = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const { blob, aspect, name } = await prepareImage(file)
      const id = await putImage(blob)
      const item = newImageItem(id, aspect, name)
      onItems([...items, item])
      setSelected(item.id)
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not add this picture.', 'error')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const shift = (id: string, dir: 1 | -1) => {
    const i = items.findIndex((x) => x.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= items.length) return
    const next = [...items]
    ;[next[i], next[j]] = [next[j], next[i]]
    onItems(next)
  }

  // Shown top layer first, like the picture: the last item is drawn on top.
  const listed = [...items].reverse()

  return (
    <Panel open={open} title="Overlays" onClose={onClose}>
      {oldApp && <NeedsUpdate what="Logos, images and text" />}

      <Section title="Scoreboard">
        <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5">
          <PanelBottom size={17} className="text-fg-2" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm">Scoreboard strip</span>
            <span className="block truncate text-xs text-muted">{overlayUrl || 'No link yet'}</span>
          </span>
          {overlayUrl ? (
            <Switch checked={scoreboardVisible} onChange={onScoreboardVisible} label="Show scoreboard" />
          ) : (
            <button type="button" className="text-xs font-semibold text-accent-text" onClick={onOpenSettings}>
              Add link
            </button>
          )}
        </div>
        {overlayUrl && scoreboardVisible && (
          <div className="space-y-3 rounded-xl bg-surface-2 px-3 py-3">
            <Slider
              label="Size"
              value={Math.round(scoreboardBox.scale * 100)}
              min={Math.round(SB_SCALE_MIN * 100)}
              max={Math.round(SB_SCALE_MAX * 100)}
              onChange={(v) =>
                onScoreboardBox(
                  scaleScoreboard(
                    scoreboardBox,
                    v / 100,
                    // grow and shrink around the middle of the strip when the app knows where it is
                    stripBounds ? { x: stripBounds.x + stripBounds.w / 2, y: stripBounds.y + stripBounds.h / 2 } : undefined,
                  ),
                )
              }
              format={(v) => `${v}%`}
            />
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-ghost h-9 flex-1 text-xs"
                disabled={oldApp}
                onClick={() => onMove(SCOREBOARD_ID)}
              >
                <Move size={15} /> Move on the picture
              </button>
              <button
                type="button"
                className="btn btn-ghost h-9 px-3 text-xs"
                disabled={!sbMoved}
                onClick={() => onScoreboardBox(scoreboardHome)}
              >
                <RotateCcw size={14} /> Reset
              </button>
            </div>
          </div>
        )}
      </Section>

      <Section title={`Layers (${items.length}/${MAX_ITEMS})`}>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="btn btn-ghost h-10 text-[13px]"
            disabled={full || busy || oldApp}
            onClick={() => fileRef.current?.click()}
          >
            <ImagePlus size={16} /> {busy ? 'Adding…' : 'Logo / image'}
          </button>
          <button type="button" className="btn btn-ghost h-10 text-[13px]" disabled={full || oldApp} onClick={addText}>
            <Type size={16} /> Text
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(e) => addImage(e.target.files?.[0])}
        />

        {items.length === 0 && (
          <p className="text-xs text-muted">Add your logo, a sponsor picture or a line of text. Each one can be moved, resized and hidden.</p>
        )}

        <ul className="space-y-1.5">
          {listed.map((item) => {
            const open = selected === item.id
            const index = items.indexOf(item)
            return (
              <li key={item.id} className={`rounded-xl border ${open ? 'border-accent/50 bg-surface-2' : 'border-line bg-surface-2/60'}`}>
                <div className="flex items-center gap-1 pr-1">
                  <button
                    type="button"
                    aria-label={item.visible ? `Hide ${item.name}` : `Show ${item.name}`}
                    onClick={() => update({ ...item, visible: !item.visible })}
                    className={`grid size-10 place-items-center ${item.visible ? 'text-fg' : 'text-muted'}`}
                  >
                    {item.visible ? <Eye size={17} /> : <EyeOff size={17} />}
                  </button>
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left"
                    aria-expanded={open}
                    onClick={() => setSelected(open ? null : item.id)}
                  >
                    {item.kind === 'image' ? <ImageIcon size={15} className="shrink-0 text-muted" /> : <Type size={15} className="shrink-0 text-muted" />}
                    <span className={`truncate text-sm ${item.visible ? '' : 'text-muted line-through'}`}>
                      {item.kind === 'text' ? item.text || 'Empty text' : item.name}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${item.name} on the picture`}
                    title="Move and resize"
                    onClick={() => onMove(item.id)}
                    className="grid size-9 place-items-center rounded-lg text-accent-text"
                  >
                    <Move size={17} />
                  </button>
                  {confirmDelete === item.id ? (
                    <button
                      type="button"
                      className="btn btn-danger h-8 px-2.5 text-xs"
                      onClick={() => remove(item.id)}
                      onBlur={() => setConfirmDelete(null)}
                      autoFocus
                    >
                      Delete?
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Delete ${item.name}`}
                      title="Delete"
                      onClick={() => setConfirmDelete(item.id)}
                      className="grid size-9 place-items-center rounded-lg text-danger"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                  <ChevronDown size={16} className={`text-muted transition ${open ? 'rotate-180' : ''}`} />
                </div>

                {open && (
                  <ItemEditor
                    item={item}
                    onChange={update}
                    onDelete={() => remove(item.id)}
                    onUp={index < items.length - 1 ? () => shift(item.id, 1) : undefined}
                    onDown={index > 0 ? () => shift(item.id, -1) : undefined}
                  />
                )}
              </li>
            )
          })}
        </ul>
      </Section>
    </Panel>
  )
}

function ItemEditor({
  item,
  onChange,
  onDelete,
  onUp,
  onDown,
}: {
  item: OverlayItem
  onChange: (i: OverlayItem) => void
  onDelete: () => void
  onUp?: () => void
  onDown?: () => void
}) {
  const [confirm, setConfirm] = useState(false)

  return (
    <div className="space-y-3 border-t border-line px-3 pt-3 pb-3">
      {item.kind === 'text' ? (
        <>
          <input
            className="input h-10"
            value={item.text}
            maxLength={MAX_TEXT}
            aria-label="Text"
            placeholder="Type the text"
            onChange={(e) => onChange({ ...item, text: e.target.value })}
          />
          <Slider
            label="Size"
            value={item.size}
            min={TEXT_SIZE_MIN}
            max={TEXT_SIZE_MAX}
            onChange={(size) => onChange({ ...item, size })}
          />
          <div className="space-y-1.5">
            <span className="text-sm">Colour</span>
            <div className="flex flex-wrap gap-1.5">
              {TEXT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Text colour ${c}`}
                  aria-pressed={item.color === c}
                  onClick={() => onChange({ ...item, color: c })}
                  className={`size-8 rounded-full border-2 ${item.color === c ? 'border-accent' : 'border-line-strong'}`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <span className="text-sm">Background</span>
            <div className="flex flex-wrap gap-1.5">
              {TEXT_BGS.map((b) => (
                <Chip key={b.value} on={item.bg === b.value} onClick={() => onChange({ ...item, bg: b.value })}>
                  {b.label}
                </Chip>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm">Bold</span>
            <Switch checked={item.bold} onChange={(bold) => onChange({ ...item, bold })} label="Bold text" />
          </div>
        </>
      ) : (
        <>
          <Slider
            label="Size"
            value={Math.round(item.w)}
            min={IMAGE_W_MIN}
            max={IMAGE_W_MAX}
            onChange={(w) => onChange(fitInside({ ...item, w }))}
            format={(v) => `${v}%`}
          />
          <Slider
            label="See-through"
            value={Math.round((1 - item.opacity) * 100)}
            min={0}
            max={90}
            step={5}
            onChange={(v) => onChange({ ...item, opacity: 1 - v / 100 })}
            format={(v) => `${v}%`}
          />
        </>
      )}

      <div className="space-y-1.5">
        <span className="text-sm">Place</span>
        <SpotPicker onPick={(spot) => onChange(placeAt(item, spot, itemSize(item)))} />
      </div>

      <div className="flex items-center gap-1.5">
        <button type="button" className="btn btn-ghost h-9 flex-1 px-2 text-xs" disabled={!onUp} onClick={onUp}>
          <ArrowUp size={14} /> Forward
        </button>
        <button type="button" className="btn btn-ghost h-9 flex-1 px-2 text-xs" disabled={!onDown} onClick={onDown}>
          <ArrowDown size={14} /> Back
        </button>
        {confirm ? (
          <button type="button" className="btn btn-danger h-9 px-3 text-xs" onClick={onDelete}>
            Delete?
          </button>
        ) : (
          <button
            type="button"
            aria-label={`Delete ${item.name}`}
            className="btn btn-ghost h-9 px-3 text-danger"
            onClick={() => setConfirm(true)}
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
    </div>
  )
}

const SPOT_LABEL: Record<Spot, string> = {
  tl: 'Top left',
  tc: 'Top centre',
  tr: 'Top right',
  cl: 'Middle left',
  c: 'Centre',
  cr: 'Middle right',
  bl: 'Bottom left',
  bc: 'Bottom centre',
  br: 'Bottom right',
}

function SpotPicker({ onPick }: { onPick: (s: Spot) => void }) {
  return (
    <div className="grid w-[132px] grid-cols-3 gap-1 rounded-lg border border-line bg-black/40 p-1" style={{ aspectRatio: '16 / 9' }}>
      {SPOTS.map((s) => (
        <button
          key={s}
          type="button"
          aria-label={SPOT_LABEL[s]}
          title={SPOT_LABEL[s]}
          onClick={() => onPick(s)}
          className="grid place-items-center rounded bg-surface-3 hover:bg-accent/40 active:bg-accent"
        >
          <span className="size-1.5 rounded-full bg-fg-2" />
        </button>
      ))}
    </div>
  )
}
