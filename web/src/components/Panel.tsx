import type { ReactNode } from 'react'
import { ChevronLeft, X } from 'lucide-react'
import { APP_RELEASES_URL } from '../lib/bridge'

/**
 * Studio side panel. Unlike Settings it does not darken the picture, so changes can be seen
 * on the video while adjusting. Tapping the picture closes it. On an upright screen it comes from the bottom.
 */
export function Panel({
  open,
  title,
  onClose,
  onBack,
  children,
  footer,
}: {
  open: boolean
  title: string
  onClose: () => void
  /** shows a back arrow */
  onBack?: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <div className={`fixed inset-0 z-30 ${open ? 'pointer-events-auto' : 'pointer-events-none'}`} aria-hidden={!open}>
      <div className="absolute inset-0" onClick={onClose} />
      <aside
        role="dialog"
        aria-label={title}
        className={`absolute flex flex-col border-line bg-surface/95 shadow-2xl backdrop-blur transition-transform duration-200 landscape:inset-y-0 landscape:left-0 landscape:w-[min(350px,88vw)] landscape:border-r portrait:inset-x-0 portrait:bottom-0 portrait:h-[62%] portrait:rounded-t-3xl portrait:border-t ${
          open ? '' : 'landscape:-translate-x-full portrait:translate-y-full'
        }`}
      >
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <span className="flex items-center gap-1">
            {onBack && (
              <button type="button" aria-label="Back" onClick={onBack} className="-ml-2 grid size-9 place-items-center rounded-lg text-fg-2">
                <ChevronLeft size={22} />
              </button>
            )}
            <h2 className="text-base font-semibold">{title}</h2>
          </span>
          <button type="button" aria-label={`Close ${title}`} onClick={onClose} className="-mr-2 grid size-9 place-items-center text-muted">
            <X size={20} />
          </button>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">{open && children}</div>
        {open && footer && <footer className="border-t border-line px-4 py-3">{footer}</footer>}
      </aside>
    </div>
  )
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  )
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  disabled,
  centered,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  format?: (v: number) => string
  disabled?: boolean
  /** Double-tap the value to go back to 0. */
  centered?: boolean
}) {
  return (
    <label className={`block space-y-1 ${disabled ? 'opacity-45' : ''}`}>
      <span className="flex items-center justify-between text-sm">
        <span>{label}</span>
        <button
          type="button"
          tabIndex={-1}
          className="tabular min-w-10 text-right text-xs text-fg-2"
          onDoubleClick={() => centered && onChange(0)}
          title={centered ? 'Double-tap to reset' : undefined}
        >
          {format ? format(value) : value > 0 && centered ? `+${value}` : value}
        </button>
      </span>
      <input
        type="range"
        className="nx-range w-full"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  )
}

export function Chip({
  on,
  onClick,
  children,
  disabled,
  label,
}: {
  on?: boolean
  onClick: () => void
  children: ReactNode
  disabled?: boolean
  label?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`h-9 rounded-lg border px-3 text-[13px] font-semibold transition disabled:opacity-40 ${
        on ? 'border-accent bg-accent/20 text-accent-text' : 'border-line bg-surface-2 text-fg-2'
      }`}
    >
      {children}
    </button>
  )
}

export function NeedsUpdate({ what }: { what: string }) {
  return (
    <p className="rounded-lg bg-warning-soft p-3 text-xs text-warning">
      {what} needs the new NEXORA Live app.{' '}
      <a href={APP_RELEASES_URL} className="font-semibold underline">
        Download the update
      </a>
    </p>
  )
}
