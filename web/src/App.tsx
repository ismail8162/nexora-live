import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Camera,
  Circle,
  Clapperboard,
  History,
  Download,
  Layers,
  LoaderCircle,
  Mic,
  MicOff,
  Palette,
  PanelBottom,
  Settings as SettingsIcon,
  Smartphone,
  Sparkles,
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
} from "./lib/bridge";
import { formatBitrate, formatDuration } from "./lib/format";
import { pruneImages } from "./lib/imageStore";
import { loadPicture, savePicture, type Picture } from "./lib/picture";
import {
  composeScene,
  loadItems,
  loadScenes,
  autoFitScoreboard,
  DEFAULT_SB_BOX,
  loadFittedUrl,
  loadScoreboardBox,
  saveFittedUrl,
  saveScoreboardBox,
  type ScoreboardBox,
  saveItems,
  saveScenes,
  sceneMatches,
  usedImageIds,
  type OverlayItem,
  type SavedScene,
  loadCommentsBox,
  saveCommentsBox,
  SAMPLE_COMMENTS,
  type CommentsBox,
  type TextItem,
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
import { isScoreboardOverlay, takeStartLink, type GoLink } from "./lib/link";
import { FEATURES } from "./lib/features";
import { useNative, useNow } from "./lib/useNative";
import { MOMENT_LABEL, overlayToken, watchMatchEnd, watchMoments } from "./lib/moments";
import { supportsHighlights, supportsReplay } from "./lib/bridge";
import { BrowserStage } from "./components/BrowserStage";
import { CameraPanel } from "./components/CameraPanel";
import { ExtrasPanel } from "./components/ExtrasPanel";
import { LayersPanel } from "./components/LayersPanel";
import { LayoutEditor } from "./components/LayoutEditor";
import { PicturePanel } from "./components/PicturePanel";
import { ScenesPanel } from "./components/ScenesPanel";
import { SettingsSheet } from "./components/SettingsSheet";
import { Dialog, RailButton, ToastView, Wordmark } from "./components/ui";

type PanelName = "camera" | "picture" | "layers" | "scenes" | "extras";

/** In `npm run dev` with ?mock=1 the fake phone also shows the browser preview, for testing. */
const isMock = () =>
  import.meta.env.DEV && document.documentElement.classList.contains("mock");

/** Shown over the video while a replay plays. */
const REPLAY_LABEL: TextItem = {
  id: "nx-replay-label", kind: "text", name: "Replay", visible: true,
  x: 3, y: 4, text: "REPLAY", size: 54, color: "#ffffff", bg: "live", bold: true,
};

export default function App() {
  const { native, state, toast, setToast } = useNative();
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [items, setItems] = useState<OverlayItem[]>(loadItems);
  const [scenes, setScenes] = useState<SavedScene[]>(loadScenes);
  const [picture, setPicture] = useState<Picture>(loadPicture);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [panel, setPanel] = useState<PanelName | null>(null);
  const [sbBox, setSbBox] = useState<ScoreboardBox>(loadScoreboardBox);
  const [commentsBox, setCommentsBox] = useState<CommentsBox>(loadCommentsBox);
  // The layout editor is open while this is not null; "" means nothing picked yet.
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [needApp, setNeedApp] = useState(false);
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

  // Comments in the video: the real ones while a Facebook-login live runs; two examples only while
  // nothing is live or recording (so the box can be placed), never fake comments in a real video.
  const fbComments = state.facebook?.live ? (state.facebook.comments ?? []) : null;
  const commentsKey = JSON.stringify(
    fbComments ?? (active || recording ? [] : SAMPLE_COMMENTS),
  );
  // while a replay plays, viewers see a REPLAY label at the top left
  const replaying = state.videoSource === "replay";
  const sceneItems = useMemo(
    () => (replaying ? [...items, REPLAY_LABEL] : items),
    [items, replaying],
  );
  const scene = useMemo(
    () =>
      composeScene(settings.overlayUrl, settings.overlayVisible, sceneItems, sbBox, {
        ...commentsBox,
        list: JSON.parse(commentsKey),
      }),
    [settings.overlayUrl, settings.overlayVisible, sceneItems, sbBox, commentsBox, commentsKey],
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

  // Tell the shell which video quality to use (only between streams; the shell ignores repeats).
  const eff = effectiveQuality(settings.quality);
  useEffect(() => {
    if (!active && !recording && supportsVideoConfig(native))
      native!.setVideoConfig!(eff.mode, eff.height, eff.fps);
  }, [native, active, recording, eff.mode, eff.height, eff.fps]);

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

  // "Go Live" in NEXORA Scoreboard: the match's overlay (and its title) is filled in, ready to go live
  useEffect(() => {
    const apply = (l: GoLink) => {
      if (!isScoreboardOverlay(l.overlay)) return;
      setSettings((cur) => {
        const s = { ...cur, overlayUrl: l.overlay, overlayVisible: true, liveTitle: l.title || cur.liveTitle };
        saveSettings(s);
        return s;
      });
      setToast({ id: Date.now(), text: "Scoreboard added. Choose where to go live, then tap LIVE.", level: "info" });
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
  const updateSbBox = (b: ScoreboardBox) => {
    setSbBox(b);
    saveScoreboardBox(b);
  };
  // Where the strip is inside the scoreboard page, once the app has measured this link.
  const bounds = state.scoreboardBounds;
  const strip = bounds && (!bounds.url || bounds.url === settings.overlayUrl) ? bounds : null;
  // "Reset" puts the scoreboard back here: its designed size and place (smaller only if too big).
  const sbHome = strip ? autoFitScoreboard(strip) : DEFAULT_SB_BOX;
  // A new scoreboard link starts at its own designed size and place, not where the last one was
  // moved to (the app may not be able to measure a strip that was pushed off the picture).
  useEffect(() => {
    const url = settings.overlayUrl;
    if (!url || loadFittedUrl() === url) return;
    saveFittedUrl(url);
    // eslint-disable-next-line react/set-state-in-effect -- the link can change from many places
    setSbBox(DEFAULT_SB_BOX);
    saveScoreboardBox(DEFAULT_SB_BOX);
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
  const hlToken = overlayToken(settings.overlayUrl);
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
  const [endAt, setEndAt] = useState<number | null>(null);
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

  const toggleScoreboard = () => {
    if (!settings.overlayUrl) {
      say("Add the scoreboard overlay link in settings.");
      return setSheetOpen(true);
    }
    updateSettings({ ...settings, overlayVisible: !settings.overlayVisible });
  };

  const applyScene = (s: SavedScene) => {
    updateItems(s.items);
    if (s.scoreboardBox) updateSbBox(s.scoreboardBox);
    if (s.scoreboardVisible !== settings.overlayVisible)
      updateSettings({ ...settings, overlayVisible: s.scoreboardVisible });
  };

  const openPanel = (p: PanelName) => setPanel(panel === p ? null : p);

  const tapToFocus = (e: React.MouseEvent) => {
    if (!studio) return;
    const x = e.clientX / window.innerWidth;
    const y = e.clientY / window.innerHeight;
    native!.focusAt!(x, y);
    setFocusRing({ x: e.clientX, y: e.clientY, id: Date.now() });
  };

  const activeScene = scenes.find((s) =>
    sceneMatches(s, settings.overlayVisible, items, sbBox),
  );
  const showPreview = !native || isMock();

  return (
    <div className="relative h-full w-full overflow-hidden">
      {showPreview && <BrowserStage scene={scene} picture={picture} />}

      {/* tap the picture to focus (phone app only) */}
      {studio && (
        <div
          className="absolute inset-0"
          onClick={tapToFocus}
          aria-hidden="true"
        />
      )}
      {focusRing && (
        <span
          key={focusRing.id}
          className="animate-focus pointer-events-none absolute size-16 rounded-full border-2 border-[#ffd54a]"
          style={{ left: focusRing.x, top: focusRing.y }}
          onAnimationEnd={() => setFocusRing(null)}
        />
      )}

      <div className="safe-pad pointer-events-none absolute inset-0 flex">
        {/* left: brand + status, studio dock */}
        <div className="flex flex-1 flex-col items-start gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <div className="glass rounded-xl px-2.5 py-2">
              <Wordmark />
            </div>
            <StatusPill state={state} now={now} />
            {recording && (
              <span className="flex items-center gap-1.5 rounded-lg border border-live/60 bg-black/55 px-2.5 py-1.5 text-xs font-bold text-white">
                <span className="animate-live size-2 rounded-full bg-live" />
                REC{" "}
                <span className="tabular font-semibold">
                  {formatDuration(now - (state.recordingSince ?? now))}
                </span>
              </span>
            )}
            {live && (
              <span className="glass tabular rounded-lg px-2.5 py-1.5 text-xs text-fg-2">
                {formatBitrate(state.bitrateKbps)}
              </span>
            )}
            {(!native || state.video) && (
              <span className="glass rounded-lg px-2.5 py-1.5 text-xs text-fg-2">
                {qualityLabel(
                  state.video
                    ? ({ ...settings.quality, ...state.video } as VideoQuality)
                    : eff,
                )}
              </span>
            )}
            {activeScene && (
              <span className="glass flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-accent-text">
                <Clapperboard size={13} /> {activeScene.name}
              </span>
            )}
            {state.muted && (
              <span className="flex items-center gap-1 rounded-lg bg-danger-soft px-2.5 py-1.5 text-xs font-medium text-danger">
                <MicOff size={13} /> Muted
              </span>
            )}
          </div>

          {update && !updateHidden && !active && !recording && (
            <div className="pointer-events-auto glass flex max-w-sm items-center gap-2.5 rounded-xl py-2 pr-2 pl-3 text-xs text-fg">
              <Download size={16} className="shrink-0 text-accent-text" />
              <span className="flex-1">
                New app version <b>{update.version}</b> is ready.
              </span>
              <button
                type="button"
                className="btn btn-primary h-8 px-3 text-xs"
                onClick={startUpdate}
              >
                Update
              </button>
              <button
                type="button"
                aria-label="Later"
                className="px-1 text-muted"
                onClick={() => setUpdateHidden(true)}
              >
                <X size={16} />
              </button>
            </div>
          )}

          {!native && (
            <div className="pointer-events-auto glass flex max-w-xs items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] text-fg-2">
              <Smartphone size={15} className="shrink-0 text-accent-text" />
              <span>
                Browser preview. Go Live works in the{" "}
                <a href="/download/" className="font-semibold text-accent-text underline">
                  NEXORA Live Android app
                </a>
                .
              </span>
            </div>
          )}

          <nav
            aria-label="Studio"
            className="pointer-events-auto flex flex-1 flex-col justify-center gap-2"
          >
            <DockButton
              label="Camera"
              on={panel === "camera"}
              onClick={() => openPanel("camera")}
            >
              <Camera size={19} />
            </DockButton>
            <DockButton
              label="Picture"
              on={panel === "picture"}
              onClick={() => openPanel("picture")}
            >
              <Palette size={19} />
            </DockButton>
            <DockButton
              label="Overlays"
              on={panel === "layers"}
              onClick={() => openPanel("layers")}
            >
              <Layers size={19} />
            </DockButton>
            <DockButton
              label="Scenes"
              on={panel === "scenes"}
              onClick={() => openPanel("scenes")}
            >
              <Clapperboard size={19} />
            </DockButton>
            <DockButton
              label={FEATURES.music || FEATURES.screenCast ? "Extras: screen, music, comments" : "Extras: highlights, comments"}
              on={panel === "extras"}
              onClick={() => openPanel("extras")}
            >
              <Sparkles size={19} />
            </DockButton>
            <DockButton
              label={
                settings.overlayVisible && settings.overlayUrl
                  ? "Hide scoreboard"
                  : "Show scoreboard"
              }
              on={!!settings.overlayUrl && settings.overlayVisible}
              onClick={toggleScoreboard}
            >
              <PanelBottom size={19} />
            </DockButton>
          </nav>
        </div>

        {/* right: control rail */}
        <div className="pointer-events-auto flex flex-col items-center justify-center gap-3">
          <RailButton label="Settings" onClick={() => setSheetOpen(true)}>
            <SettingsIcon size={20} />
          </RailButton>
          <RailButton
            label={recording ? "Stop recording" : "Record to phone"}
            danger={recording}
            onClick={onRecord}
            disabled={!native}
          >
            {recording ? (
              <Square size={16} fill="white" />
            ) : (
              <Circle size={20} className="text-live" fill="currentColor" />
            )}
          </RailButton>

          {supportsReplay(native) && (
            <RailButton
              label={replaying ? "End replay" : "Replay last 12 seconds"}
              active={replaying}
              onClick={() => {
                if (replaying) return native!.stopReplay?.();
                if (!recording) return say("Turn on Record or Auto highlights first: replays come from the recording.", "error");
                native!.playReplay!(12);
              }}
            >
              <History size={20} />
            </RailButton>
          )}

          <GoLiveButton
            state={state}
            onClick={onGoLive}
            disabledLook={!native}
          />

          <RailButton
            label="Switch camera"
            onClick={() => native?.switchCamera()}
            disabled={!native}
          >
            <SwitchCamera size={20} />
          </RailButton>
          <RailButton
            label={state.muted ? "Unmute mic" : "Mute mic"}
            danger={state.muted}
            onClick={() => native?.setMuted(!state.muted)}
            disabled={!native}
          >
            {state.muted ? <MicOff size={20} /> : <Mic size={20} />}
          </RailButton>
        </div>
      </div>

      <CameraPanel
        open={panel === "camera"}
        onClose={() => setPanel(null)}
        native={native}
        state={state}
      />
      <PicturePanel
        open={panel === "picture"}
        onClose={() => setPanel(null)}
        native={native}
        picture={picture}
        onChange={updatePicture}
      />
      <LayersPanel
        open={panel === "layers"}
        onClose={() => setPanel(null)}
        native={native}
        overlayUrl={settings.overlayUrl}
        scoreboardVisible={settings.overlayVisible}
        onScoreboardVisible={(v) =>
          updateSettings({ ...settings, overlayVisible: v })
        }
        items={items}
        onItems={updateItems}
        scoreboardBox={sbBox}
        stripBounds={strip}
        scoreboardHome={sbHome}
        onScoreboardBox={updateSbBox}
        onMove={(id) => {
          setPanel(null);
          setEditing(id);
        }}
        onOpenSettings={() => {
          setPanel(null);
          setSheetOpen(true);
        }}
        say={say}
      />
      <ExtrasPanel
        open={panel === "extras"}
        onClose={() => setPanel(null)}
        native={native}
        state={state}
        comments={commentsBox}
        autoEnd={{
          on: autoEnd,
          onChange: (v) => {
            setAutoEnd(v);
            localStorage.setItem("nxl-autoend", v ? "1" : "0");
          },
        }}
        highlights={{
          on: autoHighlights,
          linked: !!hlToken,
          marks: state.highlightMarks ?? 0,
          onChange: (v) => {
            setAutoHighlights(v);
            localStorage.setItem("nxl-highlights", v ? "1" : "0");
          },
        }}
        onComments={(b) => {
          setCommentsBox(b);
          saveCommentsBox(b);
        }}
        onOpenSettings={() => {
          setPanel(null);
          setSheetOpen(true);
        }}
      />
      <ScenesPanel
        open={panel === "scenes"}
        onClose={() => setPanel(null)}
        scenes={scenes}
        scoreboardVisible={settings.overlayVisible}
        scoreboardBox={sbBox}
        items={items}
        onApply={applyScene}
        onScenes={updateScenes}
      />

      {editing !== null && (
        <LayoutEditor
          items={items}
          scoreboard={scene.scoreboard.visible ? sbBox : null}
          stripBounds={strip}
          scoreboardHome={sbHome}
          onScoreboard={updateSbBox}
          selectedId={editing}
          onSelect={setEditing}
          onChange={(item) =>
            updateItems(items.map((i) => (i.id === item.id ? item : i)))
          }
          onDelete={(id) => {
            updateItems(items.filter((i) => i.id !== id));
            setEditing("");
          }}
          onDone={() => {
            setEditing(null);
            setPanel("layers");
          }}
        />
      )}

      <SettingsSheet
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
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setConfirmStop(false)}
            >
              Keep live
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setConfirmStop(false);
                native?.stopStream();
              }}
            >
              Stop
            </button>
          </>
        }
      >
        Viewers will see the stream end.
      </Dialog>

      <Dialog
        open={endAt != null && active}
        title="The match is over"
        onClose={() => setEndAt(null)}
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setEndAt(null)}>
              Keep live
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setEndAt(null);
                native?.stopStream();
              }}
            >
              End now
            </button>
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
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setNeedApp(false)}
            >
              Close
            </button>
            <a
              className="btn btn-primary"
              href={APP_RELEASES_URL}
              target="_blank"
              rel="noreferrer"
            >
              Get the app
            </a>
          </>
        }
      >
        A browser cannot send video to Facebook or record the camera. Install
        the NEXORA Live app on your Android phone and use it from there. You can
        still set up overlays and scenes here.
      </Dialog>

      <ToastView toast={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function DockButton({
  label,
  on,
  onClick,
  children,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <RailButton label={label} active={on} onClick={onClick} small>
      {children}
    </RailButton>
  );
}

function StatusPill({ state, now }: { state: NativeState; now: number }) {
  switch (state.status) {
    case "live":
      return (
        <span className="flex items-center gap-2 rounded-lg bg-live px-2.5 py-1.5 text-xs font-bold tracking-wider text-white">
          <span className="animate-live size-2 rounded-full bg-white" />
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
      className={`glass max-w-[50vw] truncate rounded-lg px-2.5 py-1.5 text-xs font-semibold ${tone}`}
    >
      {children}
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
      className={`my-1 grid size-[72px] place-items-center rounded-full border-4 transition active:scale-95 ${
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
