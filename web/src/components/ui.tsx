import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Toast } from '../lib/useNative'

export function LogoMark({ size = 32 }: { size?: number }) {
  const id = useId()
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-ti`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f4f4f6" />
          <stop offset="0.55" stopColor="#b9b9c2" />
          <stop offset="1" stopColor="#7d7d88" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="#0b0b0d" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="none" stroke="#2a2a30" />
      <path d="M9 23V9h2.6l7.6 9.6V9H22v14h-2.6l-7.6-9.6V23H9z" fill={`url(#${id}-ti)`} />
      <circle cx="24.5" cy="7.5" r="2.4" fill="#ff3b51" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark size={30} />
      <div className="leading-none">
        <div className="text-silver font-display text-[14px] font-bold tracking-[0.18em]">NEXORA</div>
        <div className="mt-1 text-[9px] font-semibold tracking-[0.42em] text-live">LIVE</div>
      </div>
    </div>
  )
}

/** Round icon button used on the control rail. */
export function RailButton({
  label,
  onClick,
  active,
  danger,
  disabled,
  small,
  children,
}: {
  label: string
  onClick: () => void
  active?: boolean
  danger?: boolean
  disabled?: boolean
  small?: boolean
  children: ReactNode
}) {
  const tone = danger
    ? 'bg-live/90 text-white border-transparent'
    : active
      ? 'bg-accent/25 text-accent-text border-accent/40'
      : 'glass text-fg'
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`grid ${small ? 'size-11' : 'size-12'} place-items-center rounded-full border transition active:scale-95 disabled:opacity-40 ${tone}`}
    >
      {children}
    </button>
  )
}

export function Dialog({
  open,
  title,
  children,
  actions,
  onClose,
}: {
  open: boolean
  title: string
  children: ReactNode
  actions: ReactNode
  onClose: () => void
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-semibold">{title}</h2>
        <div className="mt-2 text-sm text-fg-2">{children}</div>
        <div className="mt-5 flex justify-end gap-2">{actions}</div>
      </div>
    </div>
  )
}

/** top: the score buttons are along the bottom of the screen */
export function ToastView({ toast, onDone, top = false }: { toast: Toast | null; onDone: () => void; top?: boolean }) {
  // Keep the latest callback without restarting the timer on every re-render (the live timer re-renders each second).
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })
  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => done.current(), toast.level === 'error' ? 6000 : 3000)
    return () => window.clearTimeout(t)
  }, [toast])
  if (!toast) return null
  return (
    <div className={`pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 ${top ? 'top-16' : 'bottom-6'}`}>
      <div
        role="status"
        className={`pointer-events-auto flex max-w-md items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl ${
          toast.level === 'error' ? 'border-danger/40 bg-[#2a1114] text-[#ffd7db]' : 'glass text-fg'
        }`}
      >
        <span>{toast.text}</span>
        <button type="button" aria-label="Dismiss" onClick={onDone} className="text-muted">
          <X size={16} />
        </button>
      </div>
    </div>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? 'bg-accent' : 'bg-surface-3'}`}
    >
      <span
        className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`}
      />
    </button>
  )
}

export function Segmented({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (v: string) => void
  disabled?: boolean
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-xl bg-surface-2 p-1">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`h-9 flex-1 rounded-lg text-[13px] font-semibold transition disabled:opacity-45 ${
              on ? 'bg-accent text-on-accent' : 'text-fg-2'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
