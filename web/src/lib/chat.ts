import type { FbComment } from './bridge'
import type { ShownComment } from './scene'

/** How many messages are drawn on the video at once. */
export const CHAT_SHOWN = 4

/**
 * Puts the Facebook and YouTube messages in one list, newest first. Neither list has times, so a message
 * takes its place when it is first seen: `prev` is the list from before.
 */
export function mergeChat(prev: ShownComment[], fb: FbComment[], yt: FbComment[]): ShownComment[] {
  const now: ShownComment[] = [
    ...yt.map((m) => ({ ...m, id: `y-${m.id}`, from: 'youtube' as const })),
    ...fb.map((m) => ({ ...m, id: `f-${m.id}`, from: 'facebook' as const })),
  ]
  const ids = new Set(now.map((m) => m.id))
  const known = new Set(prev.map((m) => m.id))
  const fresh = now.filter((m) => !known.has(m.id))
  if (!fresh.length && prev.every((m) => ids.has(m.id))) return prev
  return [...fresh, ...prev.filter((m) => ids.has(m.id))]
}
