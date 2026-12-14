import { useCallback, useEffect, useState } from 'react'
import {
  Download,
  Layers,
  LoaderCircle,
  Mic,
  MicOff,
  Settings as SettingsIcon,
  Smartphone,
  Square,
  SwitchCamera,
  X,
} from 'lucide-react'
import { APP_RELEASES_URL, isActive, supportsVideoConfig, type NativeState } from './lib/bridge'
import { formatBitrate, formatDuration } from './lib/format'
import {
  effectiveQuality,
  loadSettings,
  qualityLabel,
  saveSettings,
  validateServerUrl,
  type Settings,
  type VideoQuality,
} from './lib/settings'
import { fetchLatestRelease, isNewer, type LatestRelease } from './lib/update'
import { useNative, useNow } from './lib/useNative'
import { BrowserStage } from './components/BrowserStage'
import { SettingsSheet } from './components/SettingsSheet'
import { Dialog, RailButton, ToastView, Wordmark } from './components/ui'

export default function App() {
  const { native, state, toast, setToast } = useNative()
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)
  const [needApp, setNeedApp] = useState(false)

  const active = isActive(state.status)
  const live = state.status === 'live'
  const now = useNow(live)

  // Tell the shell which overlay to draw, at start and whenever it changes.
  useEffect(() => {
    native?.setOverlay(settings.overlayUrl, settings.overlayVisible)
  }, [native, settings.overlayUrl, settings.overlayVisible])

  // Tell the shell which video quality to use (only between streams; the shell ignores repeats).
  const eff = effectiveQuality(settings.quality)
  useEffect(() => {
    if (!active && supportsVideoConfig(native)) native!.setVideoConfig!(eff.mode, eff.height, eff.fps)
  }, [native, active, eff.mode, eff.height, eff.fps])

  // Look for a newer phone app once per start.
  const [update, setUpdate] = useState<LatestRelease | null>(null)
  const [updateHidden, setUpdateHidden] = useState(false)
  useEffect(() => {
    if (!native || !state.appVersion) return
    let cancelled = false
    fetchLatestRelease().then((r) => {
      if (!cancelled && r && isNewer(r.version, state.appVersion)) setUpdate(r)
    })
    return () => {
      cancelled = true
    }
  }, [native, state.appVersion])

  const startUpdate = () => {
    if (!update) return
    if (native?.installUpdate) {
      native.installUpdate(update.apkUrl)
      setUpdateHidden(true)
    } else {
      // App 0.1.0 has no in-app updater: this link opens in the phone's browser and downloads the APK.
      window.location.href = update.apkUrl
    }
  }

  const updateSettings = (s: Settings) => {
    setSettings(s)
    saveSettings(s)
  }

  const say = useCallback(
    (text: string, level: 'info' | 'error' = 'info') => setToast({ id: Date.now(), text, level }),
    [setToast],
  )

  const onGoLive = () => {
    if (!native) return setNeedApp(true)
    if (active) return setConfirmStop(true)
    const err = validateServerUrl(settings.serverUrl)
    if (err) {
      say(err, 'error')
      return setSheetOpen(true)
    }
    if (!state.hasSavedKey) {
      say('Add your Facebook stream key first.', 'error')
      return setSheetOpen(true)
    }
    native.startStream(settings.serverUrl)
  }

  const toggleOverlay = () => {
    if (!settings.overlayUrl) {
      say('Add the scoreboard overlay URL in settings.')
      return setSheetOpen(true)
    }
    updateSettings({ ...settings, overlayVisible: !settings.overlayVisible })
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      {!native && <BrowserStage overlayUrl={settings.overlayUrl} overlayVisible={settings.overlayVisible} />}

      <div className="safe-pad pointer-events-none absolute inset-0 flex">
        {/* left: brand + status */}
        <div className="flex flex-1 flex-col items-start gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <div className="glass rounded-xl px-2.5 py-2">
              <Wordmark />
            </div>
            <StatusPill state={state} now={now} />
            {live && (
              <span className="glass tabular rounded-lg px-2.5 py-1.5 text-xs text-fg-2">
                {formatBitrate(state.bitrateKbps)}
              </span>
            )}
            {(!native || state.video) && (
              <span className="glass rounded-lg px-2.5 py-1.5 text-xs text-fg-2">
                {qualityLabel(state.video ? { ...settings.quality, ...state.video } as VideoQuality : eff)}
              </span>
            )}
            {state.muted && (
              <span className="flex items-center gap-1 rounded-lg bg-danger-soft px-2.5 py-1.5 text-xs font-medium text-danger">
                <MicOff size={13} /> Muted
              </span>
            )}
          </div>

          {update && !updateHidden && !active && (
            <div className="pointer-events-auto glass flex max-w-sm items-center gap-2.5 rounded-xl py-2 pr-2 pl-3 text-xs text-fg">
              <Download size={16} className="shrink-0 text-accent-text" />
              <span className="flex-1">
                New app version <b>{update.version}</b> is ready.
              </span>
              <button type="button" className="btn btn-primary h-8 px-3 text-xs" onClick={startUpdate}>
                Update
              </button>
              <button type="button" aria-label="Later" className="px-1 text-muted" onClick={() => setUpdateHidden(true)}>
                <X size={16} />
              </button>
            </div>
          )}

          {!native && (
            <div className="pointer-events-auto glass flex max-w-xs items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] text-fg-2">
              <Smartphone size={15} className="shrink-0 text-accent-text" />
              Browser preview. Go Live works in the NEXORA Live phone app.
            </div>
          )}
        </div>

        {/* right: control rail */}
        <div className="pointer-events-auto flex flex-col items-center justify-center gap-3">
          <RailButton label="Settings" onClick={() => setSheetOpen(true)}>
            <SettingsIcon size={20} />
          </RailButton>
          <RailButton
            label={!settings.overlayUrl ? 'Overlay' : settings.overlayVisible ? 'Hide overlay' : 'Show overlay'}
            active={!!settings.overlayUrl && settings.overlayVisible}
            onClick={toggleOverlay}
          >
            <Layers size={20} />
          </RailButton>

          <GoLiveButton state={state} onClick={onGoLive} disabledLook={!native} />

          <RailButton label="Switch camera" onClick={() => native?.switchCamera()} disabled={!native}>
            <SwitchCamera size={20} />
          </RailButton>
          <RailButton
            label={state.muted ? 'Unmute mic' : 'Mute mic'}
            danger={state.muted}
            onClick={() => native?.setMuted(!state.muted)}
            disabled={!native}
          >
            {state.muted ? <MicOff size={20} /> : <Mic size={20} />}
          </RailButton>
        </div>
      </div>

      <SettingsSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        settings={settings}
        onSave={updateSettings}
        native={native}
        state={state}
      />

      <Dialog
        open={confirmStop}
        title="Stop the live stream?"
        onClose={() => setConfirmStop(false)}
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmStop(false)}>
              Keep live
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setConfirmStop(false)
                native?.stopStream()
              }}
            >
              Stop
            </button>
          </>
        }
      >
        Viewers on Facebook will see the stream end.
      </Dialog>

      <Dialog
        open={needApp}
        title="Open the NEXORA Live app"
        onClose={() => setNeedApp(false)}
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setNeedApp(false)}>
              Close
            </button>
            <a className="btn btn-primary" href={APP_RELEASES_URL} target="_blank" rel="noreferrer">
              Get the app
            </a>
          </>
        }
      >
        A browser cannot send video to Facebook. Install the NEXORA Live app on your Android phone and go live from
        there. You can still set up the overlay here.
      </Dialog>

      <ToastView toast={toast} onDone={() => setToast(null)} />
    </div>
  )
}

function StatusPill({ state, now }: { state: NativeState; now: number }) {
  switch (state.status) {
    case 'live':
      return (
        <span className="flex items-center gap-2 rounded-lg bg-live px-2.5 py-1.5 text-xs font-bold tracking-wider text-white">
          <span className="animate-live size-2 rounded-full bg-white" />
          LIVE
          <span className="tabular font-semibold">{formatDuration(now - state.liveSince)}</span>
        </span>
      )
    case 'connecting':
      return <Pill tone="text-fg-2">Connecting…</Pill>
    case 'reconnecting':
      return <Pill tone="text-warning">Reconnecting…</Pill>
    case 'error':
      return <Pill tone="text-danger">{state.message || 'Stream error'}</Pill>
    default:
      return <Pill tone="text-muted">OFFLINE</Pill>
  }
}

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={`glass max-w-[50vw] truncate rounded-lg px-2.5 py-1.5 text-xs font-semibold ${tone}`}>{children}</span>
}

function GoLiveButton({ state, onClick, disabledLook }: { state: NativeState; onClick: () => void; disabledLook: boolean }) {
  const active = isActive(state.status)
  const busy = state.status === 'connecting' || state.status === 'reconnecting'
  const label = active ? 'Stop live' : 'Go live'
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`my-1 grid size-[72px] place-items-center rounded-full border-4 transition active:scale-95 ${
        disabledLook ? 'border-white/25 bg-live/45' : 'border-white/85 bg-live shadow-[0_0_24px_rgb(255_59_81_/_0.45)]'
      }`}
    >
      {busy ? (
        <LoaderCircle size={28} className="animate-spin text-white" />
      ) : active ? (
        <Square size={22} fill="white" className="text-white" />
      ) : (
        <span className="text-[11px] font-extrabold tracking-wider text-white">LIVE</span>
      )}
    </button>
  )
}
