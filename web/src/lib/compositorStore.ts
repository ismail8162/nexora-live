import { sanitizeScene, type ComposedScene } from './scene'

let latest: ComposedScene = sanitizeScene({})
const listeners = new Set<() => void>()

/** Accepts a scene (JSON text or object); anything malformed is cleaned or ignored. */
export function receiveScene(json: unknown): void {
  try {
    latest = sanitizeScene(typeof json === 'string' ? JSON.parse(json) : json)
    listeners.forEach((l) => l())
  } catch {
    // ignore malformed input
  }
}

export function subscribeScene(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const currentScene = (): ComposedScene => latest
