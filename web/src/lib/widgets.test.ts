import { describe, expect, it } from 'vitest'
import { mergeChat } from './chat'
import { chatLayer, layerAt, scoreboardLayer } from './layers'
import { youtubeSource } from './link'
import {
  composeScene, DEFAULT_COMMENTS, DEFAULT_SB_BOX, DEFAULT_SB_BOX_V, fitChat, forShape, keepShape, LANDSCAPE, newImageItem, newTextItem,
  pageHeightPct, PORTRAIT, sanitizeItems, sanitizeScene, scaleScoreboard, type ChatPlace, type OverlayItem, type ScoreboardBox,
} from './scene'

describe('upright video', () => {
  it('puts the scoreboard page across the width, above the bottom', () => {
    expect(pageHeightPct(LANDSCAPE)).toBeCloseTo(100)
    expect(pageHeightPct(PORTRAIT)).toBeCloseTo(31.64, 1)
    expect(DEFAULT_SB_BOX_V.y + pageHeightPct(PORTRAIT)).toBeCloseTo(88)
  })

  it('says so in the scene, and only then', () => {
    expect(composeScene('', false, []).portrait).toBeUndefined()
    const s = sanitizeScene(composeScene('https://a.b/c', true, [], DEFAULT_SB_BOX_V, undefined, true))
    expect(s.portrait).toBe(true)
    expect(s.scoreboard.y).toBeCloseTo(DEFAULT_SB_BOX_V.y)
  })

  it('resizes the scoreboard around the strip', () => {
    const b = scaleScoreboard(DEFAULT_SB_BOX_V, 1.5, { x: 0.5, y: 0.9 }, PORTRAIT)
    expect(b.x + 100 * b.scale * 0.5).toBeCloseTo(50)
    expect(b.y + pageHeightPct(PORTRAIT) * b.scale * 0.9).toBeCloseTo(DEFAULT_SB_BOX_V.y + pageHeightPct(PORTRAIT) * 0.9)
  })

  it('keeps a place of its own for each shape', () => {
    const logo = newImageItem('abc123', 1, 'Logo')
    const up = forShape(logo, true) as typeof logo
    expect(up.w).toBeGreaterThan(logo.w)
    const saved = keepShape(logo, { ...up, x: 5, y: 60 }, true) as typeof logo
    expect({ x: saved.x, y: saved.y, w: saved.w }).toEqual({ x: logo.x, y: logo.y, w: logo.w })
    expect(forShape(saved, true)).toMatchObject({ x: 5, y: 60, w: up.w })
    // it survives being stored
    expect(sanitizeItems([saved])[0].v).toEqual(saved.v)
  })

  it('does not fix a place for a layer that was only hidden or renamed', () => {
    const t = newTextItem(0)
    const shown = forShape(t, true)
    const back = keepShape(t, { ...shown, visible: false } as OverlayItem, true)
    expect(back).toEqual({ ...t, visible: false })
  })
})

describe('moving with a finger', () => {
  const strip = { x: 0.1, y: 0.8, w: 0.8, h: 0.1 }
  it('moves the strip where the finger puts it', () => {
    let box: ScoreboardBox = DEFAULT_SB_BOX
    const make = () => scoreboardLayer(box, strip, DEFAULT_SB_BOX, LANDSCAPE, (b) => { box = b }, () => {})
    expect(make().rect).toEqual({ x: 10, y: 80, w: 80, h: 10 })
    make().place(10, 5)
    expect(make().rect.y).toBeCloseTo(5)
    make().resize(0.5, true)
    expect(make().rect.w).toBeCloseTo(40)
    expect(make().rect.x + 20).toBeCloseTo(50) // stays around its middle
    make().reset!()
    expect(box).toEqual(DEFAULT_SB_BOX)
  })

  it('keeps the chat on the picture', () => {
    let p: ChatPlace = DEFAULT_COMMENTS
    chatLayer(p, DEFAULT_COMMENTS, LANDSCAPE, (n) => { p = n }, () => {}).place(300, -50)
    const r = chatLayer(p, DEFAULT_COMMENTS, LANDSCAPE, () => {}, () => {}).rect
    expect(r.y).toBe(0)
    expect(r.x + r.w).toBeCloseTo(100)
    expect(fitChat({ scale: 99 }, DEFAULT_COMMENTS.v, PORTRAIT).scale).toBeLessThan(2)
  })

  it('picks the one in front', () => {
    const none = () => {}
    const sb = scoreboardLayer(DEFAULT_SB_BOX, strip, DEFAULT_SB_BOX, LANDSCAPE, none, none)
    const ch = { ...sb, id: 'front', rect: { x: 10, y: 80, w: 5, h: 5 } }
    expect(layerAt([sb, ch], 12, 82, { x: 1, y: 1 })?.id).toBe('front')
    expect(layerAt([sb, ch], 50, 85, { x: 1, y: 1 })?.id).toBe('scoreboard')
    expect(layerAt([sb, ch], 50, 40, { x: 1, y: 1 })).toBeUndefined()
  })
})

describe('live chat', () => {
  const m = (id: string) => ({ id, name: 'A', message: id })
  it('puts both chats in one list, new ones first', () => {
    const a = mergeChat([], [m('1')], [])
    const b = mergeChat(a, [m('1')], [m('9')])
    expect(b.map((x) => x.id)).toEqual(['y-9', 'f-1'])
    const c = mergeChat(b, [m('2'), m('1')], [m('9')])
    expect(c.map((x) => x.id)).toEqual(['f-2', 'y-9', 'f-1'])
    expect(c.map((x) => x.from)).toEqual(['facebook', 'youtube', 'facebook'])
    expect(mergeChat(c, [m('2'), m('1')], [m('9')])).toBe(c) // nothing new: no redraw
    expect(mergeChat(c, [m('2')], []).map((x) => x.id)).toEqual(['f-2'])
  })

  it('understands a channel or a live link of YouTube, nothing else', () => {
    expect(youtubeSource(' @nexorascoreboard ')).toBe('@nexorascoreboard')
    expect(youtubeSource('https://www.youtube.com/@nexorascoreboard/live')).toBe('@nexorascoreboard')
    for (const l of ['https://youtu.be/4t4AQ15yj1M?si=x', 'youtube.com/live/4t4AQ15yj1M', 'https://m.youtube.com/watch?v=4t4AQ15yj1M&t=3'])
      expect(youtubeSource(l)).toBe('https://www.youtube.com/watch?v=4t4AQ15yj1M')
    expect(youtubeSource('https://www.youtube.com/channel/UCcaYzEA6SBqcmdwzlTTG12A')).toBe('https://www.youtube.com/channel/UCcaYzEA6SBqcmdwzlTTG12A')
    for (const l of ['', 'hello', 'https://evil.com/@name', 'https://facebook.com/watch?v=4t4AQ15yj1M', 'javascript:alert(1)', 'https://youtube.com.evil.com/@name'])
      expect(youtubeSource(l)).toBe('')
  })
})
