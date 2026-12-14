/**
 * Contract between this web app and the NEXORA Live Android shell.
 *
 * The shell injects `window.NexoraNative` (a @JavascriptInterface, only on our own
 * Firebase domain) and pushes updates by calling `window.nexoraEvent(json)`.
 * Arguments are plain strings/booleans because that is all the Android bridge carries.
 *
 * The stream key goes ONE way: web -> phone (saveStreamKey). The phone stores it
 * encrypted and never hands it back; JS only learns `hasSavedKey`.
 */

export type StreamStatus = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'error'
export type CameraFacing = 'back' | 'front'
export type OverlayStatus = 'none' | 'loading' | 'ok' | 'error'

export interface NativeState {
  status: StreamStatus
  muted: boolean
  camera: CameraFacing
  /** Current upload bitrate in kbps (0 when not live). */
  bitrateKbps: number
  /** Epoch ms when the stream went live, 0 when not live. */
  liveSince: number
  hasSavedKey: boolean
  overlayStatus: OverlayStatus
  /** Last error or info text from the shell, '' when none. */
  message: string
  /** Shell version, e.g. "0.1.0". */
  appVersion: string
}

export interface NexoraNative {
  getState(): string
  startStream(serverUrl: string): void
  stopStream(): void
  switchCamera(): void
  setMuted(muted: boolean): void
  setOverlay(url: string, visible: boolean): void
  saveStreamKey(key: string): void
  clearStreamKey(): void
}

export type NativeEvent =
  | { type: 'state'; state: NativeState }
  | { type: 'toast'; text: string; level?: 'info' | 'error' }

declare global {
  interface Window {
    NexoraNative?: NexoraNative
    nexoraEvent?: (json: string) => void
  }
}

export const DEFAULT_STATE: NativeState = {
  status: 'idle',
  muted: false,
  camera: 'back',
  bitrateKbps: 0,
  liveSince: 0,
  hasSavedKey: false,
  overlayStatus: 'none',
  message: '',
  appVersion: '',
}

export function parseState(json: string): NativeState {
  try {
    const raw = JSON.parse(json) as Partial<NativeState>
    return { ...DEFAULT_STATE, ...raw }
  } catch {
    return DEFAULT_STATE
  }
}

export function parseEvent(json: string): NativeEvent | null {
  try {
    const ev = JSON.parse(json) as NativeEvent
    if (ev?.type === 'state') return { type: 'state', state: { ...DEFAULT_STATE, ...ev.state } }
    if (ev?.type === 'toast' && typeof ev.text === 'string') return ev
    return null
  } catch {
    return null
  }
}

/** True while a stream is running or trying to run. */
export function isActive(status: StreamStatus): boolean {
  return status === 'connecting' || status === 'live' || status === 'reconnecting'
}
