import {
  DEFAULT_STATE,
  type CameraControlsState,
  type FacebookState,
  type NativeState,
  type NexoraNative,
  type ScorePadBox,
} from "./bridge";

/**
 * Fake Android shell for testing the UI on a computer.
 * Only in `npm run dev`, and only with ?mock=1 in the address. Never in the published build.
 */
export function installMockIfRequested(): void {
  if (!import.meta.env.DEV) return;
  if (!new URLSearchParams(location.search).has("mock")) return;
  if (window.NexoraNative) return;

  // An old version number, so the "new app version" banner can be tested against the real GitHub release.
  let state: NativeState = {
    ...DEFAULT_STATE,
    appVersion: "0.0.1",
    video: { mode: "auto", height: 720, fps: 30, targetKbps: 3000, changeLive: true },
    recording: false,
    recordingSince: 0,
    cameraControls: {
      zoom: 1,
      zoomMin: 1,
      zoomMax: 8,
      torch: false,
      torchAvailable: true,
      autoFocus: true,
      exposure: 0,
      stabilization: false,
    },
    facebook: {
      available: true,
      connected: false,
      userName: "",
      working: false,
      starting: false,
      selectedId: "",
      targets: [],
      live: false,
      comments: [],
      commentsDenied: false,
    },
    videoSource: "camera",
    music: { tracks: [], playingId: "", volume: 40, loop: true },
  };
  let timer = 0;
  let commentTimer = 0;
  let songs = 0;
  let ytTimer = 0;
  const FAKE_COMMENTS = [
    ["Bilal", "Great bowling!"],
    ["Ayesha", "Score please?"],
    ["Hamza", "Six!!! 🔥"],
    ["Zara", "Hello from Karachi"],
    ["Usman", "Keep it up team"],
  ];

  const emit = () =>
    window.nexoraEvent?.(JSON.stringify({ type: "state", state }));
  const toast = (text: string) =>
    window.nexoraEvent?.(JSON.stringify({ type: "toast", text }));
  const set = (patch: Partial<NativeState>) => {
    state = { ...state, ...patch };
    emit();
  };
  const fb = (patch: Partial<FacebookState>) =>
    set({ facebook: { ...state.facebook!, ...patch } });
  const cam = (patch: Partial<CameraControlsState>) =>
    set({ cameraControls: { ...state.cameraControls!, ...patch } });

  const mock: NexoraNative = {
    getState: () => JSON.stringify(state),
    startStream(serverUrl) {
      console.info("[mock] startStream", serverUrl);
      set({ status: "connecting", message: "" });
      window.setTimeout(() => {
        set({ status: "live", liveSince: Date.now(), bitrateKbps: 2500 });
        timer = window.setInterval(
          () => set({ bitrateKbps: 2200 + Math.round(Math.random() * 600) }),
          2000,
        );
      }, 1500);
    },
    stopStream() {
      window.clearInterval(timer);
      window.clearInterval(commentTimer);
      set({ status: "idle", liveSince: 0, bitrateKbps: 0 });
      fb({ live: false, comments: [] });
    },
    switchCamera() {
      const front = state.camera === "back";
      set({ camera: front ? "front" : "back" });
      cam({
        zoom: 1,
        zoomMax: front ? 4 : 8,
        torch: false,
        torchAvailable: !front,
      });
    },
    setMuted: (muted) => set({ muted }),
    setOverlay(url, visible) {
      console.info("[mock] setOverlay", url, visible);
      set({ overlayStatus: url && visible ? "ok" : "none" });
    },
    saveStreamKey(key) {
      console.info("[mock] saveStreamKey (length only)", key.length);
      set({ hasSavedKey: true });
      toast("Stream key saved on this phone.");
    },
    clearStreamKey: () => set({ hasSavedKey: false }),
    setVideoConfig(mode, height, fps) {
      const same =
        state.video &&
        state.video.mode === mode &&
        state.video.height === height &&
        state.video.fps === fps;
      if (same) return;
      console.info("[mock] setVideoConfig", mode, height, fps);
      set({
        video: {
          mode: mode as "auto" | "manual",
          height,
          fps,
          targetKbps: mode === "auto" ? 3000 : 0,
          changeLive: true,
        },
      });
    },
    installUpdate(url) {
      console.info("[mock] installUpdate", url);
      toast("Downloading update…");
    },
    setScene(json) {
      const s = JSON.parse(json);
      console.info(
        "[mock] setScene",
        s.items.length,
        "items, scoreboard",
        s.scoreboard.visible,
      );
      set({
        // a strip along the bottom, like a typical scoreboard design
        scoreboardBounds: s.scoreboard.visible
          ? { x: 0.04, y: 0.86, w: 0.92, h: 0.12, url: s.scoreboard.url }
          : null,
        overlayStatus:
          s.scoreboard.visible ||
          s.items.some((i: { visible: boolean }) => i.visible)
            ? "ok"
            : "none",
      });
    },
    setPicture: (json) => console.info("[mock] setPicture", json),
    setZoom: (level) =>
      cam({
        zoom: Math.min(state.cameraControls!.zoomMax, Math.max(1, level)),
      }),
    setTorch(on) {
      if (on && !state.cameraControls!.torchAvailable)
        return toast("This camera has no light.");
      cam({ torch: on });
    },
    setAutoFocus: (on) => cam({ autoFocus: on }),
    focusAt(x, y) {
      console.info("[mock] focusAt", x.toFixed(2), y.toFixed(2));
      cam({ autoFocus: true });
    },
    setExposure: (value) => cam({ exposure: value }),
    setStabilization: (on) => cam({ stabilization: on }),
    startRecording() {
      set({ recording: true, recordingSince: Date.now() });
      toast("Recording started.");
    },
    stopRecording() {
      set({ recording: false, recordingSince: 0 });
      toast("Recording saved: Gallery › Movies › NEXORA Live");
    },
    fbConnect() {
      fb({ working: true });
      window.setTimeout(() => {
        fb({
          working: false,
          connected: true,
          userName: "Test User",
          selectedId: "1001",
          targets: [
            { id: "1001", name: "NEXORA Cricket", kind: "page" },
            { id: "1002", name: "City Sports Club", kind: "page" },
          ],
        });
        toast("Facebook connected.");
      }, 1200);
    },
    fbRefresh: () => toast("Pages reloaded."),
    fbDisconnect() {
      fb({ connected: false, userName: "", selectedId: "", targets: [] });
      toast("Facebook disconnected from this phone.");
    },
    fbSelect: (id) => fb({ selectedId: id }),
    fbGoLive(title) {
      console.info("[mock] fbGoLive", title);
      fb({ starting: true });
      window.setTimeout(() => {
        fb({ starting: false, live: true, comments: [] });
        mock.startStream("rtmps://live-api-s.facebook.com:443/rtmp");
        let n = 0;
        commentTimer = window.setInterval(() => {
          const [name, message] = FAKE_COMMENTS[n % FAKE_COMMENTS.length];
          n++;
          fb({
            comments: [
              { id: "c" + n, name, message },
              ...(state.facebook!.comments ?? []),
            ].slice(0, 6),
          });
        }, 3000);
      }, 1000);
    },
  };

  const music = (patch: Partial<NonNullable<NativeState["music"]>>) =>
    set({ music: { ...state.music!, ...patch } });
  Object.assign(mock, {
    startScreenCast() {
      set({ videoSource: "screen" });
      toast("Screen cast is on. Go live, then open the app you want to show.");
    },
    stopScreenCast: () => set({ videoSource: "camera" }),
    pickMusic() {
      songs++;
      music({ tracks: [...state.music!.tracks, { id: "t" + songs, name: "My song " + songs }] });
    },
    playMusic: (id: string) => music({ playingId: id }),
    stopMusic: () => music({ playingId: "" }),
    removeMusic: (id: string) =>
      music({
        tracks: state.music!.tracks.filter((t) => t.id !== id),
        playingId: state.music!.playingId === id ? "" : state.music!.playingId,
      }),
    setMusicVolume: (v: number) => music({ volume: v }),
    setMusicLoop: (on: boolean) => music({ loop: on }),
    setVideoShape: (shape: string) => console.info("[mock] setVideoShape", shape),
    playReplay() {
      set({ videoSource: "replay" });
      window.setTimeout(() => set({ videoSource: "camera" }), 5000);
    },
    stopReplay: () => set({ videoSource: "camera" }),
    markHighlight: (label: string) => console.info("[mock] markHighlight", label),
    setYouTubeChat(source: string) {
      window.clearInterval(ytTimer);
      set({ youtube: { status: source ? "finding" : "off", messages: [] } });
      if (!source) return;
      let n = 0;
      ytTimer = window.setInterval(() => {
        const [name, message] = FAKE_COMMENTS[(n + 2) % FAKE_COMMENTS.length];
        n++;
        set({ youtube: { status: "on", messages: [{ id: "m" + n, name, message }, ...state.youtube!.messages].slice(0, 6) } });
      }, 2500);
    },
    // the real app shows this in a window of its own; here it is a frame on top of the page
    setScorePad(json: string) {
      const old = document.getElementById("mock-pad") as HTMLIFrameElement | null;
      if (!json) return old?.remove();
      const b = JSON.parse(json) as ScorePadBox;
      const f = old ?? document.body.appendChild(Object.assign(document.createElement("iframe"), { id: "mock-pad" }));
      if (f.dataset.url !== b.url) { f.dataset.url = b.url; f.src = b.url; }
      f.style.cssText = `position:fixed;z-index:60;bottom:${b.bottom}px;left:${b.left}px;width:calc(100% - ${b.left + b.right}px);height:104px;border:0;color-scheme:dark;display:${b.visible ? "block" : "none"}`;
    },
  } satisfies Partial<NexoraNative>);

  window.NexoraNative = mock;
  document.documentElement.classList.add("native", "mock");
}
