import { describe, expect, it } from 'vitest'
import {
  composeScene,
  autoFitScoreboard,
  DEFAULT_SB_BOX,
  fitScoreboard,
  scaleScoreboard,
  fitInside,
  imageHeightPct,
  MAX_ITEMS,
  newImageItem,
  newTextItem,
  placeAt,
  sanitizeItems,
  sanitizeScene,
  sceneMatches,
  usedImageIds,
} from './scene'
import { matchingPreset, NEUTRAL, PICTURE_PRESETS, pictureCssFilter, sanitizePicture } from './picture'

describe('scene items', () => {
  it('starts a logo in the top-right corner, fully on the canvas', () => {
    const logo = newImageItem('abc123', 1, 'Club logo')
    expect(logo.x + logo.w).toBeLessThanOrEqual(100)
    expect(logo.y).toBeLessThan(10)
    expect(logo.y + imageHeightPct(logo)).toBeLessThanOrEqual(100)
  })

  it('keeps a very tall picture small enough to fit', () => {
    const tall = newImageItem('abc123', 5, 'Banner')
    expect(tall.y + imageHeightPct(tall)).toBeLessThanOrEqual(100)
  })

  it('keeps images inside the canvas when moved too far', () => {
    const logo = { ...newImageItem('abc123', 1, 'L'), x: 150, y: -20 }
    const fixed = fitInside(logo)
    expect(fixed.x).toBe(100 - fixed.w)
    expect(fixed.y).toBe(0)
  })

  it('places items at the nine spots', () => {
    const t = newTextItem(0)
    const size = { w: 20, h: 10 }
    expect(placeAt(t, 'tl', size)).toMatchObject({ x: 2.5, y: 3.5 })
    expect(placeAt(t, 'c', size)).toMatchObject({ x: 40, y: 45 })
    expect(placeAt(t, 'br', size)).toMatchObject({ x: 77.5, y: 86.5 })
  })

  it('drops malformed items, duplicate ids and bad image ids', () => {
    const good = newTextItem(0)
    const items = sanitizeItems([
      good,
      { ...good },
      { kind: 'image', imageId: '../../etc', w: 10 },
      { kind: 'video' },
      null,
      'text',
      { kind: 'text', text: 'x'.repeat(500), size: 9999, color: 'red', bg: 'weird' },
    ])
    expect(items).toHaveLength(2)
    expect(items[1]).toMatchObject({ kind: 'text', size: 200, color: '#ffffff', bg: 'dark' })
    expect((items[1] as { text: string }).text).toHaveLength(120)
  })

  it('limits the number of layers', () => {
    const many = Array.from({ length: MAX_ITEMS + 5 }, (_, i) => newTextItem(i))
    expect(sanitizeItems(many)).toHaveLength(MAX_ITEMS)
  })

  it('only accepts web links for the scoreboard', () => {
    expect(sanitizeScene({ scoreboard: { url: 'javascript:alert(1)', visible: true } }).scoreboard).toEqual({
      url: '',
      visible: false,
      ...DEFAULT_SB_BOX,
    })
    expect(sanitizeScene({ scoreboard: { url: 'https://x.web.app/o', visible: true } }).scoreboard.visible).toBe(true)
    expect(sanitizeScene('nonsense').items).toEqual([])
  })

  it('hides the scoreboard when there is no link', () => {
    expect(composeScene('', true, []).scoreboard.visible).toBe(false)
    expect(composeScene(' https://a.b/c ', true, []).scoreboard).toEqual({ url: 'https://a.b/c', visible: true, ...DEFAULT_SB_BOX })
  })

  it('knows which pictures are still used', () => {
    const a = newImageItem('aaa111', 1, 'A')
    const b = newImageItem('bbb222', 1, 'B')
    const ids = usedImageIds([a], [{ id: 's', name: 'S', scoreboardVisible: true, items: [b] }])
    expect([...ids].sort()).toEqual(['aaa111', 'bbb222'])
  })

  it('recognises the scene that is on screen', () => {
    const t = newTextItem(0)
    const s = { id: 's', name: 'Match', scoreboardVisible: true, items: [t] }
    expect(sceneMatches(s, true, [t])).toBe(true)
    expect(sceneMatches(s, false, [t])).toBe(false)
    expect(sceneMatches(s, true, [{ ...t, visible: false }])).toBe(false)
  })
})

describe('scoreboard box', () => {
  it('starts full size in the corner and keeps old scenes as they were', () => {
    expect(composeScene('https://x.test/o', true, []).scoreboard).toEqual({ url: 'https://x.test/o', visible: true, x: 0, y: 0, scale: 1 })
    expect(sanitizeScene({ scoreboard: { url: 'https://x.test/o', visible: true } }).scoreboard.scale).toBe(1)
  })

  it('limits size and keeps part of the scoreboard on the picture', () => {
    expect(fitScoreboard({ x: 500, y: -500, scale: 0.01 })).toEqual({ x: 100 - 30 * 0.12, y: -30 * 0.88, scale: 0.3 })
    expect(fitScoreboard({ x: 'a', y: null, scale: Infinity })).toEqual(DEFAULT_SB_BOX)
  })

  it('resizes around the middle', () => {
    expect(scaleScoreboard(DEFAULT_SB_BOX, 0.5)).toEqual({ x: 25, y: 25, scale: 0.5 })
  })

  it('a saved scene with another scoreboard place is not the one on screen', () => {
    const s = { id: 's', name: 'Match', scoreboardVisible: true, scoreboardBox: { x: 10, y: 0, scale: 1 }, items: [] }
    expect(sceneMatches(s, true, [], DEFAULT_SB_BOX)).toBe(false)
    expect(sceneMatches(s, true, [], { x: 10, y: 0, scale: 1 })).toBe(true)
  })
})

describe('picture', () => {
  it('clamps values and fills missing ones with 0', () => {
    expect(sanitizePicture({ brightness: 500, sharpness: -40, warmth: 'hot' })).toEqual({
      ...NEUTRAL,
      brightness: 100,
    })
  })

  it('finds the matching preset', () => {
    expect(matchingPreset(NEUTRAL)).toBe('natural')
    expect(matchingPreset(PICTURE_PRESETS[1].value)).toBe('vivid')
    expect(matchingPreset({ ...NEUTRAL, contrast: 3 })).toBeNull()
  })

  it('adds no browser filter when nothing changed', () => {
    expect(pictureCssFilter(NEUTRAL)).toBe('none')
    expect(pictureCssFilter({ ...NEUTRAL, warmth: 50 })).toContain('sepia')
  })
})

describe('first place of a scoreboard', () => {
  it('keeps a strip that fits at its designed size and place', () => {
    expect(autoFitScoreboard({ x: 0.05, y: 0.85, w: 0.33, h: 0.1 })).toEqual(DEFAULT_SB_BOX)
    expect(autoFitScoreboard({ x: 0.08, y: 0.8, w: 0.8, h: 0.16 })).toEqual(DEFAULT_SB_BOX)
  })
  it('shrinks a strip wider than the picture around its middle', () => {
    const b = autoFitScoreboard({ x: 0, y: 0.8, w: 1, h: 0.2 })
    expect(b.scale).toBeCloseTo(0.98)
    expect(b.x + 100 * b.scale * 0.5).toBeCloseTo(50)
  })
  it('allows enlarging up to three times', () => {
    expect(fitScoreboard({ x: 0, y: 0, scale: 5 }).scale).toBe(3)
  })
})

describe('live chat box', () => {
  it('keeps only clean comments, at most four, and drops empty text', () => {
    const s = sanitizeScene({
      comments: {
        visible: true,
        side: 'right',
        size: 'huge',
        list: [
          { id: 'a', name: 'Ali', message: '  hello\n\nthere ' },
          { id: 'b', name: 'X', message: '   ' },
          'junk',
          { id: 'c', name: 'C', message: 'x'.repeat(500) },
          { id: 'd', message: 'no name' },
          { id: 'e', name: 'E', message: 'e' },
          { id: 'f', name: 'F', message: 'f' },
        ],
      },
    })
    expect(s.comments?.visible).toBe(true)
    // a box saved before 0.7.0 (only a side and a size) keeps its side
    expect(s.comments?.x).toBeGreaterThan(60)
    expect(s.comments?.scale).toBe(1)
    expect(s.comments?.list.map((c) => c.id)).toEqual(['a', 'c', 'd', 'e'])
    expect(s.comments?.list[0].message).toBe('hello there')
    expect(s.comments?.list[1].message.length).toBe(160)
    expect(s.comments?.list[2].name).toBe('')
  })

  it('scenes without a comments box stay without one', () => {
    expect(sanitizeScene({}).comments).toBeUndefined()
    expect(composeScene('', false, []).comments).toBeUndefined()
  })
})

describe('picture effects', () => {
  it('accepts only known effects and adds them to the preview filter', () => {
    expect(sanitizePicture({ effect: 'bw' }).effect).toBe('bw')
    expect(sanitizePicture({ effect: 'neon' }).effect).toBe('none')
    expect(pictureCssFilter({ ...NEUTRAL, effect: 'bw' })).toBe('grayscale(1)')
    expect(pictureCssFilter({ ...NEUTRAL, brightness: 40, effect: 'sepia' })).toContain('sepia(0.85)')
    // presets ignore the effect
    expect(matchingPreset({ ...PICTURE_PRESETS[1].value, effect: 'sepia' })).toBe(PICTURE_PRESETS[1].id)
  })
})
