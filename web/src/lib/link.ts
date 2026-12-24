// NEXORA Scoreboard's "Go Live" button opens this app with the match's overlay link
// (nexoralive://go?overlay=…&title=…&score=…; the Android app turns it into ?overlay=…&title=… on this page,
// or sends a "link" event when the app is already open). Only overlays of NEXORA Scoreboard are taken.
export const SCOREBOARD_ORIGIN = "https://nexora-scoreboard.web.app";
/** The website has two addresses; links from both are taken. Must match ScorePad.kt. */
const ORIGINS = [SCOREBOARD_ORIGIN, "https://nexoracricket.com", "https://www.nexoracricket.com"];

export interface GoLink {
  overlay: string;
  title: string;
  /** the match's scorer link, only when the score is written on this camera phone */
  score?: string;
}

export function isScoreboardOverlay(url: string): boolean {
  try {
    const u = new URL(url);
    return ORIGINS.includes(u.origin) && u.pathname.startsWith("/overlay/");
  } catch {
    return false;
  }
}

/** A scorer link of NEXORA Scoreboard: opens the score buttons of one match, without signing in. */
export function isScorerLink(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return ORIGINS.includes(u.origin) && /^\/score\/[A-Za-z0-9_-]{24,}\/?$/.test(u.pathname);
  } catch {
    return false;
  }
}

/** The address of the small score bar shown on the camera screen ("" when the link is not a scorer link). */
export const scorePadUrl = (link: string): string =>
  isScorerLink(link) ? `${SCOREBOARD_ORIGIN}${new URL(link.trim()).pathname}?pad=1` : "";

/** Reads ?overlay=…&title=… once, and takes it off the address so a reload does not apply it again. */
export function takeStartLink(): GoLink | null {
  const p = new URLSearchParams(location.search);
  const overlay = p.get("overlay");
  if (!overlay) return null;
  const title = (p.get("title") ?? "").slice(0, 250);
  p.delete("overlay");
  const score = p.get("score") ?? "";
  p.delete("title");
  p.delete("score");
  const rest = p.toString();
  history.replaceState(null, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);
  return isScoreboardOverlay(overlay) ? { overlay, title, ...(isScorerLink(score) ? { score } : {}) } : null;
}

/** NEXORA Scoreboard's page where a match is picked for this app; it opens this app again with the match. */
export const CONNECT_URL = `${SCOREBOARD_ORIGIN}/app/connect`;

/**
 * What the user typed for the YouTube chat, cleaned: "@name", a channel or a video link of youtube.com.
 * "" when it is none of these. Must match YouTubeChat.kt.
 */
export function youtubeSource(input: string): string {
  const t = input.trim();
  if (/^@[\p{L}\p{N}._·-]{3,60}$/u.test(t)) return t;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return "";
  }
  const host = u.hostname.replace(/^(www|m)\./, "");
  const id = host === "youtu.be" ? u.pathname.slice(1).split("/")[0]
    : host === "youtube.com" ? (u.searchParams.get("v") ?? u.pathname.match(/^\/(?:live|shorts|embed)\/([\w-]+)/)?.[1] ?? "") : "";
  if (/^[\w-]{11}$/.test(id)) return `https://www.youtube.com/watch?v=${id}`;
  if (host !== "youtube.com") return "";
  const ch = decodeURIComponent(u.pathname).match(/^\/(@[\p{L}\p{N}._·-]{3,60}|channel\/UC[\w-]{22})(?:\/|$)/u);
  return ch ? (ch[1].startsWith("@") ? ch[1] : `https://www.youtube.com/${ch[1]}`) : "";
}
