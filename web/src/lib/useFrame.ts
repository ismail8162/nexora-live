import { useEffect, useState } from 'react'
import { CANVAS_H, CANVAS_W } from './scene'

export interface FrameRect {
  left: number
  top: number
  width: number
  height: number
  /** Screen pixels per canvas pixel. */
  scale: number
}

/**
 * Where the 16:9 video sits on the screen: fitted inside it, centred, with bars at the sides
 * (or top and bottom). The phone app draws its camera preview the same way.
 */
export function fitFrame(w: number, h: number): FrameRect {
  const scale = Math.min(w / CANVAS_W, h / CANVAS_H)
  const width = CANVAS_W * scale
  const height = CANVAS_H * scale
  return { left: (w - width) / 2, top: (h - height) / 2, width, height, scale }
}

export function useFrame(): FrameRect {
  const [rect, setRect] = useState(() => fitFrame(window.innerWidth, window.innerHeight))
  useEffect(() => {
    const on = () => setRect(fitFrame(window.innerWidth, window.innerHeight))
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return rect
}
