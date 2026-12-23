import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  Camera,
  ChevronRight,
  Circle,
  Download,
  History,
  Layers,
  LayoutGrid,
  LoaderCircle,
  Mic,
  MicOff,
  PencilLine,
  Radio,
  Smartphone,
  Square,
  SwitchCamera,
  X,
} from "lucide-react";
import {
  APP_RELEASES_URL,
  isActive,
  supportsFacebook,
  supportsStudio,
  supportsVideoConfig,
  type NativeState,
  type ScorePadBox,
} from "./lib/bridge";
import { formatBitrate, formatDuration } from "./lib/format";
import { pruneImages } from "./lib/imageStore";
import { loadPicture, savePicture, type Picture } from "./lib/picture";
import {
  composeScene,
  loadItems,
  loadScenes,
  autoFitScoreboard,
  canvasOf,
  DEFAULT_COMMENTS,
  DEFAULT_SB_BOX,
  DEFAULT_SB_BOX_V,
  defaultBox,
  forShape,
  keepShape,
  loadFittedUrl,
  loadScoreboardBox,
  saveFittedUrl,
  saveScoreboardBox,
  type ScoreboardBox,
  saveItems,
  saveScenes,
  usedImageIds,
  type OverlayItem,
  type SavedScene,
  loadCommentsBox,
  saveCommentsBox,
  SAMPLE_COMMENTS,
  type CommentsBox,
  type ShownComment,
  type TextItem,
  BRAND_ID,
} from "./lib/scene";
import {
  effectiveQuality,
  loadSettings,
  qualityLabel,
  saveSettings,
  validateServerUrl,
  type Settings,
  type VideoQuality,
  PLATFORM_LABEL,
  serverFor,
} from "./lib/settings";
import { useThrottle } from "./lib/throttle";
import { fetchLatestRelease, isNewer, type LatestRelease } from "./lib/update";
import { isScoreboardOverlay, scorePadUrl, takeStartLink, type GoLink } from "./lib/link";
import { CHAT_SHOWN, mergeChat } from "./lib/chat";
import { CHAT_ID, chatLayer, itemLayer, layerAt, SCOREBOARD_ID, scoreboardLayer, type Layer } from "./lib/layers";
import { fitFrame, useScreen } from "./lib/useFrame";
import { FEATURES } from "./lib/features";
import { useNative, useNow } from "./lib/useNative";
import { MOMENT_LABEL, overlayToken, watchMatchEnd, watchMoments, watchTrial } from "./lib/moments";
import { supportsHighlights, supportsReplay, supportsScorePad, supportsShape, supportsYouTubeChat } from "./lib/bridge";
import { BrowserStage } from "./components/BrowserStage";
import { CameraPanel } from "./components/CameraPanel";
import { ExtrasPanel } from "./components/ExtrasPanel";
import { LayoutEditor } from "./components/LayoutEditor";
import { ScenesPanel } from "./components/ScenesPanel";
import { SettingsSheet } from "./components/SettingsSheet";
import { HOME, WidgetsPanel } from "./components/WidgetsPanel";
import { Dialog, RailButton, ToastView } from "./components/ui";

type PanelName = "widgets" | "camera" | "scenes" | "more";

const REPLAY_SECONDS = 12;

/** In `npm run dev` with ?mock=1 the fake phone also shows the browser preview, for testing. */
const isMock = () =>
  import.meta.env.DEV && document.documentElement.classList.contains("mock");

/** Shown over the video while a replay plays. */
const REPLAY_LABEL: TextItem = {
  id: "nx-replay-label", kind: "text", name: "Replay", visible: true,
  x: 43, y: 4, text: "REPLAY", size: 54, color: "#ffffff", bg: "live", bold: true,
};
/** Upright: under the NEXORA name, clear of the status at the top of the camera screen. */
const REPLAY_LABEL_V: TextItem = { ...REPLAY_LABEL, x: 38, y: 11 };

/** Free trial of NEXORA Scoreboard: the NEXORA name at the top right of the video (drawn by SceneCanvas). */
const BRAND: TextItem = { ...REPLAY_LABEL, id: BRAND_ID, name: "NEXORA", x: 74, text: "NEXORA LIVE" };

export default function App() {
  const { native, state, toast, setToast } = useNative();
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [items, setItems] = useState<OverlayItem[]>(loadItems);
  const [scenes, setScenes] = useState<SavedScene[]>(loadScenes);
  const [picture, setPicture] = useState<Picture>(loadPicture);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [panel, setPanel] = useState<PanelName | null>(null);
  /** what the Widgets panel shows: its list, or one widget */
  const [widgetView, setWidgetView] = useState(HOME);
  const [sbBox, setSbBox] = useState<ScoreboardBox>(() => loadScoreboardBox());
  const [sbBoxV, setSbBoxV] = useState<ScoreboardBox>(() => loadScoreboardBox(true));
  const [commentsBox, setCommentsBox] = useState<CommentsBox>(loadCommentsBox);
  // The id of what is being moved on the picture, or null.
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [needApp, setNeedApp] = useState(false);
  const [askRecord, setAskRecord] = useState(false);
  /** The match is over: the live ends at this time (see below). */
  const [endAt, setEndAt] = useState<number | null>(null);
  const [focusRing, setFocusRing] = useState<{
    x: number;
    y: number;
    id: number;
  } | null>(null);

  const studio = supportsStudio(native);
  const active = isActive(state.status);
  const live = state.status === "live";
  const recording = !!state.recording;
  const now = useNow(live || recording);

  // Upright or landscape video: the phone says which; a browser follows its window. Apps before 0.7.0 film landscape only.
  const screen = useScreen();
  const upright = screen.h > screen.w; // the screen, for the buttons
  const portrait =
    state.video?.portrait ??
    ((!native || isMock()) && (settings.shape === "auto" ? upright : settings.shape === "portrait"));
  const canvas = canvasOf(portrait);
  const frame = fitFrame(screen.w, screen.h, portrait);
  const box = portrait ? sbBoxV : sbBox;

  // Chat on the video: the real messages. Two examples only while nothing is live or recording
  // (so the box can be placed), never fake messages in a real video.
  const [chat, setChat] = useState<ShownComment[]>([]);
  const fbComments = state.facebook?.live ? state.facebook.comments : undefined;
  const ytComments = state.youtube?.messages;
  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- the order depends on what was there before
    setChat((prev) => mergeChat(prev, fbComments ?? [], ytComments ?? []));
  }, [fbComments, ytComments]);
  const commentsKey = JSON.stringify(
    chat.length || active || recording ? chat.slice(0, CHAT_SHOWN) : SAMPLE_COMMENTS,
  );
  // The YouTube chat is read while live or recording, and while its settings are open (to see that it works).
  const ytSource =
    commentsBox.visible && (active || recording || (panel === "widgets" && widgetView === CHAT_ID)) ? settings.youtubeChat : "";
  useEffect(() => {
    if (supportsYouTubeChat(native)) native!.setYouTubeChat!(ytSource);
  }, [native, ytSource]);
  useEffect(() => {
    if (supportsShape(native)) native!.setVideoShape!(settings.shape);
  }, [native, settings.shape]);

  // while a replay plays, viewers see a REPLAY label at the top left
  const replaying = state.videoSource === "replay";
  // the scoreboard is used on its free trial: the video carries the NEXORA name until a plan is bought
  const [trialOf, setTrialOf] = useState("");
  const linkToken = overlayToken(settings.overlayUrl);
  useEffect(
    () => (linkToken ? watchTrial(linkToken, (t) => setTrialOf(t ? linkToken : "")) : undefined),
    [linkToken],
  );
  const branded = !!linkToken && trialOf === linkToken;
  const shownItems = useMemo(() => items.map((i) => forShape(i, portrait)), [items, portrait]);
  const sceneItems = useMemo(
    () => [...(branded ? [BRAND] : []), ...shownItems, ...(replaying ? [portrait ? REPLAY_LABEL_V : REPLAY_LABEL] : [])],
    [shownItems, replaying, branded, portrait],
  );
  const scene = useMemo(
    () =>
      composeScene(settings.overlayUrl, settings.overlayVisible, sceneItems, box, {
        ...commentsBox,
        list: JSON.parse(commentsKey),
      }, portrait),
    [settings.overlayUrl, settings.overlayVisible, sceneItems, box, commentsBox, commentsKey, portrait],
  );

  // Tell the phone what to draw over the video, at start and whenever it changes.
  const sendScene = useThrottle((json: string) => native?.setScene?.(json), 70);
  useEffect(() => {
    if (!native) return;
    if (studio) sendScene(JSON.stringify(scene));
    else native.setOverlay(scene.scoreboard.url, scene.scoreboard.visible); // app 0.1/0.2: scoreboard only
  }, [native, studio, scene, sendScene]);

  // Picture filters.
  const sendPicture = useThrottle(
    (json: string) => native?.setPicture?.(json),
    70,
  );
  useEffect(() => {
    // an effect picked before effects were switched off is not applied
    if (studio) sendPicture(JSON.stringify(FEATURES.pictureEffects ? picture : { ...picture, effect: "none" }));
  }, [studio, picture, sendPicture]);

  // Tell the shell which video quality to use (apps before 0.7.1: only between streams; the shell ignores repeats).
  const eff = effectiveQuality(settings.quality);
  const changeLive = !!state.video?.changeLive;
  useEffect(() => {
    if (((!active && !recording) || changeLive) && supportsVideoConfig(native))
      native!.setVideoConfig!(eff.mode, eff.height, eff.fps);
  }, [native, active, recording, changeLive, eff.mode, eff.height, eff.fps]);

  // Remove stored pictures no layer or scene uses any more.
  useEffect(() => {
    const t = window.setTimeout(
      () => pruneImages(usedImageIds(items, scenes)).catch(() => {}),
      2000,
    );
    return () => window.clearTimeout(t);
  }, [items, scenes]);

  // Look for a newer phone app once per start.
  const [update, setUpdate] = useState<LatestRelease | null>(null);
  const [updateHidden, setUpdateHidden] = useState(false);
  useEffect(() => {
    if (!native || !state.appVersion) return;
    let cancelled = false;
    fetchLatestRelease().then((r) => {
      if (!cancelled && r && isNewer(r.version, state.appVersion)) setUpdate(r);
    });
    return () => {
      cancelled = true;
    };
  }, [native, state.appVersion]);

  const startUpdate = () => {
    if (!update) return;
    if (native?.installUpdate) {
      native.installUpdate(update.apkUrl);
      setUpdateHidden(true);
    } else {
      // App 0.1.0 has no in-app updater: this link opens in the phone's browser and downloads the APK.
      window.location.href = update.apkUrl;
    }
  };

  const updateSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };
  const patchSettings = (p: Partial<Settings>) => updateSettings({ ...settings, ...p });

  // ---- Score buttons on this camera phone: only when chosen in Widgets > Scoreboard (off by default) ----
  const [padOpen, setPadOpen] = useState(true);
  const dock = useRef<HTMLElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const padUrl = settings.scoreHere && supportsScorePad(native) ? scorePadUrl(settings.scorerLink) : "";
  // the buttons lie on top of this page, so they step aside while a panel or a question is open
  const covered = sheetOpen || !!panel || editing !== null || confirmStop || needApp || askRecord || (endAt != null && active);
  const padVisible = !!padUrl && padOpen && !covered;
  useEffect(() => {
    if (!supportsScorePad(native)) return;
    const send = () =>
      native!.setScorePad!(padUrl ? JSON.stringify({
        url: padUrl,
        visible: padVisible,
        ...(upright
          ? { left: 0, right: 0, bottom: Math.ceil(window.innerHeight - (rail.current?.getBoundingClientRect().top ?? window.innerHeight - 160) + 6) }
          : {
              left: Math.ceil((dock.current?.getBoundingClientRect().right ?? 84) + 6),
              right: Math.ceil(window.innerWidth - (rail.current?.getBoundingClientRect().left ?? window.innerWidth - 90) + 6),
              bottom: 0,
            }),
      } satisfies ScorePadBox) : "");
    send();
    window.addEventListener("resize", send);
    return () => window.removeEventListener("resize", send);
  }, [native, padUrl, padVisible, upright]);
  useEffect(() => {
    const on = (e: Event) => setPadOpen((e as CustomEvent<boolean>).detail);
    window.addEventListener("nexora-pad", on);
    return () => window.removeEventListener("nexora-pad", on);
  }, []);

  // "Go Live" in NEXORA Scoreboard: the match's overlay (and its title) is filled in, ready to go live
  useEffect(() => {
    const apply = (l: GoLink) => {
      if (!isScoreboardOverlay(l.overlay)) return;
      setSettings((cur) => {
        const s = { ...cur, overlayUrl: l.overlay, overlayVisible: true, liveTitle: l.title || cur.liveTitle,
          // chosen in NEXORA Scoreboard for this match: score on another phone (nothing on this screen), or here
          scoreHere: !!l.score, scorerLink: l.score ?? "" };
        saveSettings(s);
        return s;
      });
      setPadOpen(true);
      setPanel(null);
      setToast({ id: Date.now(), text: "Scoreboard added. Tap it on the picture to move or resize it.", level: "info" });
    };
    const first = takeStartLink();
    if (first) apply(first);
    const on = (e: Event) => apply((e as CustomEvent<GoLink>).detail);
    window.addEventListener("nexora-link", on);
    return () => window.removeEventListener("nexora-link", on);
  }, [setToast]);
  const updateItems = useCallback((next: OverlayItem[]) => {
    setItems(next);
    saveItems(next);
  }, []);
  /** Changes made while the video is upright keep the landscape places as they are. */
  const updateShown = (next: OverlayItem[]) =>
    updateItems(next.map((n) => keepShape(items.find((i) => i.id === n.id), n, portrait)));
  const updateSbBox = (b: ScoreboardBox, v = portrait) => {
    (v ? setSbBoxV : setSbBox)(b);
    saveScoreboardBox(b, v);
  };
  const updateChat = (c: CommentsBox) => {
    setCommentsBox(c);
    saveCommentsBox(c);
  };
  // Where the strip is inside the scoreboard page, once the app has measured this link.
  const bounds = state.scoreboardBounds;
  const strip = bounds && (!bounds.url || bounds.url === settings.overlayUrl) ? bounds : null;
  // "Reset" puts the scoreboard back here: its designed size and place (smaller only if too big).
  const sbHome = strip ? autoFitScoreboard(strip, canvas) : defaultBox(canvas);
  // A new scoreboard link starts at its own designed size and place, not where the last one was
  // moved to (the app may not be able to measure a strip that was pushed off the picture).
  useEffect(() => {
    const url = settings.overlayUrl;
    if (!url || loadFittedUrl() === url) return;
    saveFittedUrl(url);
    // eslint-disable-next-line react/set-state-in-effect -- the link can change from many places
    setSbBox(DEFAULT_SB_BOX);
    saveScoreboardBox(DEFAULT_SB_BOX);
    setSbBoxV(DEFAULT_SB_BOX_V);
    saveScoreboardBox(DEFAULT_SB_BOX_V, true);
  }, [settings.overlayUrl]);
  const updateScenes = (next: SavedScene[]) => {
    setScenes(next);
    saveScenes(next);
  };
  const updatePicture = (p: Picture) => {
    setPicture(p);
    savePicture(p);
  };

  const say = useCallback(
    (text: string, level: "info" | "error" = "info") =>
      setToast({ id: Date.now(), text, level }),
    [setToast],
  );

  // ---- Auto highlights: record while live and mark every wicket, boundary and milestone ----
  const [autoHighlights, setAutoHighlights] = useState(() => localStorage.getItem("nxl-highlights") === "1");
  const hlToken = linkToken;
  const hlOn = autoHighlights && supportsHighlights(native) && !!hlToken;
  const autoRecFor = useRef(0); // liveSince of the stream we started recording for
  useEffect(() => {
    if (!hlOn || !native) return;
    // once per live stream, so stopping the recording by hand is respected
    if (state.status === "live" && !recording && state.liveSince && autoRecFor.current !== state.liveSince) {
      autoRecFor.current = state.liveSince;
      native.startRecording!();
    }
    if (!active && recording && autoRecFor.current) {
      autoRecFor.current = 0;
      native.stopRecording!();
    }
  }, [hlOn, native, state.status, state.liveSince, recording, active]);
  useEffect(() => {
    if (!hlOn || !recording || !hlToken) return;
    return watchMoments(
      hlToken,
      (m) => {
        native!.markHighlight!(`${MOMENT_LABEL[m.kind]} ${m.over}`);
        say(`Highlight: ${MOMENT_LABEL[m.kind]} (${m.over})`);
      },
      (t) => say(t, "error"),
    );
  }, [hlOn, recording, hlToken, native, say]);

  // ---- End the live when the scorer ends the match: a minute's countdown with "Keep live" ----
  const [autoEnd, setAutoEnd] = useState(() => localStorage.getItem("nxl-autoend") !== "0");
  const endTick = useNow(endAt != null);
  useEffect(() => {
    if (!autoEnd || !hlToken || !active) return;
    return watchMatchEnd(hlToken, () => setEndAt(Date.now() + 60_000));
  }, [autoEnd, hlToken, active]);
  useEffect(() => {
    if (endAt == null) return;
    // eslint-disable-next-line react/set-state-in-effect -- the countdown ends here
    if (!active) return setEndAt(null);
    if (endTick >= endAt) {
      setEndAt(null);
      native?.stopStream();
      say("The match is over, so the live stream ended.");
    }
  }, [endAt, endTick, active, native, say]);

  const onGoLive = () => {
    if (!native) return setNeedApp(true);
    if (active) return setConfirmStop(true);
    const fb = state.facebook;
    if (
      settings.platform === "facebook" &&
      settings.liveMode === "facebook" &&
      supportsFacebook(native) &&
      fb?.available
    ) {
      if (fb.starting) return;
      if (!fb.connected) {
        say("Connect Facebook first.", "error");
        return setSheetOpen(true);
      }
      if (fb.targets.length === 0) {
        say("Choose a Facebook Page to go live on.", "error");
        return setSheetOpen(true);
      }
      return native.fbGoLive!(settings.liveTitle, "");
    }
    const server = serverFor(settings.platform, settings.serverUrl);
    const err = validateServerUrl(server);
    if (err) {
      say(err, "error");
      return setSheetOpen(true);
    }
    const where = PLATFORM_LABEL[settings.platform];
    if (!state.hasSavedKey) {
      say(`Add your ${where} stream key first.`, "error");
      return setSheetOpen(true);
    }
    if (settings.keyFor && settings.keyFor !== settings.platform) {
      say(`The saved key is for ${PLATFORM_LABEL[settings.keyFor]}. Add your ${where} stream key.`, "error");
      return setSheetOpen(true);
    }
    native.startStream(server);
  };

  const onRecord = () => {
    if (!native) return setNeedApp(true);
    if (!studio)
      return say(
        "Recording needs the new NEXORA Live app. Tap Update when it appears.",
        "error",
      );
    if (recording) native.stopRecording!();
    else native.startRecording!();
  };

  const applyScene = (s: SavedScene) => {
    updateItems(s.items);
    if (s.scoreboardBox) updateSbBox(s.scoreboardBox, false);
    if (s.scoreboardBoxV) updateSbBox(s.scoreboardBoxV, true);
    if (s.scoreboardVisible !== settings.overlayVisible) patchSettings({ overlayVisible: s.scoreboardVisible });
  };

  // ---- What can be moved with a finger, from the back of the picture to the front ----
  const canMove = !native || studio;
  const layers: Layer[] = [];
  if (canMove && scene.scoreboard.visible)
    layers.push(scoreboardLayer(box, strip, sbHome, canvas, updateSbBox, () => patchSettings({ overlayVisible: false })));
  if (canMove)
    for (const i of shownItems)
      if (i.visible)
        layers.push(itemLayer(i, canvas,
          (n) => updateShown(shownItems.map((x) => (x.id === n.id ? n : x))),
          () => updateItems(items.filter((x) => x.id !== i.id))));
  if (canMove && commentsBox.visible)
    layers.push(chatLayer(portrait ? commentsBox.v : commentsBox, portrait ? DEFAULT_COMMENTS.v : DEFAULT_COMMENTS, canvas,
      (p) => updateChat(portrait ? { ...commentsBox, v: p } : { ...commentsBox, ...p }),
      () => updateChat({ ...commentsBox, visible: false })));

  const openPanel = (p: PanelName) => setPanel(panel === p ? null : p);
  const openWidgets = (view: string) => {
    setWidgetView(view);
    setPanel("widgets");
  };
  const openSettings = () => {
    setPanel(null);
    setSheetOpen(true);
  };

  /** A tap on something drawn on the picture picks it up; anywhere else it focuses the camera. */
  const tapPicture = (e: React.MouseEvent) => {
    const at = layerAt(
      layers,
      ((e.clientX - frame.left) / frame.width) * 100,
      ((e.clientY - frame.top) / frame.height) * 100,
      { x: (12 / frame.width) * 100, y: (12 / frame.height) * 100 },
    );
    // a scoreboard that is not measured yet covers the whole picture: then only its lower part counts
    if (at && !(at.loose && e.clientY < frame.top + frame.height * 0.72)) return setEditing(at.id);
    if (!studio) return;
    native!.focusAt!(e.clientX / window.innerWidth, e.clientY / window.innerHeight);
    setFocusRing({ x: e.clientX, y: e.clientY, id: Date.now() });
  };

  const onReplay = () => {
    if (!native) return setNeedApp(true);
    if (replaying) return native.stopReplay?.();
    if (!supportsReplay(native)) return say("Replay needs the new NEXORA Live app. Tap Update when it appears.", "error");
    if (!recording) return setAskRecord(true);
    native.playReplay!(REPLAY_SECONDS);
  };

  const fbTarget = state.facebook?.targets.find((t) => t.id === state.facebook?.selectedId)?.name;
  const where = PLATFORM_LABEL[settings.platform];
  const destination = settings.platform === "facebook" && settings.liveMode === "facebook" && fbTarget ? fbTarget : where;
  const showPreview = !native || isMock();

  const liveButton = <GoLiveButton state={state} onClick={onGoLive} disabledLook={!native} />;
  const recordButton = (
    <RailButton label={recording ? "Stop recording" : "Record to phone"} danger={recording} onClick={onRecord}>
      {recording ? <Square size={16} fill="white" /> : <Circle size={20} className="text-live" fill="currentColor" />}
    </RailButton>
  );
  const replayButton = (
    <RailButton label={replaying ? "End replay" : `Replay the last ${REPLAY_SECONDS} seconds`} active={replaying} onClick={onReplay}>
      <History size={21} />
    </RailButton>
  );
  const flipButton = (
    <RailButton label="Switch camera" onClick={() => native?.switchCamera()} disabled={!native} small={upright}>
      <SwitchCamera size={20} />
    </RailButton>
  );
  const micButton = (
    <RailButton label={state.muted ? "Unmute mic" : "Mute mic"} danger={state.muted} onClick={() => native?.setMuted(!state.muted)} disabled={!native} small={upright}>
      {state.muted ? <MicOff size={20} /> : <Mic size={20} />}
    </RailButton>
  );

  return (
    <div className="relative h-full w-full overflow-hidden">
      {showPreview && <BrowserStage scene={scene} picture={picture} />}

      {/* tap the picture: pick up what is there, or focus the camera */}
      <div className="absolute inset-0" onClick={tapPicture} aria-hidden="true" />
      {focusRing && (
        <span
          key={focusRing.id}
          className="animate-focus pointer-events-none absolute size-16 rounded-full border-2 border-[#ffd54a]"
          style={{ left: focusRing.x, top: focusRing.y }}
          onAnimationEnd={() => setFocusRing(null)}
        />
      )}

      {editing === null && (
        <div className={`safe-pad pointer-events-none absolute inset-0 flex ${upright ? "flex-col" : ""}`}>
          <div className="flex min-h-0 flex-1 flex-col items-start gap-2">
            {/* what is happening and where it goes */}
            <header className="pointer-events-auto flex w-full items-center gap-2">
              <StatusPill state={state} now={now} />
              {recording && (
                <span className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-live/60 bg-black/55 px-2.5 text-xs font-bold text-white">
                  <BlinkDot now={now} className="bg-live" />
                  <span className="sr-only">Recording</span>
                  <span className="tabular font-semibold">{formatDuration(now - (state.recordingSince ?? now))}</span>
                </span>
              )}
              {!active && (
                <button type="button" onClick={openSettings} aria-label={`Live settings, goes to ${destination}`} className="glass flex h-9 min-w-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-fg">
                  <Radio size={14} className="shrink-0 text-accent-text" />
                  <span className="truncate">{destination}</span>
                  <ChevronRight size={14} className="-mr-1 shrink-0 text-muted" />
                </button>
              )}
              {live && (
                <button type="button" onClick={openSettings} aria-label="Video quality" className="glass tabular flex h-9 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs text-fg-2">
                  {state.video && <b className="font-semibold text-fg">{state.video.height}p</b>}
                  {formatBitrate(state.bitrateKbps)}
                </button>
              )}
            </header>

            {update && !updateHidden && !active && !recording && (
              <div className="pointer-events-auto glass flex max-w-sm items-center gap-2.5 rounded-xl py-2 pr-2 pl-3 text-xs text-fg">
                <Download size={16} className="shrink-0 text-accent-text" />
                <span className="flex-1">New app version <b>{update.version}</b> is ready.</span>
                <button type="button" className="btn btn-primary h-8 px-3 text-xs" onClick={startUpdate}>Update</button>
                <button type="button" aria-label="Later" className="px-1 text-muted" onClick={() => setUpdateHidden(true)}><X size={16} /></button>
              </div>
            )}
            {!native && (
              <div className="pointer-events-auto glass flex max-w-xs items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] text-fg-2">
                <Smartphone size={15} className="shrink-0 text-accent-text" />
                <span>
                  Browser preview. Go Live works in the{" "}
                  <a href="/download/" className="font-semibold text-accent-text underline">NEXORA Live Android app</a>.
                </span>
              </div>
            )}

            {/* features, apart from the camera controls */}
            {!upright && (
              <div className="flex min-h-0 flex-1 items-center">
                <Features dockRef={dock} open={panel} onOpen={openPanel} />
              </div>
            )}
          </div>

          {upright ? (
            <>
              {/* below the NEXORA name, which sits in the top right corner of the video */}
              <div className="pointer-events-auto absolute right-3 flex flex-col gap-2.5" style={{ top: Math.max(64, frame.top + frame.height * 0.085) }}>
                {flipButton}{micButton}
              </div>
              <div ref={rail} className="pointer-events-auto flex flex-col gap-2">
                <div className="flex items-center justify-center gap-8">{recordButton}{liveButton}{replayButton}</div>
                <Features dockRef={dock} open={panel} onOpen={openPanel} row />
              </div>
            </>
          ) : (
            <div ref={rail} className="pointer-events-auto flex flex-col items-center justify-center gap-2.5">
              {flipButton}{micButton}{liveButton}{recordButton}{replayButton}
            </div>
          )}
        </div>
      )}

      {padUrl && !padOpen && editing === null && (
        <button
          type="button"
          onClick={() => setPadOpen(true)}
          className="glass absolute left-1/2 flex h-11 -translate-x-1/2 items-center gap-2 rounded-full px-5 text-sm font-semibold text-fg"
          style={{ bottom: upright ? 176 : 12 }}
        >
          <PencilLine size={17} className="text-accent-text" /> Score
        </button>
      )}

      <WidgetsPanel
        open={panel === "widgets"}
        view={widgetView}
        onView={setWidgetView}
        onClose={() => setPanel(null)}
        native={native}
        state={state}
        canvas={canvas}
        settings={settings}
        onSettings={patchSettings}
        scoreboardBox={box}
        stripBounds={strip}
        scoreboardHome={sbHome}
        onScoreboardBox={updateSbBox}
        chat={commentsBox}
        onChat={updateChat}
        items={shownItems}
        onItems={updateShown}
        onMove={(id) => {
          setPanel(null);
          setEditing(id);
        }}
        onScenes={() => setPanel("scenes")}
        onOpenSettings={openSettings}
        say={say}
      />
      <CameraPanel
        open={panel === "camera"}
        onClose={() => setPanel(null)}
        native={native}
        state={state}
        picture={picture}
        onPicture={updatePicture}
        shape={settings.shape}
        onShape={(shape) => patchSettings({ shape })}
      />
      <ExtrasPanel
        open={panel === "more"}
        onClose={() => setPanel(null)}
        native={native}
        state={state}
        sources={`${where}${destination !== where ? ` · ${destination}` : ""} · ${qualityLabel(state.video ? ({ ...settings.quality, ...state.video } as VideoQuality) : eff)}`}
        autoEnd={{
          on: autoEnd,
          onChange: (v) => {
            setAutoEnd(v);
            localStorage.setItem("nxl-autoend", v ? "1" : "0");
          },
        }}
        highlights={{
          on: autoHighlights,
          linked: !!linkToken,
          marks: state.highlightMarks ?? 0,
          onChange: (v) => {
            setAutoHighlights(v);
            localStorage.setItem("nxl-highlights", v ? "1" : "0");
          },
        }}
        onOpenSettings={openSettings}
        onOpenScoreboard={() => openWidgets(SCOREBOARD_ID)}
      />
      <ScenesPanel
        open={panel === "scenes"}
        onClose={() => setPanel(null)}
        onBack={() => openWidgets(HOME)}
        scenes={scenes}
        scoreboardVisible={settings.overlayVisible}
        scoreboardBox={sbBox}
        scoreboardBoxV={sbBoxV}
        items={items}
        onApply={applyScene}
        onScenes={updateScenes}
      />

      {editing !== null && (
        <LayoutEditor frame={frame} layers={layers} selectedId={editing} onSelect={setEditing} onDone={() => setEditing(null)} />
      )}

      <SettingsSheet
        key={sheetOpen ? "open" : "closed"}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        settings={settings}
        onSave={updateSettings}
        native={native}
        state={state}
        busy={recording}
      />

      <Dialog
        open={confirmStop}
        title="Stop the live stream?"
        onClose={() => setConfirmStop(false)}
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmStop(false)}>Keep live</button>
            <button type="button" className="btn btn-danger" onClick={() => { setConfirmStop(false); native?.stopStream(); }}>Stop</button>
          </>
        }
      >
        Viewers will see the stream end.
      </Dialog>

      <Dialog
        open={askRecord}
        title="Replay needs a recording"
        onClose={() => setAskRecord(false)}
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setAskRecord(false)}>Not now</button>
            <button type="button" className="btn btn-primary" onClick={() => { setAskRecord(false); native?.startRecording?.(); }}>Start recording</button>
          </>
        }
      >
        A replay shows your viewers the last {REPLAY_SECONDS} seconds again. They come from the recording on this phone, so start
        recording before the match. Then tap Replay after a wicket or a six.
      </Dialog>

      <Dialog
        open={endAt != null && active}
        title="The match is over"
        onClose={() => setEndAt(null)}
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setEndAt(null)}>Keep live</button>
            <button type="button" className="btn btn-danger" onClick={() => { setEndAt(null); native?.stopStream(); }}>End now</button>
          </>
        }
      >
        The live stream ends in {Math.max(0, Math.ceil(((endAt ?? 0) - endTick) / 1000))} seconds.
      </Dialog>

      <Dialog
        open={needApp}
        title="Open the NEXORA Live app"
        onClose={() => setNeedApp(false)}
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setNeedApp(false)}>Close</button>
            <a className="btn btn-primary" href={APP_RELEASES_URL} target="_blank" rel="noreferrer">Get the app</a>
          </>
        }
      >
        A browser cannot send video to Facebook or YouTube, or record the camera. Install the NEXORA Live app on your Android
        phone and use it from there. You can still set up widgets and scenes here.
      </Dialog>

      <ToastView toast={toast} onDone={() => setToast(null)} top={padVisible || upright} />
    </div>
  );
}

const FEATURE_BUTTONS: { id: PanelName; label: string; icon: typeof Layers }[] = [
  { id: "widgets", label: "Widgets", icon: Layers },
  { id: "camera", label: "Camera", icon: Camera },
  { id: "more", label: "More", icon: LayoutGrid },
];

/** The three feature buttons, with their names: a column beside the picture, or a bar under it. */
function Features({ dockRef, open, onOpen, row }: { dockRef: Ref<HTMLElement>; open: PanelName | null; onOpen: (p: PanelName) => void; row?: boolean }) {
  return (
    <nav ref={dockRef} aria-label="Features" className={`pointer-events-auto glass flex gap-1 rounded-2xl p-1.5 ${row ? "w-full" : "flex-col"}`}>
      {FEATURE_BUTTONS.map(({ id, label, icon: Icon }) => {
        const on = open === id || (id === "widgets" && open === "scenes");
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            onClick={() => onOpen(id)}
            className={`flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition active:scale-95 ${row ? "flex-1" : "w-16"} ${on ? "bg-accent text-on-accent" : "text-fg"}`}
          >
            <Icon size={21} />
            {label}
          </button>
        );
      })}
    </nav>
  );
}

/** Blinks with the clock beside it. An endless CSS animation would redraw the whole screen 60+ times a second. */
function BlinkDot({ now, className }: { now: number; className: string }) {
  return <span className={`size-2 rounded-full ${className}`} style={{ opacity: Math.floor(now / 1000) % 2 ? 0.35 : 1 }} />;
}

function StatusPill({ state, now }: { state: NativeState; now: number }) {
  switch (state.status) {
    case "live":
      return (
        <span className="flex h-9 shrink-0 items-center gap-2 rounded-xl bg-live px-3 text-xs font-bold tracking-wider text-white">
          <BlinkDot now={now} className="bg-white" />
          LIVE
          <span className="tabular font-semibold">
            {formatDuration(now - state.liveSince)}
          </span>
        </span>
      );
    case "connecting":
      return <Pill tone="text-fg-2">Connecting…</Pill>;
    case "reconnecting":
      return <Pill tone="text-warning">Internet weak, reconnecting…</Pill>;
    case "error":
      return <Pill tone="text-danger">{state.message || "Stream error"}</Pill>;
    default:
      return <Pill tone="text-muted">OFFLINE</Pill>;
  }
}

function Pill({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span
      className={`glass flex h-9 max-w-[50vw] shrink-0 items-center rounded-xl px-3 text-xs font-semibold ${tone}`}
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

function GoLiveButton({
  state,
  onClick,
  disabledLook,
}: {
  state: NativeState;
  onClick: () => void;
  disabledLook: boolean;
}) {
  const active = isActive(state.status);
  const busy =
    state.status === "connecting" ||
    state.status === "reconnecting" ||
    !!state.facebook?.starting;
  const label = active ? "Stop live" : "Go live";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid size-[72px] shrink-0 place-items-center rounded-full border-4 transition active:scale-95 ${
        disabledLook
          ? "border-white/25 bg-live/45"
          : "border-white/85 bg-live shadow-[0_0_24px_rgb(255_59_81_/_0.45)]"
      }`}
    >
      {busy ? (
        <LoaderCircle size={28} className="animate-spin text-white" />
      ) : active ? (
        <Square size={22} fill="white" className="text-white" />
      ) : (
        <span className="text-[11px] font-extrabold tracking-wider text-white">
          LIVE
        </span>
      )}
    </button>
  );
}
