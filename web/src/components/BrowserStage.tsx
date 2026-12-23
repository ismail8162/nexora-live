import { Camera } from 'lucide-react'
import type { ComposedScene } from '../lib/scene'
import { pictureCssFilter, type Picture } from '../lib/picture'
import { useFrame } from '../lib/useFrame'
import { SceneCanvas } from './SceneCanvas'

/**
 * Browser-only stand-in for the camera picture, with a live preview of the overlays.
 * Inside the Android app the camera and overlays are drawn natively behind this page instead.
 */
export function BrowserStage({ scene, picture }: { scene: ComposedScene; picture: Picture }) {
  const frame = useFrame(!!scene.portrait)
  return (
    <div className="absolute inset-0 bg-black">
      <div
        className="absolute overflow-hidden"
        style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}
      >
        <div
          className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_30%_20%,#2c4a36_0%,#16241b_45%,#070908_100%)] text-center text-white/45"
          style={{ filter: pictureCssFilter(picture) }}
        >
          <div className="flex flex-col items-center gap-2 text-sm">
            <Camera size={36} strokeWidth={1.5} />
            Camera picture appears here in the NEXORA Live app
          </div>
        </div>
        <div className="pointer-events-none absolute top-0 left-0 origin-top-left" style={{ transform: `scale(${frame.scale})` }}>
          <SceneCanvas scene={scene} />
        </div>
      </div>
    </div>
  )
}
