import { useEffect, useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  Flag,
  KeyRound,
  LoaderCircle,
  Lock,
  LogOut,
  QrCode,
  RefreshCw,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import type { FacebookState, NativeState, NexoraNative } from "../lib/bridge";
import {
  APP_RELEASES_URL,
  isActive,
  supportsFacebook,
  supportsQr,
  supportsVideoConfig,
} from "../lib/bridge";
import {
  FPS_OPTIONS,
  PLATFORM_LABEL,
  type Platform,
  platformOf,
  serverFor,
  HEIGHTS,
  MAX_TITLE,
  type LiveMode,
  gbPerHour,
  videoKbps,
  type VideoQuality,
  splitCombinedUrl,
  validateOverlayUrl,
  validateServerUrl,
  validateStreamKey,
  type Settings,
} from "../lib/settings";
import { Segmented, Switch } from "./ui";

export function SettingsSheet({
  open,
  onClose,
  settings,
  onSave,
  native,
  state,
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onSave: (s: Settings) => void;
  native: NexoraNative | null;
  state: NativeState;
  /** Recording: video quality cannot change. */
  busy?: boolean;
}) {
  // Mounting the form only while open resets the draft each time the sheet opens.
  return (
    <div
      className={`fixed inset-0 z-40 transition ${open ? "pointer-events-auto" : "pointer-events-none"}`}
      aria-hidden={!open}
    >
      <div
        className={`absolute inset-0 bg-black/50 transition-opacity ${open ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <aside
        className={`absolute inset-y-0 left-0 flex w-full max-w-[400px] flex-col border-r border-line bg-surface shadow-2xl transition-transform duration-200 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {open && (
          <SettingsForm
            settings={settings}
            onSave={onSave}
            onClose={onClose}
            native={native}
            state={state}
            busy={busy}
          />
        )}
      </aside>
    </div>
  );
}

function SettingsForm({
  settings,
  onSave,
  onClose,
  native,
  state,
  busy,
}: {
  settings: Settings;
  onSave: (s: Settings) => void;
  onClose: () => void;
  native: NexoraNative | null;
  state: NativeState;
  busy: boolean;
}) {
  const [platform, setPlatform] = useState<Platform>(settings.platform);
  const [keyFor, setKeyFor] = useState(settings.keyFor);
  const [liveMode, setLiveMode] = useState<LiveMode>(settings.liveMode);
  const [liveTitle, setLiveTitle] = useState(settings.liveTitle);
  const [serverUrl, setServerUrl] = useState(settings.serverUrl);
  const [overlayUrl, setOverlayUrl] = useState(settings.overlayUrl);
  const [overlayVisible, setOverlayVisible] = useState(settings.overlayVisible);
  const [quality, setQuality] = useState<VideoQuality>(settings.quality);
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [tried, setTried] = useState(false);
  const [qrError, setQrError] = useState("");

  // a QR code scanned on the phone fills the overlay link
  useEffect(() => {
    const on = (e: Event) => {
      const text = String((e as CustomEvent<string>).detail ?? "").trim();
      if (validateOverlayUrl(text) || !text) return setQrError("That QR code is not an overlay link. Show the QR from NEXORA Scoreboard → Overlay Studio.");
      setQrError("");
      setOverlayUrl(text);
      setOverlayVisible(true);
    };
    window.addEventListener("nexora-qr", on);
    return () => window.removeEventListener("nexora-qr", on);
  }, []);

  const streaming = isActive(state.status);
  // Facebook login can be chosen in a phone app that has it, and shown (not used) in a browser.
  const canChooseFacebook =
    !native || (supportsFacebook(native) && !!state.facebook?.available);
  const useFacebook = platform === "facebook" && canChooseFacebook && liveMode === "facebook";
  const serverErr = useFacebook ? null : validateServerUrl(serverFor(platform, serverUrl));
  // the phone keeps one stream key: say so when it was entered for another platform
  const keyMismatch = !!state.hasSavedKey && !!keyFor && keyFor !== platform && !key;
  const overlayErr = validateOverlayUrl(overlayUrl);
  const keyErr = key ? validateStreamKey(key) : null;

  // Split "server + key" only on paste or when leaving the field, never while typing letter by letter.
  const trySplit = (v: string) => {
    const split = splitCombinedUrl(v);
    if (!split) return false;
    const p = platformOf(split.serverUrl);
    setPlatform(p);
    if (p === "custom") setServerUrl(split.serverUrl);
    if (native) setKey(split.key);
    return true;
  };

  const save = () => {
    setTried(true);
    if (serverErr || overlayErr || keyErr) return;
    let savedFor = keyFor;
    if (key && native) {
      native.saveStreamKey(key.trim());
      setKey("");
      savedFor = platform;
    }
    onSave({
      platform,
      keyFor: savedFor,
      liveMode,
      liveTitle: liveTitle.trim().slice(0, MAX_TITLE),
      serverUrl: serverUrl.trim(),
      overlayUrl: overlayUrl.trim(),
      overlayVisible,
      quality,
    });
    onClose();
  };

  return (
    <>
      <header className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 className="text-base font-semibold">Stream settings</h2>
        <button
          type="button"
          aria-label="Close settings"
          onClick={onClose}
          className="text-muted"
        >
          <X size={20} />
        </button>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
        <section className="space-y-2">
          <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">
            Where to go live
          </h3>
          <Segmented
            label="Where to go live"
            disabled={streaming}
            value={platform}
            options={(["facebook", "youtube", "custom"] as const).map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))}
            onChange={(v) => setPlatform(v as Platform)}
          />
          {platform === "facebook" && canChooseFacebook && (
            <Segmented
              label="How to go live"
              disabled={streaming}
              value={liveMode}
              options={[
                { value: "facebook", label: "Facebook login" },
                { value: "key", label: "Stream key" },
              ]}
              onChange={(v) => setLiveMode(v as LiveMode)}
            />
          )}
          {useFacebook ? (
            <FacebookLogin
              native={native}
              fb={state.facebook}
              streaming={streaming}
              title={liveTitle}
              onTitle={setLiveTitle}
            />
          ) : (
            <>
              {platform === "custom" && (<>
              <label className="block text-sm font-medium" htmlFor="server">
                Server URL
              </label>
              <input
                id="server"
                className="input font-mono text-[13px]"
                value={serverUrl}
                disabled={streaming}
                onChange={(e) => setServerUrl(e.target.value)}
                onPaste={(e) => {
                  if (trySplit(e.clipboardData.getData("text")))
                    e.preventDefault();
                }}
                onBlur={(e) => trySplit(e.target.value)}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                aria-invalid={tried && !!serverErr}
              />
              {tried && serverErr && (
                <p className="text-xs text-danger">{serverErr}</p>
              )}
              </>)}

              <label className="block pt-2 text-sm font-medium" htmlFor="key">
                Stream key
              </label>
              {!native ? (
                <p className="flex items-start gap-2 rounded-lg bg-surface-2 p-3 text-xs text-muted">
                  <Lock size={14} className="mt-0.5 shrink-0" />
                  The stream key is saved only inside the NEXORA Live app on
                  your phone, encrypted. Open the app to add it.
                </p>
              ) : (
                <>
                  {state.hasSavedKey && (
                    <div className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2.5 text-sm">
                      <span className="flex items-center gap-2 text-success">
                        <KeyRound size={15} /> Saved on this phone
                      </span>
                      <button
                        type="button"
                        disabled={streaming}
                        onClick={() => { native.clearStreamKey(); setKeyFor(""); }}
                        className="flex items-center gap-1 text-xs text-danger disabled:opacity-40"
                      >
                        <Trash2 size={14} /> Remove
                      </button>
                    </div>
                  )}
                  <div className="relative">
                    <input
                      id="key"
                      className="input pr-11 font-mono text-[13px]"
                      type={showKey ? "text" : "password"}
                      placeholder={
                        state.hasSavedKey
                          ? "Paste a new key to replace"
                          : platform === "youtube"
                            ? "Paste the stream key from YouTube Studio"
                            : platform === "facebook"
                              ? "Paste the key from Facebook Live Producer"
                              : "Paste the stream key"
                      }
                      value={key}
                      disabled={streaming}
                      onChange={(e) => setKey(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="off"
                      autoCorrect="off"
                      aria-invalid={tried && !!keyErr}
                    />
                    <button
                      type="button"
                      aria-label={showKey ? "Hide key" : "Show key"}
                      onClick={() => setShowKey(!showKey)}
                      className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted"
                    >
                      {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {tried && keyErr && (
                    <p className="text-xs text-danger">{keyErr}</p>
                  )}
                  {keyMismatch && (
                    <p className="text-xs text-warning">
                      The key saved on this phone is for {PLATFORM_LABEL[keyFor as Platform]}. Paste your {PLATFORM_LABEL[platform]} stream key.
                    </p>
                  )}
                </>
              )}
              {streaming && (
                <p className="text-xs text-warning">
                  Stop the stream to change the server or key.
                </p>
              )}
              {platform === "facebook" && (
                <p className="text-xs text-muted">
                  Facebook: Live Producer → Streaming software → copy the stream
                  key. For a test, set privacy to “Only me”.
                </p>
              )}
              {platform === "youtube" && (
                <p className="text-xs text-muted">
                  YouTube Studio → Create → Go live → Stream → copy the stream
                  key. The first time, YouTube can take up to 24 hours to turn on
                  live streaming for your channel. For a test, set visibility to
                  “Private” or “Unlisted”.
                </p>
              )}
              {platform === "facebook" && native && !supportsFacebook(native) && (
                <p className="text-xs text-muted">
                  Going live with your Facebook login (no stream key) needs the
                  new NEXORA Live app.
                </p>
              )}
            </>
          )}
        </section>

        <QualitySection
          value={quality}
          onChange={setQuality}
          locked={streaming || busy}
          needsUpdate={!!native && !supportsVideoConfig(native)}
        />

        <section className="space-y-2">
          <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">
            Scoreboard overlay
          </h3>
          <label className="block text-sm font-medium" htmlFor="overlay">
            Overlay URL
          </label>
          <input
            id="overlay"
            className="input font-mono text-[13px]"
            placeholder="https://… (NEXORA Scoreboard overlay link)"
            value={overlayUrl}
            onChange={(e) => setOverlayUrl(e.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            inputMode="url"
            aria-invalid={tried && !!overlayErr}
          />
          {tried && overlayErr && (
            <p className="text-xs text-danger">{overlayErr}</p>
          )}
          {supportsQr(native) && (
            <button
              type="button"
              disabled={streaming || !!state.recording}
              onClick={() => { setQrError(""); native!.scanQr!(); }}
              className="flex items-center gap-1.5 text-sm font-medium text-accent-text disabled:opacity-40"
            >
              <QrCode size={16} /> Scan QR
            </button>
          )}
          {qrError && <p className="text-xs text-danger">{qrError}</p>}
          {supportsQr(native) && (streaming || !!state.recording) && (
            <p className="text-xs text-muted">Stop the stream and recording to scan a QR code.</p>
          )}
          <div className="flex items-center justify-between pt-1">
            <span className="text-sm">Show overlay</span>
            <Switch
              checked={overlayVisible}
              onChange={setOverlayVisible}
              label="Show overlay"
            />
          </div>
          <p className="text-xs text-muted">
            The overlay is mixed into the video, so viewers on Facebook see it
            too.
          </p>
        </section>
      </div>

      <footer className="flex gap-2 border-t border-line px-5 py-4">
        <button
          type="button"
          className="btn btn-ghost flex-1"
          onClick={onClose}
        >
          Cancel
        </button>
        <button type="button" className="btn btn-primary flex-1" onClick={save}>
          Save
        </button>
      </footer>
    </>
  );
}

/** Log in once, pick a Page; after that LIVE starts on Facebook without a stream key. */
function FacebookLogin({
  native,
  fb,
  streaming,
  title,
  onTitle,
}: {
  native: NexoraNative | null;
  fb: FacebookState | undefined;
  streaming: boolean;
  title: string;
  onTitle: (t: string) => void;
}) {
  if (!native || !fb) {
    return (
      <p className="flex items-start gap-2 rounded-lg bg-surface-2 p-3 text-xs text-muted">
        <Lock size={14} className="mt-0.5 shrink-0" />
        Facebook login works in the NEXORA Live app on your phone. Your login
        stays on the phone, encrypted.
      </p>
    );
  }
  if (!fb.connected) {
    return (
      <div className="space-y-2 rounded-lg bg-surface-2 p-3">
        <p className="text-sm">
          Log in with Facebook once. After that, LIVE starts on your Page
          directly, no stream key needed.
        </p>
        <button
          type="button"
          className="btn btn-primary w-full"
          disabled={fb.working}
          onClick={() => native.fbConnect?.()}
        >
          {fb.working ? (
            <LoaderCircle size={16} className="animate-spin" />
          ) : (
            <UserRound size={16} />
          )}
          {fb.working ? "Connecting…" : "Connect Facebook"}
        </button>
        <p className="text-xs text-muted">
          Allow every permission Facebook asks for, and choose the Pages you
          want to go live on.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2.5 text-sm">
        <span className="flex min-w-0 items-center gap-2 text-success">
          <Check size={15} className="shrink-0" />
          <span className="truncate">
            Connected{fb.userName ? ` as ${fb.userName}` : ""}
          </span>
        </span>
        <button
          type="button"
          disabled={streaming || fb.starting}
          onClick={() => native.fbDisconnect?.()}
          className="flex shrink-0 items-center gap-1 text-xs text-danger disabled:opacity-40"
        >
          <LogOut size={14} /> Log out
        </button>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Go live on</span>
          <button
            type="button"
            disabled={fb.working || streaming}
            onClick={() => native.fbRefresh?.()}
            className="flex items-center gap-1 text-xs text-accent-text disabled:opacity-40"
          >
            <RefreshCw size={13} className={fb.working ? "animate-spin" : ""} />{" "}
            Reload Pages
          </button>
        </div>
        {fb.targets.length === 0 ? (
          <p className="rounded-lg bg-warning-soft p-3 text-xs text-warning">
            No Page found. Log out, log in again and allow the Page permissions.
            You must be an admin of the Page.
          </p>
        ) : (
          <div
            role="radiogroup"
            aria-label="Go live on"
            className="space-y-1.5"
          >
            {fb.targets.map((t) => {
              const on = t.id === fb.selectedId;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={streaming}
                  onClick={() => native.fbSelect?.(t.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-sm transition disabled:opacity-60 ${on ? "border-accent bg-accent/10" : "border-line bg-surface-2"}`}
                >
                  {t.kind === "page" ? (
                    <Flag size={15} className="shrink-0" />
                  ) : (
                    <UserRound size={15} className="shrink-0" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{t.name}</span>
                  <span className="text-[11px] text-muted">
                    {t.kind === "page" ? "Page" : "Profile"}
                  </span>
                  {on && (
                    <Check size={15} className="shrink-0 text-accent-text" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <label className="block text-sm font-medium" htmlFor="live-title">
          Live title <span className="font-normal text-muted">(optional)</span>
        </label>
        <input
          id="live-title"
          className="input"
          value={title}
          maxLength={MAX_TITLE}
          disabled={streaming}
          placeholder="e.g. Final: Lions vs Tigers"
          onChange={(e) => onTitle(e.target.value)}
        />
      </div>
      <p className="text-xs text-muted">
        LIVE makes a new public live video on the chosen Page and Stop ends it.
        Your Facebook login is kept only on this phone, encrypted.
      </p>
    </div>
  );
}

function QualitySection({
  value,
  onChange,
  locked,
  needsUpdate,
}: {
  value: VideoQuality;
  onChange: (q: VideoQuality) => void;
  locked: boolean;
  needsUpdate: boolean;
}) {
  const manual = value.mode === "manual";
  const disabled = locked || needsUpdate;
  const mbps = (videoKbps(value) / 1000).toFixed(1);
  return (
    <section className="space-y-3">
      <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">
        Video quality
      </h3>

      {needsUpdate && (
        <p className="rounded-lg bg-warning-soft p-3 text-xs text-warning">
          This needs the new NEXORA Live app.{" "}
          <a href={APP_RELEASES_URL} className="font-semibold underline">
            Download the update
          </a>
        </p>
      )}

      <Segmented
        label="Quality mode"
        disabled={disabled}
        value={value.mode}
        options={[
          { value: "auto", label: "Auto" },
          { value: "manual", label: "Manual" },
        ]}
        onChange={(mode) =>
          onChange({ ...value, mode: mode as VideoQuality["mode"] })
        }
      />

      {manual ? (
        <>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">Resolution</span>
            <Segmented
              label="Resolution"
              disabled={disabled}
              value={String(value.height)}
              options={HEIGHTS.map((h) => ({
                value: String(h),
                label: `${h}p`,
              }))}
              onChange={(h) =>
                onChange({
                  ...value,
                  height: Number(h) as VideoQuality["height"],
                })
              }
            />
          </div>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">Frame rate</span>
            <Segmented
              label="Frame rate"
              disabled={disabled}
              value={String(value.fps)}
              options={FPS_OPTIONS.map((f) => ({
                value: String(f),
                label: `${f} FPS`,
              }))}
              onChange={(f) =>
                onChange({ ...value, fps: Number(f) as VideoQuality["fps"] })
              }
            />
          </div>
          <p className="text-xs text-muted">
            Fixed {mbps} Mbps · about {gbPerHour(value).toFixed(1)} GB of data
            per hour.
            {value.fps === 60 &&
              " 60 FPS works only if the phone camera supports it."}
            {value.height === 1080 && " 1080p needs fast, steady internet."}
          </p>
        </>
      ) : (
        <p className="text-xs text-muted">
          720p, 30 FPS. Quality goes down by itself when the internet is weak
          and back up when it improves, so the stream keeps running. At most
          about {gbPerHour(value).toFixed(1)} GB of data per hour.
        </p>
      )}
      {locked && (
        <p className="text-xs text-warning">
          Stop the live stream and recording to change video quality.
        </p>
      )}
    </section>
  );
}
