import { useImageUrls } from '../lib/imageStore'
import { textStyle } from '../lib/layout'
import { CANVAS_H, CANVAS_W, type ComposedScene } from '../lib/scene'

/**
 * The overlay picture at 1920×1080: scoreboard page at the back, then logos, images and text.
 * Drawn by the phone (compositor.html, mixed into the video) and by the browser preview.
 * Inline styles only: the overlay page loads no app stylesheet, so it stays small and fast.
 */
export function SceneCanvas({ scene }: { scene: ComposedScene }) {
  const visible = scene.items.filter((i) => i.visible)
  const urls = useImageUrls(visible.flatMap((i) => (i.kind === 'image' ? [i.imageId] : [])))

  return (
    <div style={{ position: 'relative', overflow: 'hidden', width: CANVAS_W, height: CANVAS_H }}>
      {scene.scoreboard.visible && scene.scoreboard.url && (
        // The page always lays out at a full 1920×1080 and is then shrunk and placed as a whole,
        // so the scoreboard keeps its own design at any size.
        <div
          style={{
            position: 'absolute',
            left: `${scene.scoreboard.x}%`,
            top: `${scene.scoreboard.y}%`,
            width: CANVAS_W,
            height: CANVAS_H,
            transform: `scale(${scene.scoreboard.scale})`,
            transformOrigin: '0 0',
          }}
        >
        <iframe
          title="Scoreboard"
          src={scene.scoreboard.url}
          // The scoreboard runs on its own; it can't open popups or navigate our page.
          sandbox="allow-scripts allow-same-origin"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: CANVAS_W,
            height: CANVAS_H,
            border: 0,
            background: 'transparent',
            pointerEvents: 'none',
            // Chrome paints a frame opaque (white or black) when its colour scheme differs from the
            // scoreboard page's. "light dark" follows the device setting, like the scoreboard does.
            colorScheme: 'light dark',
          }}
        />
        </div>
      )}
      {visible.map((item) =>
        item.kind === 'image' ? (
          urls[item.imageId] ? (
            <img
              key={item.id}
              src={urls[item.imageId]}
              alt=""
              draggable={false}
              style={{
                position: 'absolute',
                left: `${item.x}%`,
                top: `${item.y}%`,
                width: `${item.w}%`,
                maxWidth: 'none',
                height: 'auto',
                aspectRatio: `1 / ${item.aspect}`,
                opacity: item.opacity,
                userSelect: 'none',
              }}
            />
          ) : null
        ) : (
          <div key={item.id} style={{ ...textStyle(item), position: 'absolute' }}>
            {item.text}
          </div>
        ),
      )}
    </div>
  )
}
