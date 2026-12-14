import { DEFAULT_STATE, type NativeState, type NexoraNative } from './bridge'

/**
 * Fake Android shell for testing the UI on a computer.
 * Only in `npm run dev`, and only with ?mock=1 in the address. Never in the published build.
 */
export function installMockIfRequested(): void {
  if (!import.meta.env.DEV) return
  if (!new URLSearchParams(location.search).has('mock')) return
  if (window.NexoraNative) return

  // An old version number, so the "new app version" banner can be tested against the real GitHub release.
  let state: NativeState = {
    ...DEFAULT_STATE,
    appVersion: '0.0.1',
    video: { mode: 'auto', height: 720, fps: 30, targetKbps: 3000 },
  }
  let timer = 0

  const emit = () => window.nexoraEvent?.(JSON.stringify({ type: 'state', state }))
  const set = (patch: Partial<NativeState>) => {
    state = { ...state, ...patch }
    emit()
  }

  const mock: NexoraNative = {
    getState: () => JSON.stringify(state),
    startStream(serverUrl) {
      console.info('[mock] startStream', serverUrl)
      set({ status: 'connecting', message: '' })
      window.setTimeout(() => {
        set({ status: 'live', liveSince: Date.now(), bitrateKbps: 2500 })
        timer = window.setInterval(() => set({ bitrateKbps: 2200 + Math.round(Math.random() * 600) }), 2000)
      }, 1500)
    },
    stopStream() {
      window.clearInterval(timer)
      set({ status: 'idle', liveSince: 0, bitrateKbps: 0 })
    },
    switchCamera: () => set({ camera: state.camera === 'back' ? 'front' : 'back' }),
    setMuted: (muted) => set({ muted }),
    setOverlay(url, visible) {
      console.info('[mock] setOverlay', url, visible)
      set({ overlayStatus: url && visible ? 'ok' : 'none' })
    },
    saveStreamKey(key) {
      console.info('[mock] saveStreamKey (length only)', key.length)
      set({ hasSavedKey: true })
      window.nexoraEvent?.(JSON.stringify({ type: 'toast', text: 'Stream key saved on this phone.' }))
    },
    clearStreamKey: () => set({ hasSavedKey: false }),
    setVideoConfig(mode, height, fps) {
      const same = state.video && state.video.mode === mode && state.video.height === height && state.video.fps === fps
      if (same) return
      console.info('[mock] setVideoConfig', mode, height, fps)
      set({ video: { mode: mode as 'auto' | 'manual', height, fps, targetKbps: mode === 'auto' ? 3000 : 0 } })
    },
    installUpdate(url) {
      console.info('[mock] installUpdate', url)
      window.nexoraEvent?.(JSON.stringify({ type: 'toast', text: 'Downloading update…' }))
    },
  }

  window.NexoraNative = mock
  document.documentElement.classList.add('native', 'mock')
}
