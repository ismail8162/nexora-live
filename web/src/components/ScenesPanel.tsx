import { useState } from 'react'
import { Check, Clapperboard, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { MAX_SCENES, newId, sceneMatches, type OverlayItem, type SavedScene, type ScoreboardBox } from '../lib/scene'
import { Panel, Section } from './Panel'

function summary(s: SavedScene): string {
  const shown = s.items.filter((i) => i.visible).length
  const parts = [s.scoreboardVisible ? 'Scoreboard' : 'No scoreboard']
  parts.push(shown === 1 ? '1 layer' : `${shown} layers`)
  return parts.join(' · ')
}

/**
 * Saved overlay setups (scoreboard on/off + logos, images, text). Switch between them in one tap,
 * also while live: for example "Match", "Break" and "Full screen logo".
 */
export function ScenesPanel({
  open,
  onClose,
  scenes,
  scoreboardVisible,
  scoreboardBox,
  scoreboardBoxV,
  onBack,
  items,
  onApply,
  onScenes,
}: {
  open: boolean
  onClose: () => void
  scenes: SavedScene[]
  scoreboardVisible: boolean
  scoreboardBox: ScoreboardBox
  /** the same for upright video */
  scoreboardBoxV: ScoreboardBox
  onBack: () => void
  items: OverlayItem[]
  onApply: (s: SavedScene) => void
  onScenes: (s: SavedScene[]) => void
}) {
  const [name, setName] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const full = scenes.length >= MAX_SCENES

  const saveNew = () => {
    const n = name.trim() || `Scene ${scenes.length + 1}`
    onScenes([...scenes, { id: newId(), name: n.slice(0, 30), scoreboardVisible, scoreboardBox, scoreboardBoxV, items }])
    setName('')
  }

  return (
    <Panel open={open} title="Scenes" onClose={onClose} onBack={onBack}>
      <Section title="Save what is on screen now">
        <div className="flex gap-2">
          <input
            className="input h-10 flex-1"
            placeholder={`Scene ${scenes.length + 1}`}
            value={name}
            maxLength={30}
            aria-label="Scene name"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !full && saveNew()}
          />
          <button type="button" className="btn btn-primary h-10 px-3" disabled={full} onClick={saveNew}>
            <Plus size={16} /> Save
          </button>
        </div>
        {full && <p className="text-xs text-warning">Up to {MAX_SCENES} scenes. Delete one to save another.</p>}
      </Section>

      <Section title="Your scenes">
        {scenes.length === 0 ? (
          <p className="flex items-start gap-2 text-xs text-muted">
            <Clapperboard size={15} className="mt-px shrink-0" />
            Set up the overlays, then save them as a scene, for example “Match” with the scoreboard and “Break” with a
            big logo. Switch with one tap, even while live.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {scenes.map((s) => {
              const on = sceneMatches(s, scoreboardVisible, items, scoreboardBox, scoreboardBoxV)
              return (
                <li
                  key={s.id}
                  className={`flex items-center gap-1 rounded-xl border pl-3 ${on ? 'border-accent/60 bg-accent/10' : 'border-line bg-surface-2'}`}
                >
                  <button type="button" className="min-w-0 flex-1 py-2.5 text-left" onClick={() => onApply(s)}>
                    <span className={`flex items-center gap-1.5 truncate text-sm font-semibold ${on ? 'text-accent-text' : ''}`}>
                      {on && <Check size={14} />} {s.name}
                    </span>
                    <span className="block text-xs text-muted">{summary(s)}</span>
                  </button>
                  {!on && (
                    <button
                      type="button"
                      title="Replace with what is on screen now"
                      aria-label={`Update ${s.name} with what is on screen now`}
                      className="grid size-10 place-items-center text-muted"
                      onClick={() =>
                        onScenes(scenes.map((x) => (x.id === s.id ? { ...x, scoreboardVisible, scoreboardBox, scoreboardBoxV, items } : x)))
                      }
                    >
                      <RefreshCw size={16} />
                    </button>
                  )}
                  {confirmDelete === s.id ? (
                    <button
                      type="button"
                      className="btn btn-danger mr-1 h-8 px-2.5 text-xs"
                      onClick={() => {
                        onScenes(scenes.filter((x) => x.id !== s.id))
                        setConfirmDelete(null)
                      }}
                    >
                      Delete?
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Delete ${s.name}`}
                      className="grid size-10 place-items-center text-muted"
                      onClick={() => setConfirmDelete(s.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Section>
    </Panel>
  )
}
