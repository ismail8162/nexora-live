// The page works without this file: it only adds the newest version, the moving phone picture and the hint after a tap.
import hero from './img/hero.mp4'
import heroSmall from './img/hero-s.mp4'
import { revealOnScroll } from './reveal'

revealOnScroll(document.body)

const RELEASE = 'https://api.github.com/repos/ismail8162/nexora-live/releases/latest'
const buttons = document.querySelectorAll<HTMLAnchorElement>('a.apk')

type Release = { tag_name?: string; assets?: { name: string; size: number; browser_download_url: string }[] }
fetch(RELEASE)
  .then((r) => (r.ok ? (r.json() as Promise<Release>) : null))
  .then((rel) => {
    const apk = rel?.assets?.find((a) => /\.apk$/i.test(a.name))
    if (!apk) return
    buttons.forEach((b) => (b.href = apk.browser_download_url))
    const ver = document.getElementById('ver')
    if (ver && rel?.tag_name) ver.textContent = `Version ${rel.tag_name.replace(/^v/, '')} · ${(apk.size / 1048576).toFixed(1)} MB`
  })
  .catch(() => {}) // offline or too many requests: the links in the page already download the app

const toast = document.getElementById('toast')
let hide = 0
buttons.forEach((b) => b.addEventListener('click', () => {
  toast?.classList.add('on')
  window.clearTimeout(hide)
  hide = window.setTimeout(() => toast?.classList.remove('on'), 12000)
}))
toast?.querySelector('button')?.addEventListener('click', () => toast.classList.remove('on'))

// the phone at the top comes alive after the page is there: SIX, WICKET, FOUR. Without video the picture stays.
function play() {
  const show = document.getElementById('show')
  if (!show || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const v = document.createElement('video')
  v.muted = v.loop = v.playsInline = v.autoplay = true
  v.src = show.clientWidth * window.devicePixelRatio > 900 ? hero : heroSmall
  v.addEventListener('playing', () => v.classList.add('on'), { once: true })
  show.append(v)
  v.play().catch(() => {}) // a phone in battery saving does not play it
}
if (document.readyState === 'complete') play()
else window.addEventListener('load', play)
