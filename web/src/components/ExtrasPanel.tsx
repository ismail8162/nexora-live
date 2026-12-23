import { useState } from 'react'
import { ChevronRight, Clapperboard, Flag, Settings as SettingsIcon, MonitorSmartphone, Music, Pause, Play, Plus, Trash2 } from 'lucide-react'
import { supportsHighlights, supportsMedia, type NativeState, type NexoraNative } from '../lib/bridge'
import { useThrottle } from '../lib/throttle'
import { NeedsUpdate, Panel, Section, Slider } from './Panel'
import { FEATURES } from '../lib/features'
import { Switch } from './ui'

/** "More": auto highlights, ending the live with the match, live settings (screen and music are switched off in lib/features.ts). */
export function ExtrasPanel({
  open,
  onClose,
  native,
  state,
  highlights,
  sources,
  autoEnd,
  onOpenSettings,
  onOpenScoreboard,
}: {
  /** where the live goes, for example "Facebook · City Sports Club" */
  sources: string
  onOpenScoreboard: () => void
  highlights: HighlightsSetting
  autoEnd: { on: boolean; onChange: (on: boolean) => void }
  open: boolean
  onClose: () => void
  native: NexoraNative | null
  state: NativeState
  onOpenSettings: () => void
}) {
  const media = !!native && supportsMedia(native)
  return (
    <Panel open={open} title="More" onClose={onClose}>
      <button type="button" onClick={onOpenSettings} className="flex w-full items-center gap-3 rounded-xl bg-surface-2 px-3 py-3 text-left">
        <SettingsIcon size={18} className="shrink-0 text-fg-2" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm">Live settings</span>
          <span className="block truncate text-xs text-muted">{sources}</span>
        </span>
        <ChevronRight size={17} className="text-muted" />
      </button>
      {native && !media && (FEATURES.screenCast || FEATURES.music) && <NeedsUpdate what="Screen cast and music" />}
      {FEATURES.screenCast && <ScreenCast native={media ? native : null} state={state} browser={!native} />}
      {FEATURES.music && <MusicSection native={media ? native : null} state={state} browser={!native} />}
      <HighlightsSection native={native} state={state} h={highlights} onOpenSettings={onOpenScoreboard} />
      <Section title="When the match ends">
        <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5">
          <Flag size={18} className="shrink-0 text-fg-2" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm">End the live by itself</span>
            <span className="block text-xs text-muted">
              {highlights.linked ? 'One minute after the scorer ends the match, with a button to keep going.' : 'Needs a match of NEXORA Scoreboard.'}
            </span>
          </span>
          <Switch label="End the live by itself" checked={autoEnd.on} onChange={autoEnd.onChange} />
        </div>
      </Section>
      {state.appVersion && <p className="text-center text-xs text-muted">NEXORA Live {state.appVersion}</p>}
    </Panel>
  )
}

function ScreenCast({ native, state, browser }: { native: NexoraNative | null; state: NativeState; browser: boolean }) {
  const on = state.videoSource === 'screen'
  return (
    <Section title="Phone screen">
      <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5">
        <MonitorSmartphone size={18} className="shrink-0 text-fg-2" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm">{on ? 'Showing the phone screen' : 'Show the phone screen'}</span>
          <span className="block text-xs text-muted">
            {on ? 'Viewers see your screen instead of the camera.' : 'Instead of the camera, e.g. to show a game or slides.'}
          </span>
        </span>
        <Switch
          label="Show the phone screen"
          checked={on}
          onChange={(v) => (v ? native?.startScreenCast?.() : native?.stopScreenCast?.())}
        />
      </div>
      {browser && <p className="text-xs text-muted">Works in the NEXORA Live phone app.</p>}
      {on && (
        <p className="text-xs text-muted">
          Go live, then open the app you want to show. The scoreboard and overlays stay on top. Come back here and
          turn this off for the camera again.
        </p>
      )}
    </Section>
  )
}

function MusicSection({ native, state, browser }: { native: NexoraNative | null; state: NativeState; browser: boolean }) {
  const m = state.music
  const [volume, setVolume] = useState<number | null>(null)
  const sendVolume = useThrottle((v: number) => native?.setMusicVolume?.(v), 120)
  const tracks = m?.tracks ?? []
  return (
    <Section
      title="Background music"
      right={
        native && (
          <button
            type="button"
            className="flex items-center gap-1 text-xs font-semibold text-accent-text"
            onClick={() => native.pickMusic?.()}
          >
            <Plus size={14} /> Add song
          </button>
        )
      }
    >
      {browser && <p className="text-xs text-muted">Songs are added from the phone in the NEXORA Live app.</p>}
      {native && tracks.length === 0 && (
        <button
          type="button"
          onClick={() => native.pickMusic?.()}
          className="flex w-full items-center gap-3 rounded-xl border border-dashed border-line px-3 py-3 text-left"
        >
          <Music size={18} className="text-fg-2" />
          <span className="text-sm text-fg-2">Add a song from this phone</span>
        </button>
      )}
      {tracks.length > 0 && (
        <ul className="space-y-1.5">
          {tracks.map((t) => {
            const playing = m?.playingId === t.id
            return (
              <li
                key={t.id}
                className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${playing ? 'bg-accent/20' : 'bg-surface-2'}`}
              >
                <button
                  type="button"
                  aria-label={playing ? `Stop ${t.name}` : `Play ${t.name}`}
                  onClick={() => (playing ? native?.stopMusic?.() : native?.playMusic?.(t.id))}
                  className={`grid size-9 shrink-0 place-items-center rounded-lg ${playing ? 'bg-accent text-on-accent' : 'bg-surface-3 text-fg'}`}
                >
                  {playing ? <Pause size={16} /> : <Play size={16} />}
                </button>
                <span className={`min-w-0 flex-1 truncate text-sm ${playing ? 'text-accent-text' : ''}`}>{t.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${t.name}`}
                  onClick={() => native?.removeMusic?.(t.id)}
                  className="p-1.5 text-muted"
                >
                  <Trash2 size={16} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {m && (
        <>
          <Slider
            label="Music volume"
            value={volume ?? m.volume}
            min={0}
            max={100}
            onChange={(v) => {
              setVolume(v)
              sendVolume(v)
            }}
          />
          <div className="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2.5">
            <span className="text-sm">Play again when it ends</span>
            <Switch label="Repeat the song" checked={m.loop} onChange={(v) => native?.setMusicLoop?.(v)} />
          </div>
        </>
      )}
      <p className="text-xs text-muted">
        Use only your own or royalty-free music. Facebook may mute or stop a live video with songs you don&apos;t
        have the rights to.
      </p>
    </Section>
  )
}

export interface HighlightsSetting {
  on: boolean
  /** The overlay is a NEXORA Scoreboard link (needed to know when wickets and boundaries happen). */
  linked: boolean
  /** Highlights marked in the recording running now. */
  marks: number
  onChange: (on: boolean) => void
}

/** Records while live and keeps a clip of every wicket, four, six, fifty and hundred. */
function HighlightsSection({ native, state, h, onOpenSettings }: { native: NexoraNative | null; state: NativeState; h: HighlightsSetting; onOpenSettings: () => void }) {
  const can = !native || supportsHighlights(native)
  return (
    <Section title="Auto highlights">
      {native && !can && <NeedsUpdate what="Auto highlights" />}
      <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5">
        <Clapperboard size={18} className="shrink-0 text-fg-2" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm">Make highlights</span>
          <span className="block text-xs text-muted">
            {h.on && state.recording ? `Recording · ${h.marks} ${h.marks === 1 ? 'moment' : 'moments'} so far` : 'Records while you are live and keeps a clip of every wicket, four, six and fifty.'}
          </span>
        </span>
        <Switch label="Make highlights" checked={h.on && can} onChange={(v) => can && h.onChange(v)} />
      </div>
      {h.on && !h.linked && (
        <p className="text-xs text-warning">
          Needs a match of NEXORA Scoreboard, so the app knows when a wicket or boundary happens.{' '}
          <button type="button" className="font-medium underline" onClick={onOpenSettings}>Connect it</button>
        </p>
      )}
      <p className="text-xs text-muted">
        When the live ends, one highlights video is saved to Gallery › Movies › NEXORA Live, next to the full recording.
        Recording uses about 1 GB of phone storage per hour.
      </p>
    </Section>
  )
}
