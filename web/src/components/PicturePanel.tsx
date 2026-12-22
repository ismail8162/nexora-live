import { RotateCcw } from 'lucide-react'
import type { NexoraNative } from '../lib/bridge'
import { supportsMedia, supportsStudio } from '../lib/bridge'
import {
  matchingPreset,
  NEUTRAL,
  PICTURE_EFFECTS,
  PICTURE_PRESETS,
  PICTURE_SLIDERS,
  samePicture,
  type Picture,
} from '../lib/picture'
import { Chip, NeedsUpdate, Panel, Section, Slider } from './Panel'
import { FEATURES } from '../lib/features'

export function PicturePanel({
  open,
  onClose,
  native,
  picture,
  onChange,
}: {
  open: boolean
  onClose: () => void
  native: NexoraNative | null
  picture: Picture
  onChange: (p: Picture) => void
}) {
  const preset = matchingPreset(picture)
  return (
    <Panel open={open} title="Picture" onClose={onClose}>
      {native && !supportsStudio(native) && <NeedsUpdate what="Picture filters" />}

      <Section title="Look">
        <div className="grid grid-cols-3 gap-1.5">
          {PICTURE_PRESETS.map((p) => {
            const on = preset === p.id
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ ...p.value, effect: picture.effect })}
                className={`rounded-xl border px-2 py-2 text-left transition ${
                  on ? 'border-accent bg-accent/20' : 'border-line bg-surface-2'
                }`}
              >
                <span className={`block text-[13px] font-semibold ${on ? 'text-accent-text' : 'text-fg'}`}>{p.label}</span>
                <span className="block text-[10.5px] leading-tight text-muted">{p.hint}</span>
              </button>
            )
          })}
        </div>
      </Section>

      {FEATURES.pictureEffects && <Section title="Effect">
        {native && !supportsMedia(native) ? (
          <NeedsUpdate what="Effects" />
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {PICTURE_EFFECTS.map((e) => (
              <Chip
                key={e.value}
                on={(picture.effect ?? 'none') === e.value}
                onClick={() => onChange({ ...picture, effect: e.value })}
              >
                {e.label}
              </Chip>
            ))}
          </div>
        )}
      </Section>}

      <Section
        title="Adjust"
        right={
          !samePicture(picture, NEUTRAL) && (
            <button type="button" className="flex items-center gap-1 text-xs text-accent-text" onClick={() => onChange({ ...NEUTRAL, effect: picture.effect })}>
              <RotateCcw size={13} /> Reset
            </button>
          )
        }
      >
        {PICTURE_SLIDERS.map((s) => (
          <Slider
            key={s.key}
            label={s.label}
            value={picture[s.key]}
            min={s.min}
            max={100}
            centered={s.min < 0}
            onChange={(v) => onChange({ ...picture, [s.key]: v })}
          />
        ))}
      </Section>

      <p className="text-xs text-muted">
        Only the camera picture changes; the scoreboard and logos keep their real colours. Each extra setting uses a
        little more battery, so leave unused ones at 0.
      </p>
    </Panel>
  )
}
