import { useEffect, useMemo, useRef } from 'react'

/**
 * Calls `fn` at most once every `ms` while values keep coming (slider drags),
 * and always once more with the last value at the end.
 */
export function useThrottle<A extends unknown[]>(fn: (...args: A) => void, ms: number): (...args: A) => void {
  const latest = useRef(fn)
  useEffect(() => {
    latest.current = fn
  })
  return useMemo(() => {
    let last = 0
    let timer = 0
    let pending: A | null = null
    return (...args: A) => {
      pending = args
      const wait = last + ms - Date.now()
      if (wait <= 0) {
        last = Date.now()
        pending = null
        latest.current(...args)
      } else if (!timer) {
        timer = window.setTimeout(() => {
          timer = 0
          last = Date.now()
          if (pending) latest.current(...pending)
          pending = null
        }, wait)
      }
    }
  }, [ms])
}
