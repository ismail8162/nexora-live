import { useSyncExternalStore } from 'react'
import { currentScene, subscribeScene } from '../lib/compositorStore'
import { SceneCanvas } from './SceneCanvas'

export function CompositorView() {
  const scene = useSyncExternalStore(subscribeScene, currentScene)
  return <SceneCanvas scene={scene} />
}
