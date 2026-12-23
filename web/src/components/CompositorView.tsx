import { useSyncExternalStore } from 'react'
import { currentScene, subscribeScene } from '../lib/compositorStore'
import { canvasOf, type Canvas } from '../lib/scene'
import { SceneCanvas } from './SceneCanvas'

const subscribeSize = (onChange: () => void) => {
  window.addEventListener('resize', onChange)
  window.visualViewport?.addEventListener('resize', onChange)
  return () => {
    window.removeEventListener('resize', onChange)
    window.visualViewport?.removeEventListener('resize', onChange)
  }
}

/** How much the canvas must shrink or grow to fill this page exactly. */
const canvasScale = (c: Canvas) => {
  const w = window.visualViewport?.width ?? window.innerWidth
  const h = window.visualViewport?.height ?? window.innerHeight
  return Math.min(w / c.w, h / c.h) || 1
}

/**
 * The overlay page the phone draws into the video. The phone's WebView may give the page any CSS
 * width (it depends on the phone's screen density), so the canvas is scaled to fit instead of
 * assuming 1920 CSS px. Inside, the scoreboard still lays out at a true 1920×1080, as designed.
 */
export function CompositorView() {
  const scene = useSyncExternalStore(subscribeScene, currentScene)
  const c = canvasOf(!!scene.portrait)
  const scale = useSyncExternalStore(subscribeSize, () => canvasScale(c))
  return (
    <div
      style={{
        // absolute, not fixed: the phone draws fixed boxes in the wrong place (see OverlayRenderer.kt)
        position: 'absolute',
        left: 0,
        top: 0,
        width: c.w,
        height: c.h,
        transform: `scale(${scale})`,
        transformOrigin: '0 0',
      }}
    >
      <SceneCanvas scene={scene} />
    </div>
  )
}
