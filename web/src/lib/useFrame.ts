import { useEffect, useState } from 'react'
import { canvasOf } from './scene'

export interface FrameRect {
  left: number
  top: number
  width: number
  height: number
  /** Screen pixels per canvas pixel. */
  scale: number
}

/**
 * Where the video sits on the screen: fitted inside it, centred, with bars at the sides
 * (or top and bottom). The phone app draws its camera preview the same way.
 */
export function fitFrame(w: number, h: number, portrait = false): FrameRect {
  const c = canvasOf(portrait)
  const scale = Math.min(w / c.w, h / c.h)
  const width = c.w * scale
  const height = c.h * scale
  return { left: (w - width) / 2, top: (h - height) / 2, width, height, scale }
}

/** The size of this page, following turns of the phone. */
export function useScreen(): { w: number; h: number } {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return size
}

export function useFrame(portrait: boolean): FrameRect {
  const { w, h } = useScreen()
  return fitFrame(w, h, portrait)
}
