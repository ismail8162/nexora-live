// The page works without this file: it only adds the newest version, the moving phone picture and the hint after a tap.
import s2 from './img/live-2-s.webp'
import l2 from './img/live-2.webp'
import s3 from './img/live-3-s.webp'
import l3 from './img/live-3.webp'
import s4 from './img/live-4-s.webp'
import l4 from './img/live-4.webp'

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

// the phone at the top: ball, SIX, FOUR, partnership. The other pictures load after the page.
const sets: Record<string, string> = { 2: `${s2} 760w, ${l2} 1338w`, 3: `${s3} 760w, ${l3} 1338w`, 4: `${s4} 760w, ${l4} 1338w` }
const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
function play() {
  const show = document.getElementById('show')
  if (!show || still) return
  const pics = [...show.querySelectorAll('img')]
  pics.forEach((p) => { if (p.dataset.n) p.srcset = sets[p.dataset.n] })
  let i = 0
  window.setInterval(() => {
    const next = (i + 1) % pics.length
    if (document.hidden || !pics[next].complete || !pics[next].naturalWidth) return
    pics[i].classList.remove('on'); pics[next].classList.add('on'); i = next
  }, 2600)
}
if (document.readyState === 'complete') play()
else window.addEventListener('load', play)
