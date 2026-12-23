/**
 * Contract between this web app and the NEXORA Live Android shell.
 *
 * The shell injects `window.NexoraNative` (a @JavascriptInterface, only on our own
 * Firebase domain) and pushes updates by calling `window.nexoraEvent(json)`.
 * Arguments are plain strings/booleans because that is all the Android bridge carries.
 *
 * The stream key goes ONE way: web -> phone (saveStreamKey). The phone stores it
 * encrypted and never hands it back; JS only learns `hasSavedKey`.
 */

export type StreamStatus =
  "idle" | "connecting" | "live" | "reconnecting" | "error";
export type CameraFacing = "back" | "front";
export type OverlayStatus = "none" | "loading" | "ok" | "error";

export interface NativeState {
  status: StreamStatus;
  muted: boolean;
  camera: CameraFacing;
  /** Current upload bitrate in kbps (0 when not live). */
  bitrateKbps: number;
  /** Epoch ms when the stream went live, 0 when not live. */
  liveSince: number;
  hasSavedKey: boolean;
  overlayStatus: OverlayStatus;
  /**
   * Where the scoreboard's visible strip is inside its page (fractions 0-1 of the page), measured
   * by the app from the picture it draws; null while unknown or before app 0.3.3.
   */
  scoreboardBounds?: StripBounds | null;
  /** Last error or info text from the shell, '' when none. */
  message: string;
  /** Shell version, e.g. "0.1.0". */
  appVersion: string;
  /** Video settings the phone is actually using (missing on app 0.1.0). */
  video?: {
    mode: "auto" | "manual";
    height: number;
    fps: number;
    /** Target video bitrate in kbps (in auto mode, the current adapted value). */
    targetKbps: number;
    /** App 0.7.0+: the video is upright (9:16). */
    portrait?: boolean;
    /** App 0.7.1+: quality can also be changed while live or recording. */
    changeLive?: boolean;
  };
  /** Added in app 0.3.0: recording to the phone's Gallery. */
  recording?: boolean;
  /** Epoch ms when recording started, 0 when not recording. */
  recordingSince?: number;
  /** Added in app 0.3.0. */
  cameraControls?: CameraControlsState;
  /** Added in app 0.3.2: Facebook login and one-tap Go Live (no stream key). */
  facebook?: FacebookState;
  /** Added in app 0.3.1: what the video shows, the camera or the phone screen. */
  videoSource?: "camera" | "screen" | "replay";
  /** Added in app 0.3.1: background music saved on the phone. */
  music?: MusicState;
  /** Added in app 0.5.0: highlights marked in the recording running now. */
  highlightMarks?: number;
  /** Added in app 0.7.0: the user's YouTube live chat (public messages, newest first). */
  youtube?: YouTubeChatState;
}

export interface YouTubeChatState {
  /** off: not asked for. finding: looking for the channel's live video. waiting: chat open, nothing written yet. */
  status: "off" | "finding" | "waiting" | "on" | "error";
  messages: FbComment[];
}

export interface MusicState {
  tracks: { id: string; name: string }[];
  /** The song playing now, "" when none. */
  playingId: string;
  /** 0-100. */
  volume: number;
  loop: boolean;
}

/** A comment on the Facebook live video (public text, newest first). */
export interface FbComment {
  id: string;
  name: string;
  message: string;
}

/** What the phone tells the page about the Facebook login. Tokens never reach the page. */
export interface FacebookState {
  /** False when this app version was built without Facebook login. */
  available: boolean;
  connected: boolean;
  userName: string;
  /** Logging in or loading Pages. */
  working: boolean;
  /** Go Live pressed, waiting for Facebook to create the live video. */
  starting: boolean;
  selectedId: string;
  targets: FacebookTarget[];
  /** App 0.4.0+: a live video made with Facebook login is running. */
  live?: boolean;
  /** App 0.4.0+: latest comments on that live video, newest first. */
  comments?: FbComment[];
  /** App 0.4.0+: Facebook refused to give the comments (log in again to allow it). */
  commentsDenied?: boolean;
}

export interface FacebookTarget {
  id: string;
  name: string;
  kind: "page" | "profile";
}

export interface CameraControlsState {
  zoom: number;
  zoomMin: number;
  zoomMax: number;
  torch: boolean;
  torchAvailable: boolean;
  autoFocus: boolean;
  /** -100..100, 0 = automatic. */
  exposure: number;
  stabilization: boolean;
}

export interface StripBounds {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The scoreboard link it was measured for (app 0.3.4+). */
  url?: string;
}

export interface NexoraNative {
  getState(): string;
  startStream(serverUrl: string): void;
  stopStream(): void;
  switchCamera(): void;
  setMuted(muted: boolean): void;
  setOverlay(url: string, visible: boolean): void;
  saveStreamKey(key: string): void;
  clearStreamKey(): void;
  /** Added in app 0.2.0. Only applied while not streaming. */
  setVideoConfig?(mode: string, height: number, fps: number): void;
  /** Added in app 0.2.0. Downloads the APK (GitHub release of this project only) and opens the installer. */
  installUpdate?(apkUrl: string): void;

  // ---- Added in app 0.3.0 ----
  /** The whole overlay: scoreboard link + logos, images and text (JSON of ComposedScene). */
  setScene?(json: string): void;
  /** Picture adjustments (JSON of Picture). */
  setPicture?(json: string): void;
  setZoom?(level: number): void;
  setTorch?(on: boolean): void;
  setAutoFocus?(on: boolean): void;
  /** Focus on a point; x and y are 0..1 across the screen. */
  focusAt?(x: number, y: number): void;
  setExposure?(value: number): void;
  setStabilization?(on: boolean): void;
  startRecording?(): void;
  stopRecording?(): void;

  // ---- Added in app 0.3.2 ----
  /** Opens Facebook login (Facebook app or browser). */
  fbConnect?(): void;
  /** Reloads the list of Pages. */
  fbRefresh?(): void;
  fbDisconnect?(): void;
  fbSelect?(id: string): void;
  /** Creates a live video on the chosen Page and starts streaming to it. */
  fbGoLive?(title: string, description: string): void;

  // ---- Added in app 0.3.1 (screen cast and music) ----
  /** Asks Android for screen-cast permission, then shows the phone screen instead of the camera. */
  startScreenCast?(): void;
  stopScreenCast?(): void;
  /** Opens the phone file picker to add a song. */
  pickMusic?(): void;
  playMusic?(id: string): void;
  stopMusic?(): void;
  removeMusic?(id: string): void;
  /** 0-100. */
  setMusicVolume?(value: number): void;
  setMusicLoop?(on: boolean): void;

  // ---- Added in app 0.5.0 ----
  /** Opens the phone's QR scanner; the text comes back as a {type:'qr'} event. */
  scanQr?(): void;
  /** Marks a highlight at this moment of the recording (kept as a clip when recording stops). */
  markHighlight?(label: string): void;
  /** Plays the last seconds of the recording on the stream, then the camera comes back. */
  playReplay?(seconds: number): void;
  /** Ends a replay early. */
  stopReplay?(): void;

  // ---- Added in app 0.7.0 ----
  /**
   * Score buttons on the camera screen (JSON of ScorePadBox, or "" to take them away). The app opens the
   * Scoreboard page in a window of its own: that page never gets this bridge.
   */
  setScorePad?(json: string): void;
  /** "auto" (turn the phone), "landscape" or "portrait": the shape of the screen and of the video. */
  setVideoShape?(shape: string): void;
  /** The user's YouTube channel (@name) or live link, to show its live chat on the video; "" stops it. */
  setYouTubeChat?(source: string): void;
}

/** Where the score buttons go, in CSS px of this page. */
export interface ScorePadBox {
  url: string;
  /** false: hidden for now (a panel is open), the page stays loaded */
  visible: boolean;
  left: number;
  right: number;
  /** space kept free under it (the buttons along the bottom of an upright screen) */
  bottom: number;
}

/** Where a newer phone app can be downloaded. */
export const APP_RELEASES_URL =
  "https://github.com/ismail8162/nexora-live/releases/latest";

export function supportsVideoConfig(native: NexoraNative | null): boolean {
  return !!native && typeof native.setVideoConfig === "function";
}

/** True when the phone app has the Phase 2 studio tools (app 0.3.0+). */
export function supportsStudio(native: NexoraNative | null): boolean {
  return (
    !!native &&
    typeof native.setScene === "function" &&
    typeof native.setZoom === "function"
  );
}

/** True when the phone app can cast its screen and play background music (app 0.3.1+). */
export function supportsMedia(native: NexoraNative | null): boolean {
  return !!native && typeof native.startScreenCast === "function" && typeof native.pickMusic === "function";
}

/** True when the phone app can log in to Facebook and go live without a stream key. */
export function supportsFacebook(native: NexoraNative | null): boolean {
  return !!native && typeof native.fbGoLive === "function";
}

/** True when the phone app can scan a QR code (app 0.5.0+). */
export function supportsQr(native: NexoraNative | null): boolean {
  return !!native && typeof native.scanQr === "function";
}

/** True when the phone app can play a replay on the stream (app 0.5.0+). */
export function supportsReplay(native: NexoraNative | null): boolean {
  return !!native && typeof native.playReplay === "function";
}

/** True when the video can be upright or landscape (app 0.7.0+). */
export function supportsShape(native: NexoraNative | null): boolean {
  return !!native && typeof native.setVideoShape === "function";
}

/** True when the phone app can read the user's YouTube live chat (app 0.7.0+). */
export function supportsYouTubeChat(native: NexoraNative | null): boolean {
  return !!native && typeof native.setYouTubeChat === "function";
}

/** True when the phone app can show the score buttons on the camera screen (app 0.7.0+). */
export function supportsScorePad(native: NexoraNative | null): boolean {
  return !!native && typeof native.setScorePad === "function";
}

/** True when the phone app can cut highlight clips from its recording (app 0.5.0+). */
export function supportsHighlights(native: NexoraNative | null): boolean {
  return !!native && typeof native.markHighlight === "function" && typeof native.startRecording === "function";
}

export type NativeEvent =
  | { type: "state"; state: NativeState }
  | { type: "qr"; text: string }
  | { type: "link"; overlay: string; title: string; score?: string }
  | { type: "pad"; open: boolean }
  | { type: "toast"; text: string; level?: "info" | "error" };

declare global {
  interface Window {
    NexoraNative?: NexoraNative;
    nexoraEvent?: (json: string) => void;
  }
}

export const DEFAULT_STATE: NativeState = {
  status: "idle",
  muted: false,
  camera: "back",
  bitrateKbps: 0,
  liveSince: 0,
  hasSavedKey: false,
  overlayStatus: "none",
  message: "",
  appVersion: "",
};

export function parseState(json: string): NativeState {
  try {
    const raw = JSON.parse(json) as Partial<NativeState>;
    return { ...DEFAULT_STATE, ...raw };
  } catch {
    return DEFAULT_STATE;
  }
}

export function parseEvent(json: string): NativeEvent | null {
  try {
    const ev = JSON.parse(json) as NativeEvent;
    if (ev?.type === "state")
      return { type: "state", state: { ...DEFAULT_STATE, ...ev.state } };
    if (ev?.type === "toast" && typeof ev.text === "string") return ev;
    if (ev?.type === "qr" && typeof ev.text === "string") return { type: "qr", text: ev.text.slice(0, 2000) };
    // "Go Live" in NEXORA Scoreboard opened the app with a match's overlay (see lib/link.ts)
    if (ev?.type === "link" && typeof ev.overlay === "string")
      return { type: "link", overlay: ev.overlay.slice(0, 2000), title: typeof ev.title === "string" ? ev.title.slice(0, 250) : "", ...(typeof ev.score === "string" && ev.score ? { score: ev.score.slice(0, 2000) } : {}) };
    // the score buttons were hidden with their own arrow
    if (ev?.type === "pad") return { type: "pad", open: ev.open === true };
    return null;
  } catch {
    return null;
  }
}

/** True while a stream is running or trying to run. */
export function isActive(status: StreamStatus): boolean {
  return (
    status === "connecting" || status === "live" || status === "reconnecting"
  );
}
