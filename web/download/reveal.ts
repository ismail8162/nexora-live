// Parts of a public page come up softly when they are scrolled into view. What is on the screen already stays as it
// is, and without this script (or with "reduce motion") everything is simply visible. Styles: [data-rv] in page.css.
// The same file stands in NEXORA-SCOREBOARD/src/lib/reveal.ts.
const shown = (el: Element) => { const s = getComputedStyle(el); return s.borderTopWidth !== '0px' || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent') }

/** The parts of a section that come up one by one: its lines, and every card of a grid. */
function parts(el: Element): HTMLElement[] {
  const kids = [...el.children] as HTMLElement[]
  if (kids.length === 1 && !shown(kids[0]) && kids[0].children.length) return parts(kids[0])
  return kids.flatMap((k) => (getComputedStyle(k).display === 'grid' && k.children.length > 1 && !shown(k) ? ([...k.children] as HTMLElement[]) : [k]))
}

export function revealOnScroll(root: HTMLElement): () => void {
  // the pages for search engines are written by a browser of our own: nothing may be hidden in them
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches || /PrerenderBot/.test(navigator.userAgent)) return () => {}
  const seen = new WeakSet<Element>(), waiting = new Set<HTMLElement>()
  const io = new IntersectionObserver((entries) => {
    const nth = new Map<Element | null, number>()
    for (const e of entries) {
      const el = e.target as HTMLElement
      // also what a jump to #plans has skipped
      if (!e.isIntersecting && e.boundingClientRect.top > 0) continue
      io.unobserve(el); waiting.delete(el)
      const n = nth.get(el.parentElement) ?? 0
      nth.set(el.parentElement, n + 1)
      el.style.setProperty('--rv', `${Math.min(n, 4) * 80}ms`)
      el.dataset.rv = 'in'
      const done = (ev: AnimationEvent) => { if (ev.target !== el) return; el.removeEventListener('animationend', done); delete el.dataset.rv; el.style.removeProperty('--rv') }
      el.addEventListener('animationend', done)
    }
  }, { rootMargin: '0px 0px -48px 0px' })
  const look = () => {
    const found = [...[...root.querySelectorAll('section')].filter((s) => !s.closest('[data-hero], .card')).flatMap(parts), ...root.querySelectorAll<HTMLElement>('.card')]
    for (const el of found) {
      if (seen.has(el)) continue
      seen.add(el)
      if (el.parentElement?.closest('[data-rv]') || el.getBoundingClientRect().top < innerHeight) continue
      el.dataset.rv = 'wait'; waiting.add(el); io.observe(el)
    }
  }
  look()
  // lists that arrive from the internet a moment later
  let due = 0
  const mo = new MutationObserver(() => { if (!due) due = requestAnimationFrame(() => { due = 0; look() }) })
  mo.observe(root, { childList: true, subtree: true })
  return () => { mo.disconnect(); io.disconnect(); cancelAnimationFrame(due); waiting.forEach((el) => { delete el.dataset.rv }) }
}
