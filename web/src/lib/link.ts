// NEXORA Scoreboard's "Go Live" button opens this app with the match's overlay link
// (nexoralive://go?overlay=…&title=…; the Android app turns it into ?overlay=…&title=… on this page,
// or sends a "link" event when the app is already open). Only overlays of NEXORA Scoreboard are taken.
export const SCOREBOARD_ORIGIN = "https://nexora-scoreboard.web.app";

export interface GoLink {
  overlay: string;
  title: string;
}

export function isScoreboardOverlay(url: string): boolean {
  try {
    const u = new URL(url);
    return u.origin === SCOREBOARD_ORIGIN && u.pathname.startsWith("/overlay/");
  } catch {
    return false;
  }
}

/** Reads ?overlay=…&title=… once, and takes it off the address so a reload does not apply it again. */
export function takeStartLink(): GoLink | null {
  const p = new URLSearchParams(location.search);
  const overlay = p.get("overlay");
  if (!overlay) return null;
  const title = (p.get("title") ?? "").slice(0, 250);
  p.delete("overlay");
  p.delete("title");
  const rest = p.toString();
  history.replaceState(null, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);
  return isScoreboardOverlay(overlay) ? { overlay, title } : null;
}
