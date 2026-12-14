import { useState } from 'react'
import { Eye, EyeOff, KeyRound, Lock, Trash2, X } from 'lucide-react'
import type { NativeState, NexoraNative } from '../lib/bridge'
import { APP_RELEASES_URL, isActive, supportsVideoConfig } from '../lib/bridge'
import {
  FACEBOOK_SERVER_URL,
  FPS_OPTIONS,
  HEIGHTS,
  gbPerHour,
  videoKbps,
  type VideoQuality,
  splitCombinedUrl,
  validateOverlayUrl,
  validateServerUrl,
  validateStreamKey,
  type Settings,
} from '../lib/settings'
import { Switch } from './ui'

export function SettingsSheet({
  open,
  onClose,
  settings,
  onSave,
  native,
  state,
}: {
  open: boolean
  onClose: () => void
  settings: Settings
  onSave: (s: Settings) => void
  native: NexoraNative | null
  state: NativeState
}) {
  // Mounting the form only while open resets the draft each time the sheet opens.
  return (
    <div
      className={`fixed inset-0 z-40 transition ${open ? 'pointer-events-auto' : 'pointer-events-none'}`}
      aria-hidden={!open}
    >
      <div
        className={`absolute inset-0 bg-black/50 transition-opacity ${open ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
      />
      <aside
        className={`absolute inset-y-0 left-0 flex w-full max-w-[400px] flex-col border-r border-line bg-surface shadow-2xl transition-transform duration-200 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {open && (
          <SettingsForm settings={settings} onSave={onSave} onClose={onClose} native={native} state={state} />
        )}
      </aside>
    </div>
  )
}

function SettingsForm({
  settings,
  onSave,
  onClose,
  native,
  state,
}: {
  settings: Settings
  onSave: (s: Settings) => void
  onClose: () => void
  native: NexoraNative | null
  state: NativeState
}) {
  const [serverUrl, setServerUrl] = useState(settings.serverUrl)
  const [overlayUrl, setOverlayUrl] = useState(settings.overlayUrl)
  const [overlayVisible, setOverlayVisible] = useState(settings.overlayVisible)
  const [quality, setQuality] = useState<VideoQuality>(settings.quality)
  const [key, setKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [tried, setTried] = useState(false)

  const streaming = isActive(state.status)
  const serverErr = validateServerUrl(serverUrl)
  const overlayErr = validateOverlayUrl(overlayUrl)
  const keyErr = key ? validateStreamKey(key) : null

  // Split "server + key" only on paste or when leaving the field, never while typing letter by letter.
  const trySplit = (v: string) => {
    const split = splitCombinedUrl(v)
    if (!split) return false
    setServerUrl(split.serverUrl)
    if (native) setKey(split.key)
    return true
  }

  const save = () => {
    setTried(true)
    if (serverErr || overlayErr || keyErr) return
    if (key && native) {
      native.saveStreamKey(key.trim())
      setKey('')
    }
    onSave({ serverUrl: serverUrl.trim(), overlayUrl: overlayUrl.trim(), overlayVisible, quality })
    onClose()
  }

  return (
    <>
      <header className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 className="text-base font-semibold">Stream settings</h2>
        <button type="button" aria-label="Close settings" onClick={onClose} className="text-muted">
          <X size={20} />
        </button>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
        <section className="space-y-2">
          <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">Facebook</h3>
          <label className="block text-sm font-medium" htmlFor="server">
            Server URL
          </label>
          <input
            id="server"
            className="input font-mono text-[13px]"
            value={serverUrl}
            disabled={streaming}
            onChange={(e) => setServerUrl(e.target.value)}
            onPaste={(e) => {
              if (trySplit(e.clipboardData.getData('text'))) e.preventDefault()
            }}
            onBlur={(e) => trySplit(e.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-invalid={tried && !!serverErr}
          />
          {tried && serverErr && <p className="text-xs text-danger">{serverErr}</p>}
          {serverUrl.trim() !== FACEBOOK_SERVER_URL && !streaming && (
            <button type="button" className="text-xs text-accent-text" onClick={() => setServerUrl(FACEBOOK_SERVER_URL)}>
              Use Facebook default
            </button>
          )}

          <label className="block pt-2 text-sm font-medium" htmlFor="key">
            Stream key
          </label>
          {!native ? (
            <p className="flex items-start gap-2 rounded-lg bg-surface-2 p-3 text-xs text-muted">
              <Lock size={14} className="mt-0.5 shrink-0" />
              The stream key is saved only inside the NEXORA Live app on your phone, encrypted. Open the app to add it.
            </p>
          ) : (
            <>
              {state.hasSavedKey && (
                <div className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2.5 text-sm">
                  <span className="flex items-center gap-2 text-success">
                    <KeyRound size={15} /> Saved on this phone
                  </span>
                  <button
                    type="button"
                    disabled={streaming}
                    onClick={() => native.clearStreamKey()}
                    className="flex items-center gap-1 text-xs text-danger disabled:opacity-40"
                  >
                    <Trash2 size={14} /> Remove
                  </button>
                </div>
              )}
              <div className="relative">
                <input
                  id="key"
                  className="input pr-11 font-mono text-[13px]"
                  type={showKey ? 'text' : 'password'}
                  placeholder={state.hasSavedKey ? 'Paste a new key to replace' : 'Paste the key from Facebook Live Producer'}
                  value={key}
                  disabled={streaming}
                  onChange={(e) => setKey(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  aria-invalid={tried && !!keyErr}
                />
                <button
                  type="button"
                  aria-label={showKey ? 'Hide key' : 'Show key'}
                  onClick={() => setShowKey(!showKey)}
                  className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted"
                >
                  {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {tried && keyErr && <p className="text-xs text-danger">{keyErr}</p>}
            </>
          )}
          {streaming && <p className="text-xs text-warning">Stop the stream to change the server or key.</p>}
          <p className="text-xs text-muted">
            Facebook: Live Producer → Streaming software → copy the stream key. For a test, set privacy to “Only me”.
          </p>
        </section>

        <QualitySection
          value={quality}
          onChange={setQuality}
          locked={streaming}
          needsUpdate={!!native && !supportsVideoConfig(native)}
        />

        <section className="space-y-2">
          <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">Scoreboard overlay</h3>
          <label className="block text-sm font-medium" htmlFor="overlay">
            Overlay URL
          </label>
          <input
            id="overlay"
            className="input font-mono text-[13px]"
            placeholder="https://… (NEXORA Scoreboard overlay link)"
            value={overlayUrl}
            onChange={(e) => setOverlayUrl(e.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            inputMode="url"
            aria-invalid={tried && !!overlayErr}
          />
          {tried && overlayErr && <p className="text-xs text-danger">{overlayErr}</p>}
          <div className="flex items-center justify-between pt-1">
            <span className="text-sm">Show overlay</span>
            <Switch checked={overlayVisible} onChange={setOverlayVisible} label="Show overlay" />
          </div>
          <p className="text-xs text-muted">The overlay is mixed into the video, so viewers on Facebook see it too.</p>
        </section>
      </div>

      <footer className="flex gap-2 border-t border-line px-5 py-4">
        <button type="button" className="btn btn-ghost flex-1" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary flex-1" onClick={save}>
          Save
        </button>
      </footer>
    </>
  )
}

function QualitySection({
  value,
  onChange,
  locked,
  needsUpdate,
}: {
  value: VideoQuality
  onChange: (q: VideoQuality) => void
  locked: boolean
  needsUpdate: boolean
}) {
  const manual = value.mode === 'manual'
  const disabled = locked || needsUpdate
  const mbps = (videoKbps(value) / 1000).toFixed(1)
  return (
    <section className="space-y-3">
      <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">Video quality</h3>

      {needsUpdate && (
        <p className="rounded-lg bg-warning-soft p-3 text-xs text-warning">
          This needs the new NEXORA Live app.{' '}
          <a href={APP_RELEASES_URL} className="font-semibold underline">
            Download the update
          </a>
        </p>
      )}

      <Segmented
        label="Quality mode"
        disabled={disabled}
        value={value.mode}
        options={[
          { value: 'auto', label: 'Auto' },
          { value: 'manual', label: 'Manual' },
        ]}
        onChange={(mode) => onChange({ ...value, mode: mode as VideoQuality['mode'] })}
      />

      {manual ? (
        <>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">Resolution</span>
            <Segmented
              label="Resolution"
              disabled={disabled}
              value={String(value.height)}
              options={HEIGHTS.map((h) => ({ value: String(h), label: `${h}p` }))}
              onChange={(h) => onChange({ ...value, height: Number(h) as VideoQuality['height'] })}
            />
          </div>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">Frame rate</span>
            <Segmented
              label="Frame rate"
              disabled={disabled}
              value={String(value.fps)}
              options={FPS_OPTIONS.map((f) => ({ value: String(f), label: `${f} FPS` }))}
              onChange={(f) => onChange({ ...value, fps: Number(f) as VideoQuality['fps'] })}
            />
          </div>
          <p className="text-xs text-muted">
            Fixed {mbps} Mbps · about {gbPerHour(value).toFixed(1)} GB of data per hour.
            {value.fps === 60 && ' 60 FPS works only if the phone camera supports it.'}
            {value.height === 1080 && ' 1080p needs fast, steady internet.'}
          </p>
        </>
      ) : (
        <p className="text-xs text-muted">
          720p, 30 FPS. Quality goes down by itself when the internet is weak and back up when it improves, so the
          stream keeps running. At most about {gbPerHour(value).toFixed(1)} GB of data per hour.
        </p>
      )}
      {locked && <p className="text-xs text-warning">Stop the stream to change video quality.</p>}
    </section>
  )
}

function Segmented({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (v: string) => void
  disabled?: boolean
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-xl bg-surface-2 p-1">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`h-9 flex-1 rounded-lg text-[13px] font-semibold transition disabled:opacity-45 ${
              on ? 'bg-accent text-on-accent' : 'text-fg-2'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
