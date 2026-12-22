/**
 * Follows the match behind a NEXORA Scoreboard overlay link and calls back on every wicket,
 * four, six, fifty and hundred, so the phone can mark a highlight in its recording.
 *
 * Reads only public documents of the NEXORA Scoreboard project (overlay link -> match). The
 * values below are that project's public web config (the same ones its website ships); there is
 * no secret here. Firebase is loaded only when Auto highlights is on.
 */
const SCOREBOARD = {
  "apiKey": "AIzaSyAmcLPWrZUfbBIGO3quCrKIPI5-_lZacWU",
  "projectId": "nexora-scoreboard",
  "appId": "1:802030281130:web:bbfd97b25ccd2e05270bd3"
};

export type MomentKind = "wicket" | "four" | "six" | "fifty" | "hundred";
export interface Moment { id: string; kind: MomentKind; over: string }

/** The token of a NEXORA Scoreboard overlay link, or null for any other link. */
export function overlayToken(url: string): string | null {
  const m = url.trim().match(/^https:\/\/nexora-scoreboard\.(?:web\.app|firebaseapp\.com)\/overlay\/([A-Za-z0-9_-]{24,})\/?(?:[?#].*)?$/);
  return m ? m[1] : null;
}

/** Calls onMoment for each new moment (not for the ones before watching started). Returns stop(). */
export function watchMoments(token: string, onMoment: (m: Moment) => void, onError: (text: string) => void): () => void {
  let stop = () => {};
  let stopped = false;
  (async () => {
    const [{ initializeApp, getApps }, fs] = await Promise.all([import("firebase/app"), import("firebase/firestore")]);
    const app = getApps().find((a) => a.name === "scoreboard") ?? initializeApp(SCOREBOARD, "scoreboard");
    const db = fs.getFirestore(app);
    const link = await fs.getDoc(fs.doc(db, "overlayLinks", token));
    const matchId = link.exists() ? (link.data().matchId as string | undefined) : undefined;
    if (!matchId) return onError("This overlay link was not found. Copy it again from NEXORA Scoreboard.");
    if (stopped) return;
    let last: string | null | undefined;
    stop = fs.onSnapshot(fs.doc(db, "matches", matchId), (snap) => {
      const m = snap.data()?.summary?.lastMoment as Moment | undefined;
      const id = m?.id ?? null;
      if (last !== undefined && id && id !== last && m) onMoment(m);
      last = id;
    }, () => onError("Lost the live score. Highlights continue when it comes back."));
  })().catch(() => onError("Could not reach NEXORA Scoreboard for highlights."));
  return () => { stopped = true; stop(); };
}

export const MOMENT_LABEL: Record<MomentKind, string> = { wicket: "Wicket", four: "Four", six: "Six", fifty: "Fifty", hundred: "Hundred" };
