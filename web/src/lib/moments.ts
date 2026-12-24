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
  const m = url.trim().match(/^https:\/\/(?:nexora-scoreboard\.(?:web\.app|firebaseapp\.com)|(?:www\.)?nexoracricket\.com)\/overlay\/([A-Za-z0-9_-]{24,})\/?(?:[?#].*)?$/);
  return m ? m[1] : null;
}

type MatchDoc = { status?: string; summary?: { lastMoment?: Moment } } | undefined;

/** Firebase is only downloaded when something needs the match. */
async function scoreboardDb() {
  const [{ initializeApp, getApps }, fs] = await Promise.all([import("firebase/app"), import("firebase/firestore")]);
  const app = getApps().find((a) => a.name === "scoreboard") ?? initializeApp(SCOREBOARD, "scoreboard");
  return { db: fs.getFirestore(app), fs };
}

/** Follows the match behind an overlay link: onMatch gets the match on every change. Returns stop(). */
function followMatch(token: string, onMatch: (m: MatchDoc) => void, onError: (text: string) => void, lost: string): () => void {
  let stop = () => {};
  let stopped = false;
  (async () => {
    const { db, fs } = await scoreboardDb();
    const link = await fs.getDoc(fs.doc(db, "overlayLinks", token));
    const matchId = link.exists() ? (link.data().matchId as string | undefined) : undefined;
    if (!matchId) return onError("This overlay link was not found. Copy it again from NEXORA Scoreboard.");
    if (stopped) return;
    stop = fs.onSnapshot(fs.doc(db, "matches", matchId), (snap) => onMatch(snap.data() as MatchDoc), () => onError(lost));
  })().catch(() => onError("Could not reach NEXORA Scoreboard."));
  return () => { stopped = true; stop(); };
}

/**
 * Is this overlay link used on the free trial of NEXORA Scoreboard? Then the video carries the NEXORA name.
 * Follows the link, so the name goes away by itself once a plan is bought. A match pass on the match counts as paid.
 */
export function watchTrial(token: string, onChange: (trial: boolean) => void): () => void {
  let stop = () => {};
  let stopped = false;
  (async () => {
    const { db, fs } = await scoreboardDb();
    if (stopped) return;
    stop = fs.onSnapshot(fs.doc(db, "overlayLinks", token), async (snap) => {
      const link = snap.data() as { trial?: boolean; matchId?: string } | undefined;
      if (!link?.trial) return onChange(false);
      const match = link.matchId ? await fs.getDoc(fs.doc(db, "matches", link.matchId)).catch(() => null) : null;
      if (!stopped) onChange(match?.data()?.pass !== true);
    }, () => {});
  })().catch(() => {});
  return () => { stopped = true; stop(); };
}

/** Calls onMoment for each new moment (not for the ones before watching started). Returns stop(). */
export function watchMoments(token: string, onMoment: (m: Moment) => void, onError: (text: string) => void): () => void {
  let last: string | null | undefined;
  return followMatch(token, (doc) => {
    const m = doc?.summary?.lastMoment;
    const id = m?.id ?? null;
    if (last !== undefined && id && id !== last && m) onMoment(m);
    last = id;
  }, onError, "Lost the live score. Highlights continue when it comes back.");
}

/** Calls onEnd once when the match is completed or abandoned while watching (not if it already was). */
export function watchMatchEnd(token: string, onEnd: () => void): () => void {
  let was: boolean | undefined;
  return followMatch(token, (doc) => {
    const over = doc?.status === "completed" || doc?.status === "abandoned";
    if (was === false && over) onEnd();
    was = over;
  }, () => {}, "");
}

export const MOMENT_LABEL: Record<MomentKind, string> = { wicket: "Wicket", four: "Four", six: "Six", fifty: "Fifty", hundred: "Hundred" };
