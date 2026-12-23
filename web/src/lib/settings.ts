/** Non-secret settings kept in the page's localStorage. The stream key is NEVER stored here. */

export const FACEBOOK_SERVER_URL = "rtmps://live-api-s.facebook.com:443/rtmp/";
/** YouTube's secure ingest (Stream URL in YouTube Studio is the rtmp:// form of the same server). */
export const YOUTUBE_SERVER_URL = "rtmps://a.rtmps.youtube.com:443/live2/";

/** Where the stream goes. custom: any RTMP(S) server, with its own URL. */
export type Platform = "facebook" | "youtube" | "custom";
export const PLATFORM_LABEL: Record<Platform, string> = { facebook: "Facebook", youtube: "YouTube", custom: "Other server" };

/** The server URL used for a platform; only "custom" uses the URL typed in Settings. */
export function serverFor(platform: Platform, customUrl: string): string {
  if (platform === "youtube") return YOUTUBE_SERVER_URL;
  if (platform === "facebook") return FACEBOOK_SERVER_URL;
  return customUrl.trim();
}

/** Which platform a server URL belongs to (used to read settings saved by older versions). */
export function platformOf(url: string): Platform {
  if (/youtube\.com/i.test(url)) return "youtube";
  if (!url.trim() || /facebook\.com/i.test(url)) return "facebook";
  return "custom";
}

// ---------- video quality ----------

export const HEIGHTS = [240, 360, 480, 720, 1080] as const;
export const FPS_OPTIONS = [30, 60] as const;
export type VideoHeight = (typeof HEIGHTS)[number];
export type VideoFps = (typeof FPS_OPTIONS)[number];

export interface VideoQuality {
  /** auto: 720p 30fps, bitrate follows the network. manual: fixed size, fps and bitrate. */
  mode: "auto" | "manual";
  height: VideoHeight;
  fps: VideoFps;
}

export const DEFAULT_QUALITY: VideoQuality = {
  mode: "auto",
  height: 720,
  fps: 30,
};

/**
 * Video bitrate in kbps for each size and frame rate.
 * Must match QUALITY_TABLE in android/.../VideoQuality.kt (the phone app decides; this is for display).
 */
export const BITRATE_KBPS: Record<VideoHeight, Record<VideoFps, number>> = {
  240: { 30: 400, 60: 600 },
  360: { 30: 800, 60: 1200 },
  480: { 30: 1200, 60: 1800 },
  720: { 30: 2500, 60: 3800 },
  1080: { 30: 4500, 60: 6000 },
};
export const AUTO_MAX_KBPS = 3000;
export const AUTO_MIN_KBPS = 500;
export const AUDIO_KBPS = 128;

/** Highest video bitrate this setting can use. */
export function videoKbps(q: VideoQuality): number {
  return q.mode === "auto" ? AUTO_MAX_KBPS : BITRATE_KBPS[q.height][q.fps];
}

/** Mobile data used per hour at the highest bitrate, in GB (video + audio). */
export function gbPerHour(q: VideoQuality): number {
  return ((videoKbps(q) + AUDIO_KBPS) * 3600) / 8 / 1_000_000;
}

export function qualityLabel(q: VideoQuality): string {
  return q.mode === "auto"
    ? `Auto · ${q.height}p${q.fps}`
    : `${q.height}p · ${q.fps} fps`;
}

function parseQuality(raw: unknown): VideoQuality {
  const q = (raw ?? {}) as Partial<VideoQuality>;
  return {
    mode: q.mode === "manual" ? "manual" : "auto",
    height: HEIGHTS.includes(q.height as VideoHeight)
      ? (q.height as VideoHeight)
      : DEFAULT_QUALITY.height,
    fps: FPS_OPTIONS.includes(q.fps as VideoFps)
      ? (q.fps as VideoFps)
      : DEFAULT_QUALITY.fps,
  };
}

/** What the phone app should use. Auto is always 720p 30fps; only the bitrate moves. */
export function effectiveQuality(q: VideoQuality): VideoQuality {
  return q.mode === "auto" ? { ...DEFAULT_QUALITY } : q;
}

// ---------- all settings ----------

/** facebook: log in once and Go Live makes the live video itself. key: server URL + stream key. */
export type LiveMode = "facebook" | "key";

export const MAX_TITLE = 250;

export interface Settings {
  /** Where to go live (added in 0.5.0; older settings are read from the server URL). */
  platform: Platform;
  /**
   * The platform the stream key saved on the phone was entered for, "" when unknown.
   * The phone keeps one key, so a Facebook key must not be sent to YouTube.
   */
  keyFor: Platform | "";
  /** Facebook only: log in, or a stream key. */
  liveMode: LiveMode;
  /** Title of the Facebook live video (Facebook login mode only). */
  liveTitle: string;
  serverUrl: string;
  overlayUrl: string;
  overlayVisible: boolean;
  /** Score buttons on this camera phone's screen. Off unless the user chooses it: most score on another phone. */
  scoreHere: boolean;
  /** NEXORA Scoreboard's scorer link of the match (only used while scoreHere is on). */
  scorerLink: string;
  /** auto: hold the phone upright for upright video, sideways for landscape video. */
  shape: VideoShape;
  /** The user's YouTube channel (@name) or live link, for the live chat on the video. */
  youtubeChat: string;
  quality: VideoQuality;
}

export type VideoShape = "auto" | "landscape" | "portrait";

export const DEFAULT_SETTINGS: Settings = {
  platform: "facebook",
  keyFor: "",
  liveMode: "facebook",
  liveTitle: "",
  serverUrl: FACEBOOK_SERVER_URL,
  overlayUrl: "",
  overlayVisible: true,
  scoreHere: false,
  scorerLink: "",
  shape: "auto",
  youtubeChat: "",
  quality: DEFAULT_QUALITY,
};

const KEY = "nxl-settings";

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const s = JSON.parse(raw) as Partial<Settings>;
    const platforms: Platform[] = ["facebook", "youtube", "custom"];
    const platform = platforms.includes(s.platform as Platform)
      ? (s.platform as Platform)
      : platformOf(typeof s.serverUrl === "string" ? s.serverUrl : "");
    return {
      platform,
      // a key saved before 0.5.0 was entered for the server in use then
      keyFor: platforms.includes(s.keyFor as Platform) ? (s.keyFor as Platform) : s.platform ? "" : platform,
      liveMode: s.liveMode === "key" ? "key" : "facebook",
      liveTitle:
        typeof s.liveTitle === "string" ? s.liveTitle.slice(0, MAX_TITLE) : "",
      serverUrl:
        typeof s.serverUrl === "string" && s.serverUrl
          ? s.serverUrl
          : DEFAULT_SETTINGS.serverUrl,
      overlayUrl: typeof s.overlayUrl === "string" ? s.overlayUrl : "",
      overlayVisible:
        typeof s.overlayVisible === "boolean" ? s.overlayVisible : true,
      scoreHere: s.scoreHere === true,
      scorerLink: typeof s.scorerLink === "string" ? s.scorerLink : "",
      shape: s.shape === "landscape" || s.shape === "portrait" ? s.shape : "auto",
      youtubeChat: typeof s.youtubeChat === "string" ? s.youtubeChat : "",
      quality: parseQuality(s.quality),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: settings just won't persist */
  }
}

/** Returns an error message, or null when the server URL is usable. */
export function validateServerUrl(url: string): string | null {
  const u = url.trim();
  if (!u) return "Server URL is required.";
  if (/\s/.test(u)) return "Server URL must not contain spaces.";
  if (!/^rtmps?:\/\/[^/]+/i.test(u))
    return "Server URL must start with rtmps://";
  if (/^rtmp:\/\//i.test(u) && /facebook\.com/i.test(u))
    return "Facebook needs rtmps:// (with an s).";
  return null;
}

/** Returns an error message, or null when the key looks usable. Format is not checked further. */
export function validateStreamKey(key: string): string | null {
  const k = key.trim();
  if (!k) return "Paste the stream key first.";
  if (/\s/.test(k)) return "Stream key must not contain spaces.";
  if (/^rtmps?:\/\//i.test(k))
    return "This looks like a server URL. Paste only the stream key here.";
  if (k.length < 8) return "Stream key looks too short.";
  return null;
}

/** Empty is allowed (no overlay). */
export function validateOverlayUrl(url: string): string | null {
  const u = url.trim();
  if (!u) return null;
  if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(u))
    return "Overlay URL must be a full link starting with https://";
  return null;
}

/**
 * Facebook sometimes shows one combined "Stream URL" (server + key).
 * If the user pastes that into the server field, split it.
 */
export function splitCombinedUrl(
  input: string,
): { serverUrl: string; key: string } | null {
  const m = input.trim().match(/^(rtmps?:\/\/[^/]+(?::\d+)?\/(?:rtmp|live2)\/)(\S+)$/i);
  if (!m) return null;
  return { serverUrl: m[1], key: m[2] };
}
