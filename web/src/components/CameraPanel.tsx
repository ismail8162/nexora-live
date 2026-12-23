import { useState } from 'react'
import { Flashlight, Focus, ScanEye, Sun } from 'lucide-react'
import { isActive, supportsShape, supportsStudio, type CameraControlsState, type NativeState, type NexoraNative } from '../lib/bridge'
import { useThrottle } from '../lib/throttle'
import { Chip, NeedsUpdate, Panel, Section, Slider } from './Panel'
import { Segmented, Switch } from './ui'
import { PictureControls } from './PicturePanel'
import type { Picture } from '../lib/picture'
import type { VideoShape } from '../lib/settings'

const FALLBACK: CameraControlsState = {
  zoom: 1,
  zoomMin: 1,
  zoomMax: 1,
  torch: false,
  torchAvailable: false,
  autoFocus: true,
  exposure: 0,
  stabilization: false,
}

export function CameraPanel({
  open,
  onClose,
  native,
  state,
  picture,
  onPicture,
  shape,
  onShape,
}: {
  picture: Picture
  onPicture: (p: Picture) => void
  shape: VideoShape
  onShape: (s: VideoShape) => void
  open: boolean
  onClose: () => void
  native: NexoraNative | null
  state: NativeState
}) {
  const [tab, setTab] = useState<'camera' | 'picture'>('camera')
  const locked = isActive(state.status) || !!state.recording
  return (
    <Panel open={open} title="Camera" onClose={onClose}>
      <Segmented label="Camera settings" value={tab} options={[{ value: 'camera', label: 'Camera' }, { value: 'picture', label: 'Colours' }]} onChange={(v) => setTab(v === 'picture' ? 'picture' : 'camera')} />
      {tab === 'camera' && (!native || supportsShape(native)) && (
        <Section title="Video shape">
          <Segmented label="Video shape" disabled={locked} value={shape}
            options={[{ value: 'auto', label: 'Turn phone' }, { value: 'landscape', label: 'Landscape' }, { value: 'portrait', label: 'Upright' }]}
            onChange={(v) => onShape(v as VideoShape)} />
          <p className="text-xs text-muted">{locked ? 'The shape stays the same while you are live or recording.' : shape === 'auto' ? 'Hold the phone upright for upright video, sideways for landscape video.' : 'The video keeps this shape however you hold the phone.'}</p>
        </Section>
      )}
      {tab === 'picture' ? <PictureControls native={native} picture={picture} onChange={onPicture} /> : !native ? (
        <p className="text-sm text-muted">Camera controls work in the NEXORA Live phone app.</p>
      ) : !supportsStudio(native) ? (
        <NeedsUpdate what="Zoom, light, focus and exposure" />
      ) : (
        // Re-mount on camera switch: each camera has its own zoom range and light.
        <CameraControls key={state.camera} native={native} cc={state.cameraControls ?? FALLBACK} />
      )}
    </Panel>
  )
}

function CameraControls({ native, cc }: { native: NexoraNative; cc: CameraControlsState }) {
  // Local copies so sliders follow the finger; the phone is told at most ~12 times a second.
  const [zoom, setZoom] = useState(cc.zoom)
  const [exposure, setExposure] = useState(cc.exposure)
  const sendZoom = useThrottle((v: number) => native.setZoom!(v), 80)
  const sendExposure = useThrottle((v: number) => native.setExposure!(v), 120)

  const changeZoom = (v: number) => {
    setZoom(v)
    sendZoom(v)
  }
  const changeExposure = (v: number) => {
    setExposure(v)
    sendExposure(v)
  }

  const canZoom = cc.zoomMax > cc.zoomMin + 0.05
  const quick = [1, 2, 4, cc.zoomMax].filter((z, i, a) => z >= cc.zoomMin && z <= cc.zoomMax && a.indexOf(z) === i)

  return (
    <>
      <Section title="Zoom">
        <Slider
          label="Zoom"
          value={zoom}
          min={cc.zoomMin}
          max={Math.max(cc.zoomMax, cc.zoomMin + 0.1)}
          step={0.1}
          disabled={!canZoom}
          onChange={changeZoom}
          format={(v) => `${v.toFixed(1)}×`}
        />
        <div className="flex flex-wrap gap-1.5">
          {quick.map((z) => (
            <Chip key={z} on={Math.abs(zoom - z) < 0.05} onClick={() => changeZoom(z)} disabled={!canZoom}>
              {Number.isInteger(z) ? z : z.toFixed(1)}×
            </Chip>
          ))}
        </div>
        {!canZoom && <p className="text-xs text-muted">This camera does not zoom.</p>}
      </Section>

      <Section title="Light">
        <Row icon={<Flashlight size={17} />} label="Torch" hint={cc.torchAvailable ? 'Phone light stays on' : 'Only on the back camera'}>
          <Switch checked={cc.torch} onChange={(v) => native.setTorch!(v)} label="Torch" />
        </Row>
      </Section>

      <Section title="Focus">
        <Segmented
          label="Focus mode"
          value={cc.autoFocus ? 'auto' : 'lock'}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'lock', label: 'Locked' },
          ]}
          onChange={(v) => native.setAutoFocus!(v === 'auto')}
        />
        <p className="flex items-start gap-2 text-xs text-muted">
          <Focus size={14} className="mt-px shrink-0" />
          Close this panel and tap the picture to focus on that spot. Lock keeps focus fixed, good for a scoreboard or
          a fixed wide view.
        </p>
      </Section>

      <Section
        title="Exposure"
        right={
          exposure !== 0 && (
            <button type="button" className="text-xs text-accent-text" onClick={() => changeExposure(0)}>
              Auto
            </button>
          )
        }
      >
        <Slider
          label="Brightness of camera"
          value={exposure}
          min={-100}
          max={100}
          step={5}
          centered
          onChange={changeExposure}
          format={(v) => (v === 0 ? 'Auto' : v > 0 ? `+${v}` : `${v}`)}
        />
        <p className="flex items-start gap-2 text-xs text-muted">
          <Sun size={14} className="mt-px shrink-0" />
          Raise it for a dark ground, lower it in strong sun.
        </p>
      </Section>

      <Section title="Steady video">
        <Row icon={<ScanEye size={17} />} label="Stabilization" hint="Less shake when holding the phone">
          <Switch checked={cc.stabilization} onChange={(v) => native.setStabilization!(v)} label="Stabilization" />
        </Row>
      </Section>
    </>
  )
}

function Row({ icon, label, hint, children }: { icon: React.ReactNode; label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5">
      <span className="text-fg-2">{icon}</span>
      <span className="flex-1">
        <span className="block text-sm">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
      {children}
    </div>
  )
}
