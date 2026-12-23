import { useImageUrls } from '../lib/imageStore'
import { textStyle } from '../lib/layout'
import { BRAND_ID, canvasOf, CHAT_H, CHAT_W, LANDSCAPE, type Canvas, type ChatFrom, type ComposedScene } from '../lib/scene'

/** A colour for a viewer's letter, always the same for the same name. */
const TINTS = ['#7c5cff', '#0ea5b7', '#e0567a', '#d98a1f', '#3aa76d', '#3b82f6']
const tint = (name: string) => TINTS[[...name].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % TINTS.length]

function FromMark({ from }: { from: ChatFrom }) {
  return from === 'youtube' ? (
    <svg width={22} height={16} viewBox="0 0 22 16" style={{ flexShrink: 0 }} aria-hidden="true">
      <rect width="22" height="16" rx="4.5" fill="#ff0033" />
      <path d="M9 4.6v6.8L15 8z" fill="#fff" />
    </svg>
  ) : (
    <svg width={19} height={19} viewBox="0 0 20 20" style={{ flexShrink: 0 }} aria-hidden="true">
      <circle cx="10" cy="10" r="10" fill="#1877f2" />
      <path d="M11 17v-6h2l.4-2.4H11V7.2c0-.7.4-1.3 1.4-1.3h1.1V3.8c-.3 0-1-.1-1.7-.1-2 0-3.2 1.2-3.2 3.2v1.7H6.5V11h2.1v6z" fill="#fff" />
    </svg>
  )
}

/** The live chat: newest at the bottom, older ones fade out at the top. Text only (React escapes it). */
function ChatView({ c, canvas }: { c: NonNullable<ComposedScene['comments']>; canvas: Canvas }) {
  const place = canvas.h > canvas.w ? c.v : c
  const list = [...c.list].reverse()
  return (
    <div
      style={{
        position: 'absolute',
        left: `${place.x}%`,
        top: `${place.y}%`,
        width: CHAT_W,
        height: CHAT_H,
        transform: `scale(${place.scale})`,
        transformOrigin: '0 0',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        alignItems: 'flex-start',
        gap: 12,
        fontFamily: '"Inter Variable", system-ui, sans-serif',
        color: '#fff',
      }}
    >
      {list.map((m, i) => (
        <div
          key={m.id}
          style={{
            display: 'flex',
            gap: 14,
            maxWidth: '100%',
            boxSizing: 'border-box',
            padding: '11px 20px 12px 12px',
            borderRadius: 24,
            background: 'rgb(10 10 14 / 0.72)',
            border: '1px solid rgb(255 255 255 / 0.12)',
            opacity: list.length > 3 && i === 0 ? 0.6 : 1,
          }}
        >
          <span
            style={{
              flexShrink: 0, width: 44, height: 44, borderRadius: 22, background: tint(m.name), display: 'grid', placeItems: 'center',
              fontSize: 22, fontWeight: 700,
            }}
          >
            {[...(m.name || '?')][0].toUpperCase()}
          </span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 21, fontWeight: 700, lineHeight: '24px', color: '#cfc6ff' }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name || 'Viewer'}</span>
              {m.from && <FromMark from={m.from} />}
            </span>
            <span
              style={{
                marginTop: 2, fontSize: 26, fontWeight: 500, lineHeight: '32px', overflowWrap: 'anywhere', overflow: 'hidden',
                display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
              }}
            >
              {m.message}
            </span>
          </span>
        </div>
      ))}
    </div>
  )
}

/** The NEXORA name at the top right of the video, while NEXORA Scoreboard is used on its free trial. */
function BrandView() {
  return (
    <div
      style={{
        position: 'absolute', right: '2.2%', top: '3.4%', display: 'flex', alignItems: 'center', gap: 14,
        fontFamily: '"Inter Variable", system-ui, sans-serif', color: '#ffffff', textShadow: '0 2px 6px rgb(0 0 0 / 0.75)',
      }}
    >
      <svg width={60} height={60} viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#0b0b0d" />
        <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="none" stroke="#4a4a54" />
        <path d="M9 23V9h2.6l7.6 9.6V9H22v14h-2.6l-7.6-9.6V23H9z" fill="#e7e7ea" />
        <circle cx="24.5" cy="7.5" r="2.4" fill="#ff3b51" />
      </svg>
      <div style={{ lineHeight: 1 }}>
        <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: '0.1em', whiteSpace: 'nowrap' }}>
          NEXORA <span style={{ color: '#ff5468' }}>LIVE</span>
        </div>
        <div style={{ marginTop: 8, fontSize: 20, fontWeight: 600, whiteSpace: 'nowrap', opacity: 0.95 }}>nexora-scoreboard.web.app</div>
      </div>
    </div>
  )
}

/**
 * The overlay picture (1920×1080, upright 1080×1920): scoreboard page at the back, then logos, images and text.
 * Drawn by the phone (compositor.html, mixed into the video) and by the browser preview.
 * Inline styles only: the overlay page loads no app stylesheet, so it stays small and fast.
 */
export function SceneCanvas({ scene }: { scene: ComposedScene }) {
  const c = canvasOf(!!scene.portrait)
  const visible = scene.items.filter((i) => i.visible)
  const urls = useImageUrls(visible.flatMap((i) => (i.kind === 'image' ? [i.imageId] : [])))

  return (
    <div style={{ position: 'relative', overflow: 'hidden', width: c.w, height: c.h }}>
      {scene.scoreboard.visible && scene.scoreboard.url && (
        // The page always lays out at a full 1920×1080 and is then shrunk and placed as a whole,
        // so the scoreboard keeps its own design at any size.
        <div
          style={{
            position: 'absolute',
            left: `${scene.scoreboard.x}%`,
            top: `${scene.scoreboard.y}%`,
            width: LANDSCAPE.w,
            height: LANDSCAPE.h,
            transform: `scale(${(scene.scoreboard.scale * c.w) / LANDSCAPE.w})`,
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
            width: LANDSCAPE.w,
            height: LANDSCAPE.h,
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
        item.id === BRAND_ID ? (
          <BrandView key={item.id} />
        ) : item.kind === 'image' ? (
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
      {scene.comments?.visible && scene.comments.list.length > 0 && <ChatView c={scene.comments} canvas={c} />}
    </div>
  )
}
