import { describe, expect, it } from 'vitest'
import { FACEBOOK_SERVER_URL, splitCombinedUrl, validateOverlayUrl, validateServerUrl, validateStreamKey } from './settings'
import { isActive, parseEvent, parseState } from './bridge'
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

describe('formatDuration', () => {
  it('formats minutes', () => expect(formatDuration(65_000)).toBe('01:05'))
  it('formats hours', () => expect(formatDuration(3_725_000)).toBe('1:02:05'))
  it('clamps negatives', () => expect(formatDuration(-5)).toBe('00:00'))
})
