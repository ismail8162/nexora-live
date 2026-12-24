import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  effectiveQuality,
  FACEBOOK_SERVER_URL,
  gbPerHour,
  loadSettings,
  serverFor,
  YOUTUBE_SERVER_URL,
  splitCombinedUrl,
  validateOverlayUrl,
  validateServerUrl,
  validateStreamKey,
} from './settings'
import { isNewer, parseRelease } from './update'
import { isActive, parseEvent, parseState, supportsFacebook, type NexoraNative } from './bridge'
import { formatDuration } from './format'

describe('validateServerUrl', () => {
  it('accepts the Facebook default', () => expect(validateServerUrl(FACEBOOK_SERVER_URL)).toBeNull())
  it('rejects empty', () => expect(validateServerUrl('  ')).not.toBeNull())
  it('rejects http', () => expect(validateServerUrl('https://facebook.com')).not.toBeNull())
  it('rejects plain rtmp to facebook', () =>
    expect(validateServerUrl('rtmp://live-api-s.facebook.com:80/rtmp/')).toMatch(/rtmps/))
})

describe('validateStreamKey', () => {
  it('accepts a normal key', () => expect(validateStreamKey('FB-123456789-0-AbCdEfGh')).toBeNull())
  it('rejects a URL', () => expect(validateStreamKey('rtmps://x/rtmp/abc')).not.toBeNull())
  it('rejects spaces', () => expect(validateStreamKey('abc def ghi')).not.toBeNull())
})

describe('validateOverlayUrl', () => {
  it('allows empty', () => expect(validateOverlayUrl('')).toBeNull())
  it('accepts https link', () => expect(validateOverlayUrl('https://nexora-scoreboard.web.app/overlay/abc')).toBeNull())
  it('rejects junk', () => expect(validateOverlayUrl('scoreboard')).not.toBeNull())
})

describe('splitCombinedUrl', () => {
  it('splits server + key', () =>
    expect(splitCombinedUrl('rtmps://live-api-s.facebook.com:443/rtmp/FB-1-0-Abc')).toEqual({
      serverUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/',
      key: 'FB-1-0-Abc',
    }))
  it('leaves a bare server alone', () => expect(splitCombinedUrl(FACEBOOK_SERVER_URL)).toBeNull())
})

describe('bridge parsing', () => {
  it('fills missing fields', () => expect(parseState('{"status":"live"}').muted).toBe(false))
  it('survives bad json', () => expect(parseState('nope').status).toBe('idle'))
  it('parses a toast', () => expect(parseEvent('{"type":"toast","text":"hi"}')).toEqual({ type: 'toast', text: 'hi' }))
  it('ignores unknown events', () => expect(parseEvent('{"type":"x"}')).toBeNull())
  it('isActive', () => {
    expect(isActive('live')).toBe(true)
    expect(isActive('error')).toBe(false)
  })
})

describe('update check', () => {
  it('compares versions', () => {
    expect(isNewer('v0.2.0', '0.1.0')).toBe(true)
    expect(isNewer('0.1.0', '0.1.0')).toBe(false)
    expect(isNewer('0.1.9', '0.2.0')).toBe(false)
    expect(isNewer('1.0.0', '0.9.9')).toBe(true)
    expect(isNewer('v0.2.0', 'mock')).toBe(false)
  })
  it('reads a GitHub release', () =>
    expect(
      parseRelease({
        tag_name: 'v0.2.0',
        html_url: 'https://github.com/x/y/releases/tag/v0.2.0',
        assets: [{ name: 'NEXORA-Live-0.2.0.apk', browser_download_url: 'https://github.com/x/y/releases/download/v0.2.0/a.apk' }],
      }),
    ).toEqual({
      version: '0.2.0',
      apkUrl: 'https://github.com/x/y/releases/download/v0.2.0/a.apk',
      pageUrl: 'https://github.com/x/y/releases/tag/v0.2.0',
    }))
  it('ignores a release without an apk', () => expect(parseRelease({ tag_name: 'v1.0.0', assets: [] })).toBeNull())
})

describe('video quality', () => {
  it('auto is 720p30 with a moving bitrate', () =>
    expect(effectiveQuality({ mode: 'auto', height: 240, fps: 60 })).toEqual({ mode: 'auto', height: 720, fps: 30 }))
  it('manual keeps the choice', () =>
    expect(effectiveQuality({ mode: 'manual', height: 480, fps: 60 })).toEqual({ mode: 'manual', height: 480, fps: 60 }))
  it('data per hour', () => expect(gbPerHour({ mode: 'manual', height: 720, fps: 30 })).toBeCloseTo(1.18, 1))
})

describe('formatDuration', () => {
  it('formats minutes', () => expect(formatDuration(65_000)).toBe('01:05'))
  it('formats hours', () => expect(formatDuration(3_725_000)).toBe('1:02:05'))
  it('clamps negatives', () => expect(formatDuration(-5)).toBe('00:00'))
})

describe('live mode (Facebook login or stream key)', () => {
  const store = (raw: string | null) => vi.stubGlobal('localStorage', { getItem: () => raw, setItem: () => {} })
  afterEach(() => vi.unstubAllGlobals())

  it('defaults to Facebook login with no title', () => {
    store(null)
    expect(loadSettings()).toMatchObject({ liveMode: 'facebook', liveTitle: '' })
  })

  it('keeps settings saved before this option existed working', () => {
    store(JSON.stringify({ serverUrl: FACEBOOK_SERVER_URL, overlayUrl: '', overlayVisible: true }))
    expect(loadSettings()).toMatchObject({ liveMode: 'facebook', serverUrl: FACEBOOK_SERVER_URL })
  })

  it('reads the stream key mode and limits the title', () => {
    store(JSON.stringify({ liveMode: 'key', liveTitle: 'x'.repeat(400) }))
    const s = loadSettings()
    expect(s.liveMode).toBe('key')
    expect(s.liveTitle).toHaveLength(250)
  })

  it('treats an unknown mode as Facebook login', () => {
    store(JSON.stringify({ liveMode: 'youtube' }))
    expect(loadSettings().liveMode).toBe('facebook')
  })

  it('knows which phone apps can go live with the Facebook login', () => {
    expect(supportsFacebook(null)).toBe(false)
    expect(supportsFacebook({} as NexoraNative)).toBe(false)
    expect(supportsFacebook({ fbGoLive: () => {} } as unknown as NexoraNative)).toBe(true)
  })
})

describe('platform (Facebook, YouTube or another server)', () => {
  const store = (raw: string | null) => vi.stubGlobal('localStorage', { getItem: () => raw, setItem: () => {} })
  afterEach(() => vi.unstubAllGlobals())

  it('reads older settings from the server URL, and the saved key belongs to that platform', () => {
    store(JSON.stringify({ liveMode: 'key', serverUrl: FACEBOOK_SERVER_URL }))
    expect(loadSettings()).toMatchObject({ platform: 'facebook', keyFor: 'facebook' })
    store(JSON.stringify({ liveMode: 'key', serverUrl: 'rtmp://a.rtmp.youtube.com/live2' }))
    expect(loadSettings()).toMatchObject({ platform: 'youtube', keyFor: 'youtube' })
    store(JSON.stringify({ liveMode: 'key', serverUrl: 'rtmp://my.server/app' }))
    expect(loadSettings()).toMatchObject({ platform: 'custom', keyFor: 'custom' })
  })
  it('keeps a saved platform and key owner', () => {
    store(JSON.stringify({ platform: 'youtube', keyFor: 'facebook', serverUrl: '' }))
    expect(loadSettings()).toMatchObject({ platform: 'youtube', keyFor: 'facebook' })
  })
  it('uses the fixed server for Facebook and YouTube, the typed one for another server', () => {
    expect(serverFor('youtube', 'rtmp://x/y')).toBe(YOUTUBE_SERVER_URL)
    expect(serverFor('facebook', 'rtmp://x/y')).toBe(FACEBOOK_SERVER_URL)
    expect(serverFor('custom', ' rtmp://x/y ')).toBe('rtmp://x/y')
    expect(validateServerUrl(YOUTUBE_SERVER_URL)).toBeNull()
  })
  it('splits a YouTube stream URL with the key on the end', () =>
    expect(splitCombinedUrl('rtmp://a.rtmp.youtube.com/live2/abcd-efgh-ijkl-mnop')).toEqual({
      serverUrl: 'rtmp://a.rtmp.youtube.com/live2/', key: 'abcd-efgh-ijkl-mnop',
    }))
})

describe('overlay link of NEXORA Scoreboard (for highlights)', async () => {
  const { overlayToken } = await import('./moments')
  it('reads the token', () =>
    expect(overlayToken('https://nexora-scoreboard.web.app/overlay/abcdefghijklmnopqrstuvwx12')).toBe('abcdefghijklmnopqrstuvwx12'))
  it('ignores other links', () => {
    expect(overlayToken('https://example.com/overlay/abcdefghijklmnopqrstuvwx12')).toBeNull()
    expect(overlayToken('https://nexoracricket.com/overlay/abcdefghijklmnopqrstuvwx12')).toBe('abcdefghijklmnopqrstuvwx12')
    expect(overlayToken('https://nexoracricket.com.evil.com/overlay/abcdefghijklmnopqrstuvwx12')).toBeNull()
    expect(overlayToken('https://nexora-scoreboard.web.app/live/m1')).toBeNull()
  })
})
