import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'

/** Overlay pages are designed for a 1920×1080 canvas, same size the Android app renders them at. */
export const OVERLAY_W = 1920
export const OVERLAY_H = 1080

/**
 * Browser-only stand-in for the camera picture, with a live preview of the overlay.
 * Inside the Android app the camera and overlay are drawn natively behind this page instead.
 */
export function BrowserStage({ overlayUrl, overlayVisible }: { overlayUrl: string; overlayVisible: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setBox({ w: width, h: height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // fit a 16:9 frame inside the screen
  const scale = box.w && box.h ? Math.min(box.w / OVERLAY_W, box.h / OVERLAY_H) : 0
  const frameW = OVERLAY_W * scale
  const frameH = OVERLAY_H * scale

  return (
    <div ref={ref} className="absolute inset-0 grid place-items-center bg-black">
      {scale > 0 && (
        <div
          className="relative overflow-hidden bg-[radial-gradient(ellipse_at_30%_20%,#1d2a22_0%,#0f1512_45%,#070908_100%)]"
          style={{ width: frameW, height: frameH }}
        >
          <div className="absolute inset-0 grid place-items-center text-center text-muted/70">
            <div className="flex flex-col items-center gap-2 text-sm">
              <Camera size={36} strokeWidth={1.5} />
              Camera picture appears here in the NEXORA Live app
            </div>
          </div>
          {overlayUrl && overlayVisible && (
            <iframe
              title="Scoreboard overlay preview"
              src={overlayUrl}
              className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-transparent"
              // Chrome paints an iframe opaque white when its color-scheme differs from ours (dark),
              // so match the overlay page's default scheme to keep it transparent.
              style={{ width: OVERLAY_W, height: OVERLAY_H, transform: `scale(${scale})`, colorScheme: 'normal' }}
              allowTransparency
            />
          )}
        </div>
      )}
    </div>
  )
}
