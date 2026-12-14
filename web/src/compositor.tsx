/**
 * Overlay page drawn by the Android app into the video (behind the camera view, never touched).
 * It has no access to the phone bridge. The app hands it the scene with window.nxlSetScene(json);
 * a page on our own site may also send it with postMessage (used for testing in a browser).
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import { CompositorView } from './components/CompositorView'
import { receiveScene } from './lib/compositorStore'

declare global {
  interface Window {
    nxlSetScene?: (json: string) => void
  }
}

window.nxlSetScene = receiveScene
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin) return
  if (e.data?.type === 'nxl-scene') receiveScene(e.data.scene)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CompositorView />
  </StrictMode>,
)
