import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown, ArrowUp, Check, ChevronRight, Clapperboard, ExternalLink, Eye, EyeOff, Image as ImageIcon, ImagePlus, MessageSquareText,
  Move, PanelBottom, PencilLine, QrCode, RotateCcw, Smartphone, Trash2, Type, Unplug,
} from 'lucide-react'
import {
  isActive, supportsFacebook, supportsQr, supportsScorePad, supportsStudio, supportsYouTubeChat, type NativeState, type NexoraNative,
  type StripBounds,
} from '../lib/bridge'
import { prepareImage, putImage } from '../lib/imageStore'
import { CHAT_ID, itemName, SCOREBOARD_ID } from '../lib/layers'
import { itemSize } from '../lib/layout'
import { CONNECT_URL, isScoreboardOverlay, isScorerLink, youtubeSource } from '../lib/link'
import {
  fitInside, IMAGE_W_MAX, IMAGE_W_MIN, MAX_ITEMS, MAX_TEXT, newImageItem, newTextItem, placeAt, scaleScoreboard, SB_SCALE_MAX, SB_SCALE_MIN,
  SPOTS, TEXT_BGS, TEXT_COLORS, TEXT_SIZE_MAX, TEXT_SIZE_MIN, type Canvas, type CommentsBox, type OverlayItem, type ScoreboardBox, type Spot,
} from '../lib/scene'
import { validateOverlayUrl, type Settings } from '../lib/settings'
import { Chip, NeedsUpdate, Panel, Section, Slider } from './Panel'
import { Segmented, Switch } from './ui'

/** What can be opened inside the panel: the list, one widget, or one logo/text (its id). */
export const HOME = 'home'

export interface WidgetsProps {
  open: boolean
  view: string
  onView: (v: string) => void
  onClose: () => void
  native: NexoraNative | null
  state: NativeState
  canvas: Canvas
  settings: Settings
  onSettings: (patch: Partial<Settings>) => void
  scoreboardBox: ScoreboardBox
  stripBounds: StripBounds | null
  scoreboardHome: ScoreboardBox
  onScoreboardBox: (b: ScoreboardBox) => void
  chat: CommentsBox
  onChat: (c: CommentsBox) => void
  items: OverlayItem[]
  onItems: (items: OverlayItem[]) => void
  onMove: (id: string) => void
  onScenes: () => void
  onOpenSettings: () => void
  say: (text: string, level?: 'info' | 'error') => void
}

/** Everything that can be put on the video: scoreboard, live chat, logos and text. */
export function WidgetsPanel(p: WidgetsProps) {
  const item = p.items.find((i) => i.id === p.view)
  const view = p.view === SCOREBOARD_ID || p.view === CHAT_ID || item ? p.view : HOME
  const title = view === SCOREBOARD_ID ? 'Scoreboard' : view === CHAT_ID ? 'Live chat' : item ? (item.kind === 'text' ? 'Text' : 'Logo or image') : 'Widgets'
  return (
    <Panel open={p.open} title={title} onClose={p.onClose} onBack={view === HOME ? undefined : () => p.onView(HOME)}>
      {view === SCOREBOARD_ID ? <ScoreboardWidget {...p} /> : view === CHAT_ID ? <ChatWidget {...p} /> : item ? <ItemEditor key={item.id} item={item} {...p} /> : <Home {...p} />}
    </Panel>
  )
}

function Tile({ icon, tint, name, by, on, onClick, disabled }: { icon: ReactNode; tint: string; name: string; by: string; on?: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="relative flex flex-col items-start gap-2.5 rounded-2xl border border-line bg-surface-2 p-3 text-left transition active:scale-[0.98] disabled:opacity-45">
      <span className="grid size-10 place-items-center rounded-xl text-white" style={{ background: tint }}>{icon}</span>
      <span className="min-w-0 max-w-full">
        <span className="block truncate text-[14px] font-semibold">{name}</span>
        <span className="line-clamp-2 text-[11.5px] leading-tight text-muted">{by}</span>
      </span>
      {on && <span className="absolute top-3 right-3 rounded-full bg-success/20 px-2 py-0.5 text-[10px] font-bold text-success">ON</span>}
    </button>
  )
}

function Home(p: WidgetsProps) {
  const { items, settings, chat, native } = p
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const full = items.length >= MAX_ITEMS
  const old = !!native && !supportsStudio(native)

  const addText = () => {
    const item = newTextItem(items.filter((i) => i.kind === 'text').length)
    p.onItems([...items, item])
    p.onView(item.id)
  }
  const addImage = async (f: File | undefined) => {
    if (!f) return
    setBusy(true)
    try {
      const { blob, aspect, name } = await prepareImage(f)
      const item = newImageItem(await putImage(blob), aspect, name, p.canvas)
      p.onItems([...items, item])
      p.onView(item.id)
    } catch (e) {
      p.say(e instanceof Error ? e.message : 'Could not add this picture.', 'error')
    } finally {
      setBusy(false)
      if (file.current) file.current.value = ''
    }
  }

  const rows: { id: string; name: string; icon: ReactNode; visible: boolean; toggle: () => void; remove?: () => void }[] = [
    ...[...items].reverse().map((i) => ({
      id: i.id, name: itemName(i), icon: i.kind === 'image' ? <ImageIcon size={16} /> : <Type size={16} />, visible: i.visible,
      toggle: () => p.onItems(items.map((x) => (x.id === i.id ? { ...x, visible: !x.visible } : x))),
      remove: () => p.onItems(items.filter((x) => x.id !== i.id)),
    })),
    ...(chat.visible ? [{ id: CHAT_ID, name: 'Live chat', icon: <MessageSquareText size={16} />, visible: true, toggle: () => p.onChat({ ...chat, visible: false }) }] : []),
    ...(settings.overlayUrl ? [{ id: SCOREBOARD_ID, name: 'Scoreboard', icon: <PanelBottom size={16} />, visible: settings.overlayVisible,
      toggle: () => p.onSettings({ overlayVisible: !settings.overlayVisible }) }] : []),
  ]

  return (
    <>
      {old && <NeedsUpdate what="Chat, logos and text" />}
      <Section title="Add to your video">
        <div className="grid grid-cols-2 gap-2">
          <Tile icon={<PanelBottom size={20} />} tint="linear-gradient(135deg,#8b74ff,#5b3df0)" name="Scoreboard" by="via NEXORA Scoreboard"
            on={!!settings.overlayUrl && settings.overlayVisible} onClick={() => p.onView(SCOREBOARD_ID)} />
          <Tile icon={<MessageSquareText size={20} />} tint="linear-gradient(135deg,#1f8fff,#0b5fd6)" name="Live chat" by="Facebook and YouTube"
            on={chat.visible} onClick={() => p.onView(CHAT_ID)} disabled={old} />
          <Tile icon={<ImagePlus size={20} />} tint="linear-gradient(135deg,#1fb978,#0c8a57)" name={busy ? 'Adding…' : 'Logo or image'} by="From this phone"
            onClick={() => file.current?.click()} disabled={old || full || busy} />
          <Tile icon={<Type size={20} />} tint="linear-gradient(135deg,#f0a93b,#d9771b)" name="Text" by="Title, sponsor, names" onClick={addText} disabled={old || full} />
        </div>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => addImage(e.target.files?.[0])} />
      </Section>

      {rows.length > 0 && (
        <Section title="On your video">
          <ul className="space-y-1.5">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center rounded-xl bg-surface-2 pr-1">
                <button type="button" onClick={() => p.onView(r.id)} className="flex min-w-0 flex-1 items-center gap-2.5 py-3 pl-3 text-left">
                  <span className="text-fg-2">{r.icon}</span>
                  <span className={`truncate text-sm ${r.visible ? '' : 'text-muted'}`}>{r.name}</span>
                </button>
                {confirm === r.id ? (
                  <button type="button" className="btn btn-danger mr-1 h-8 px-2.5 text-xs" onClick={r.remove} onBlur={() => setConfirm('')} autoFocus>Delete?</button>
                ) : (
                  <>
                    {r.visible && <IconBtn label={`Move ${r.name}`} onClick={() => p.onMove(r.id)}><Move size={17} /></IconBtn>}
                    <IconBtn label={r.visible ? `Hide ${r.name}` : `Show ${r.name}`} onClick={r.toggle}>{r.visible ? <Eye size={17} /> : <EyeOff size={17} />}</IconBtn>
                    {r.remove && <IconBtn label={`Delete ${r.name}`} onClick={() => setConfirm(r.id)}><Trash2 size={16} className="text-danger" /></IconBtn>}
                  </>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">You can also tap any of them on the picture to move or resize it.</p>
        </Section>
      )}

      <button type="button" onClick={p.onScenes} className="flex w-full items-center gap-3 rounded-xl bg-surface-2 px-3 py-3 text-left">
        <Clapperboard size={18} className="text-fg-2" />
        <span className="min-w-0 flex-1"><span className="block text-sm">Scenes</span><span className="block text-xs text-muted">Save this setup, switch with one tap</span></span>
        <ChevronRight size={17} className="text-muted" />
      </button>
    </>
  )
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-10 shrink-0 place-items-center rounded-lg text-fg-2 active:bg-white/10">{children}</button>
}

function Row({ icon, label, hint, children }: { icon: ReactNode; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5">
      <span className="shrink-0 text-fg-2">{icon}</span>
      <span className="min-w-0 flex-1"><span className="block text-sm">{label}</span>{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
      {children}
    </div>
  )
}

// ------------------------------------------------------------------ scoreboard

/** A small picture of the scoreboard strip, so people see what they get before connecting. */
function StripPicture() {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-[radial-gradient(ellipse_at_30%_0%,#2f5a3d_0%,#15241a_55%,#0a0f0b_100%)]" style={{ aspectRatio: '16 / 6' }} aria-hidden="true">
      <div className="absolute inset-x-3 bottom-3 flex items-stretch overflow-hidden rounded-lg border border-white/15 bg-[#0d0d11] text-white">
        <span className="grid place-items-center bg-accent px-2.5 font-display text-[13px] font-bold text-on-accent">LLC</span>
        <span className="flex items-baseline gap-1.5 px-2.5 py-1.5"><b className="font-display text-[17px]">142/3</b><span className="text-[10.5px] text-white/65">16.2 ov</span></span>
        <span className="min-w-0 flex-1 self-center truncate text-[10.5px] text-white/85">B. Ahmed 54* · A. Raza 23</span>
        <span className="flex items-center gap-1 pr-2">{['1', '4', '6'].map((b) => <span key={b} className={`grid size-4 place-items-center rounded-full text-[9px] font-bold ${b === '6' ? 'bg-accent text-on-accent' : b === '4' ? 'bg-white text-black' : 'bg-white/20'}`}>{b}</span>)}</span>
      </div>
    </div>
  )
}

function ScoreboardWidget(p: WidgetsProps) {
  const { settings: s, native, state, scoreboardBox: box, scoreboardHome: home, stripBounds: strip } = p
  const connected = !!s.overlayUrl
  const [paste, setPaste] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const busy = isActive(state.status) || !!state.recording

  const take = (raw: string) => {
    const text = raw.trim()
    if (isScorerLink(text)) {
      setErr('')
      p.onSettings({ scoreHere: true, scorerLink: text })
      return true
    }
    if (!text || validateOverlayUrl(text)) {
      setErr('This is not an overlay link. In NEXORA Scoreboard open the match, then Stream & share.')
      return false
    }
    setErr('')
    setPaste(null)
    p.onSettings({ overlayUrl: text, overlayVisible: true })
    return true
  }
  const takeRef = useRef(take)
  useEffect(() => { takeRef.current = take })
  // a QR code scanned on the phone: the match's overlay link, or its scorer link
  useEffect(() => {
    const on = (e: Event) => takeRef.current(String((e as CustomEvent<string>).detail ?? ''))
    window.addEventListener('nexora-qr', on)
    return () => window.removeEventListener('nexora-qr', on)
  }, [])

  const others = (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className="btn btn-ghost h-10 text-[13px]" disabled={!supportsQr(native) || busy} onClick={() => native!.scanQr!()}><QrCode size={16} /> Scan QR</button>
      <button type="button" className="btn btn-ghost h-10 text-[13px]" onClick={() => { setErr(''); setPaste(paste === null ? '' : null) }}><PencilLine size={16} /> Paste link</button>
    </div>
  )
  const pasteBox = (
    <>
      {paste !== null && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); take(paste) }}>
          <input className="input h-10 min-w-0 flex-1 font-mono text-[12px]" autoFocus aria-label="Overlay link" placeholder="https://…/overlay/…" value={paste} onChange={(e) => setPaste(e.target.value)} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <button className="btn btn-primary h-10 px-3.5 text-[13px]">Add</button>
        </form>
      )}
      {err && <p className="text-xs text-danger">{err}</p>}
    </>
  )

  if (!connected)
    return (
      <>
        <StripPicture />
        <div>
          <h3 className="text-lg font-semibold">Live cricket scoreboard</h3>
          <p className="mt-0.5 text-xs text-muted">via NEXORA Scoreboard</p>
        </div>
        <a href={CONNECT_URL} target={native ? undefined : '_blank'} rel="noreferrer" className="btn btn-primary w-full"><ExternalLink size={16} /> Connect NEXORA Scoreboard</a>
        <p className="text-center text-xs text-muted">Sign in, pick your match and you come back here with the score on your video. 3 days free.</p>
        <ul className="space-y-2 text-[13px] text-fg-2">
          {['The score on your video, updated after every ball', '10 broadcast designs, with boundary and wicket screens', 'Score on this phone, or send a link to your scorer'].map((t) => (
            <li key={t} className="flex gap-2"><Check size={16} className="mt-px shrink-0 text-success" />{t}</li>
          ))}
        </ul>
        <Section title="Already have a link?">{others}{pasteBox}</Section>
      </>
    )

  return (
    <>
      <Row icon={<PanelBottom size={18} />} label="Show on the video" hint={isScoreboardOverlay(s.overlayUrl) ? 'Connected to NEXORA Scoreboard' : 'Connected to a web overlay'}>
        <Switch checked={s.overlayVisible} onChange={(v) => p.onSettings({ overlayVisible: v })} label="Show scoreboard" />
      </Row>
      {state.overlayStatus === 'error' && s.overlayVisible && <p className="rounded-lg bg-warning-soft p-3 text-xs text-warning">The scoreboard page did not open. Check the internet; it tries again by itself.</p>}

      {s.overlayVisible && (
        <Section title="Size and place">
          <Slider label="Size" value={Math.round(box.scale * 100)} min={SB_SCALE_MIN * 100} max={SB_SCALE_MAX * 100} format={(v) => `${v}%`}
            onChange={(v) => p.onScoreboardBox(scaleScoreboard(box, v / 100, strip ? { x: strip.x + strip.w / 2, y: strip.y + strip.h / 2 } : undefined, p.canvas))} />
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost h-10 flex-1 text-[13px]" disabled={!!native && !supportsStudio(native)} onClick={() => p.onMove(SCOREBOARD_ID)}><Move size={16} /> Move on the picture</button>
            <button type="button" className="btn btn-ghost h-10 px-3 text-[13px]" onClick={() => p.onScoreboardBox(home)}><RotateCcw size={15} /> Reset</button>
          </div>
        </Section>
      )}

      <Section title="Who writes the score?">
        <Segmented label="Who writes the score?" value={s.scoreHere ? 'here' : 'other'}
          options={[{ value: 'other', label: 'Another phone' }, { value: 'here', label: 'This phone' }]} onChange={(v) => p.onSettings({ scoreHere: v === 'here' })} />
        {!s.scoreHere ? (
          <p className="text-xs text-muted">No score buttons on this screen. The score comes from the other phone by itself.</p>
        ) : native && !supportsScorePad(native) ? (
          <NeedsUpdate what="Scoring on this phone" />
        ) : (
          <>
            <ScorerLinkField key={s.scorerLink} link={s.scorerLink} onSave={(scorerLink) => p.onSettings({ scorerLink })} />
            <p className="text-xs text-muted">Small score buttons appear on this camera screen. Only you see them, not your viewers.</p>
          </>
        )}
      </Section>

      <Section title="Match">
        <a href={CONNECT_URL} target={native ? undefined : '_blank'} rel="noreferrer" className="btn btn-ghost h-10 w-full text-[13px]"><ExternalLink size={16} /> Choose another match</a>
        {others}{pasteBox}
        <button type="button" className="btn btn-ghost h-10 w-full text-[13px] text-danger" onClick={() => p.onSettings({ overlayUrl: '', scoreHere: false, scorerLink: '' })}><Unplug size={16} /> Disconnect</button>
      </Section>
    </>
  )
}

function ScorerLinkField({ link, onSave }: { link: string; onSave: (l: string) => void }) {
  const [v, setV] = useState(link)
  const ok = isScorerLink(v)
  if (link && isScorerLink(link))
    return (
      <Row icon={<Smartphone size={18} />} label="Score buttons are ready">
        <button type="button" className="text-xs font-semibold text-accent-text" onClick={() => onSave('')}>Change</button>
      </Row>
    )
  return (
    <>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(v.trim()) }}>
        <input className="input h-10 min-w-0 flex-1 font-mono text-[12px]" aria-label="Scorer link" aria-invalid={!!v && !ok} placeholder="https://…/score/…" value={v} onChange={(e) => setV(e.target.value)} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <button className="btn btn-primary h-10 px-3.5 text-[13px]" disabled={!ok}>Add</button>
      </form>
      <p className="text-xs text-warning">Needs the match&apos;s scorer link. Tap “Choose another match” below and pick “This phone”: it comes by itself. Or paste it from Stream &amp; share → Let someone else score.</p>
    </>
  )
}

// ------------------------------------------------------------------ live chat

function ChatWidget(p: WidgetsProps) {
  const { chat, native, state, settings: s } = p
  const fb = state.facebook
  const yt = state.youtube
  const fbReady = !!fb?.connected && s.platform === 'facebook' && s.liveMode === 'facebook'
  const latest = [...(fb?.live ? (fb.comments ?? []) : []), ...(yt?.messages ?? [])]
  return (
    <>
      <Row icon={<MessageSquareText size={18} />} label="Show chat on the video" hint="Your viewers' newest messages">
        <Switch label="Show chat on the video" checked={chat.visible} onChange={(v) => p.onChat({ ...chat, visible: v })} />
      </Row>
      {chat.visible && (
        <button type="button" className="btn btn-ghost h-10 w-full text-[13px]" onClick={() => p.onMove(CHAT_ID)}><Move size={16} /> Move or resize on the picture</button>
      )}

      <Section title="YouTube">
        {native && !supportsYouTubeChat(native) ? <NeedsUpdate what="YouTube chat" /> : (
          <YouTubeField key={s.youtubeChat} value={s.youtubeChat} status={yt?.status ?? 'off'} chatOn={chat.visible} onSave={(youtubeChat) => {
            p.onSettings({ youtubeChat })
            if (youtubeChat && !chat.visible) p.onChat({ ...chat, visible: true })
          }} />
        )}
      </Section>

      <Section title="Facebook">
        {fb?.commentsDenied ? (
          <p className="rounded-lg bg-warning-soft p-3 text-xs text-warning">Facebook did not allow reading comments. In Settings disconnect Facebook, connect again and allow every permission.</p>
        ) : fbReady ? (
          <p className="flex items-center gap-2 text-[13px] text-success"><Check size={16} /> Ready. Comments appear by themselves when you go live.</p>
        ) : (
          <>
            <p className="text-xs text-muted">Comments appear by themselves when you go live with <b>Facebook login</b>. Facebook does not give them to a stream key.</p>
            {(!native || supportsFacebook(native)) && <button type="button" className="btn btn-ghost h-10 w-full text-[13px]" onClick={p.onOpenSettings}>Open Facebook login</button>}
          </>
        )}
      </Section>

      {latest.length > 0 ? (
        <Section title="Newest messages">
          <ul className="space-y-1.5 rounded-xl bg-surface-2 p-3 text-xs">
            {latest.map((m) => <li key={m.id} className="truncate"><b className="text-accent-text">{m.name} </b>{m.message}</li>)}
          </ul>
        </Section>
      ) : chat.visible && !isActive(state.status) && !state.recording && (
        <p className="text-xs text-muted">Two example messages show where the chat goes. They disappear when you go live or record.</p>
      )}
    </>
  )
}

function YouTubeField({ value, status, chatOn, onSave }: { value: string; status: NonNullable<NativeState['youtube']>['status']; chatOn: boolean; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  const clean = youtubeSource(v)
  if (value)
    return (
      <>
        <Row icon={<Check size={18} className="text-success" />} label={value.replace('https://www.youtube.com/', '')}
          hint={!chatOn ? 'Switch the chat on to show it' : { off: 'Starts when you go live', finding: 'Looking for your live video…', waiting: 'Connected, no messages yet', on: 'Chat is running', error: 'Could not open the chat, trying again' }[status]}>
          <button type="button" className="text-xs font-semibold text-accent-text" onClick={() => onSave('')}>Change</button>
        </Row>
      </>
    )
  return (
    <>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (clean) onSave(clean) }}>
        <input className="input h-10 min-w-0 flex-1 text-[13px]" aria-label="YouTube channel or live link" aria-invalid={v.length > 4 && !clean} placeholder="@yourchannel or live link" value={v} onChange={(e) => setV(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <button className="btn btn-primary h-10 px-3.5 text-[13px]" disabled={!clean}>Add</button>
      </form>
      <p className="text-xs text-muted">Write your channel name once, for example @mychannel. For an unlisted live, paste its link.</p>
    </>
  )
}

// ------------------------------------------------------------------ logo / text

function ItemEditor({ item, ...p }: WidgetsProps & { item: OverlayItem }) {
  const [confirm, setConfirm] = useState(false)
  const set = (i: OverlayItem) => p.onItems(p.items.map((x) => (x.id === i.id ? i : x)))
  const at = p.items.indexOf(item)
  const shift = (dir: 1 | -1) => {
    const next = [...p.items]
    ;[next[at], next[at + dir]] = [next[at + dir], next[at]]
    p.onItems(next)
  }
  return (
    <>
      {item.kind === 'text' && (
        <input className="input" value={item.text} maxLength={MAX_TEXT} aria-label="Text" placeholder="Type the text" onChange={(e) => set({ ...item, text: e.target.value })} />
      )}
      <Row icon={<Eye size={18} />} label="Show on the video"><Switch checked={item.visible} onChange={(visible) => set({ ...item, visible })} label="Show on the video" /></Row>
      <button type="button" className="btn btn-ghost h-10 w-full text-[13px]" disabled={!item.visible} onClick={() => p.onMove(item.id)}><Move size={16} /> Move or resize on the picture</button>
      {item.kind === 'text' ? (
        <>
          <Slider label="Size" value={item.size} min={TEXT_SIZE_MIN} max={TEXT_SIZE_MAX} onChange={(size) => set({ ...item, size })} />
          <Section title="Colour">
            <div className="flex flex-wrap gap-1.5">
              {TEXT_COLORS.map((c) => (
                <button key={c} type="button" aria-label={`Text colour ${c}`} aria-pressed={item.color === c} onClick={() => set({ ...item, color: c })}
                  className={`size-8 rounded-full border-2 ${item.color === c ? 'border-accent' : 'border-line-strong'}`} style={{ background: c }} />
              ))}
            </div>
          </Section>
          <Section title="Background">
            <div className="flex flex-wrap gap-1.5">{TEXT_BGS.map((b) => <Chip key={b.value} on={item.bg === b.value} onClick={() => set({ ...item, bg: b.value })}>{b.label}</Chip>)}</div>
          </Section>
          <Row icon={<Type size={18} />} label="Bold"><Switch checked={item.bold} onChange={(bold) => set({ ...item, bold })} label="Bold text" /></Row>
        </>
      ) : (
        <>
          <Slider label="Size" value={Math.round(item.w)} min={IMAGE_W_MIN} max={IMAGE_W_MAX} format={(v) => `${v}%`} onChange={(w) => set(fitInside({ ...item, w }, p.canvas))} />
          <Slider label="See-through" value={Math.round((1 - item.opacity) * 100)} min={0} max={90} step={5} format={(v) => `${v}%`} onChange={(v) => set({ ...item, opacity: 1 - v / 100 })} />
        </>
      )}
      <Section title="Place">
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-black/40 p-1" style={{ aspectRatio: `${p.canvas.w} / ${p.canvas.h}`, width: p.canvas.w > p.canvas.h ? 150 : 90 }}>
          {SPOTS.map((s) => (
            <button key={s} type="button" aria-label={SPOT_LABEL[s]} title={SPOT_LABEL[s]} onClick={() => set(placeAt(item, s, itemSize(item, p.canvas)))} className="grid place-items-center rounded bg-surface-3 active:bg-accent">
              <span className="size-1.5 rounded-full bg-fg-2" />
            </button>
          ))}
        </div>
      </Section>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost h-10 flex-1 px-2 text-xs" disabled={at >= p.items.length - 1} onClick={() => shift(1)}><ArrowUp size={14} /> Forward</button>
        <button type="button" className="btn btn-ghost h-10 flex-1 px-2 text-xs" disabled={at <= 0} onClick={() => shift(-1)}><ArrowDown size={14} /> Back</button>
        <button type="button" className={`btn h-10 flex-1 px-2 text-xs ${confirm ? 'btn-danger' : 'btn-ghost text-danger'}`}
          onClick={() => { if (!confirm) return setConfirm(true); p.onItems(p.items.filter((x) => x.id !== item.id)); p.onView(HOME) }}>
          <Trash2 size={14} /> {confirm ? 'Delete?' : 'Delete'}
        </button>
      </div>
    </>
  )
}

const SPOT_LABEL: Record<Spot, string> = {
  tl: 'Top left', tc: 'Top centre', tr: 'Top right', cl: 'Middle left', c: 'Centre', cr: 'Middle right', bl: 'Bottom left', bc: 'Bottom centre', br: 'Bottom right',
}
