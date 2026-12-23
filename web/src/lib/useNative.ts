import { useEffect, useState } from 'react'
import { DEFAULT_STATE, parseEvent, parseState, type NativeState, type NexoraNative } from './bridge'

export interface Toast {
  id: number
  text: string
  level: 'info' | 'error'
}

/** Connects to the Android shell, if this page is running inside it. */
export function useNative() {
  const [native] = useState<NexoraNative | null>(() => window.NexoraNative ?? null)
  const [state, setState] = useState<NativeState>(() =>
    native ? parseState(native.getState()) : DEFAULT_STATE,
  )
  const [toast, setToast] = useState<Toast | null>(null)

  useEffect(() => {
    if (!native) return
    window.nexoraEvent = (json: string) => {
      const ev = parseEvent(json)
      if (!ev) return
      if (ev.type === 'state') setState(ev.state)
      // a scanned QR code goes to whoever asked for it (the Settings sheet)
      else if (ev.type === 'qr') window.dispatchEvent(new CustomEvent('nexora-qr', { detail: ev.text }))
      // the app was opened again from NEXORA Scoreboard's "Go Live" (App.tsx applies it)
      else if (ev.type === 'link') window.dispatchEvent(new CustomEvent('nexora-link', { detail: { overlay: ev.overlay, title: ev.title, score: ev.score } }))
      // the score buttons were hidden with their own arrow
      else if (ev.type === 'pad') window.dispatchEvent(new CustomEvent('nexora-pad', { detail: ev.open }))
      else setToast({ id: Date.now(), text: ev.text, level: ev.level ?? 'info' })
    }
    return () => {
      window.nexoraEvent = undefined
    }
  }, [native])

  return { native, state, toast, setToast }
}

/** Ticks once a second while `on` is true. */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [on])
  return now
}
