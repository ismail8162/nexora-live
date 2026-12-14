/** Non-secret settings kept in the page's localStorage. The stream key is NEVER stored here. */

export const FACEBOOK_SERVER_URL = 'rtmps://live-api-s.facebook.com:443/rtmp/'

export interface Settings {
  serverUrl: string
  overlayUrl: string
  overlayVisible: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  serverUrl: FACEBOOK_SERVER_URL,
  overlayUrl: '',
  overlayVisible: true,
}

const KEY = 'nxl-settings'

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_SETTINGS
    const s = JSON.parse(raw) as Partial<Settings>
    return {
      serverUrl: typeof s.serverUrl === 'string' && s.serverUrl ? s.serverUrl : DEFAULT_SETTINGS.serverUrl,
      overlayUrl: typeof s.overlayUrl === 'string' ? s.overlayUrl : '',
      overlayVisible: typeof s.overlayVisible === 'boolean' ? s.overlayVisible : true,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* storage full or blocked: settings just won't persist */
  }
}

/** Returns an error message, or null when the server URL is usable. */
export function validateServerUrl(url: string): string | null {
  const u = url.trim()
  if (!u) return 'Server URL is required.'
  if (/\s/.test(u)) return 'Server URL must not contain spaces.'
  if (!/^rtmps?:\/\/[^/]+/i.test(u)) return 'Server URL must start with rtmps://'
  if (/^rtmp:\/\//i.test(u) && /facebook\.com/i.test(u)) return 'Facebook needs rtmps:// (with an s).'
  return null
}

/** Returns an error message, or null when the key looks usable. Format is not checked further. */
export function validateStreamKey(key: string): string | null {
  const k = key.trim()
  if (!k) return 'Paste the stream key first.'
  if (/\s/.test(k)) return 'Stream key must not contain spaces.'
  if (/^rtmps?:\/\//i.test(k)) return 'This looks like a server URL. Paste only the stream key here.'
  if (k.length < 8) return 'Stream key looks too short.'
  return null
}

/** Empty is allowed (no overlay). */
export function validateOverlayUrl(url: string): string | null {
  const u = url.trim()
  if (!u) return null
  if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(u)) return 'Overlay URL must be a full link starting with https://'
  return null
}

/**
 * Facebook sometimes shows one combined "Stream URL" (server + key).
 * If the user pastes that into the server field, split it.
 */
export function splitCombinedUrl(input: string): { serverUrl: string; key: string } | null {
  const m = input.trim().match(/^(rtmps?:\/\/[^/]+(?::\d+)?\/rtmp\/)(\S+)$/i)
  if (!m) return null
  return { serverUrl: m[1], key: m[2] }
}
