# NEXORA Live – Free Facebook Live App for Android with a Cricket Scoreboard Overlay

Go live on Facebook from your Android phone, with a **live cricket scoreboard** on the video. The score,
batters and bowler change with every ball, and you can add your logo, text and viewers' comments.

**[⬇ Download the Android app (APK)](https://github.com/ismail8162/nexora-live/releases/latest)** ·
**[Website](https://nexora-live-app.web.app/download/)** · Free · Android 7.0 or newer

![NEXORA Live: Facebook Live with a live cricket scoreboard](web/public/og.png)

## Features

- **Facebook Live** with a stream key, or log in with Facebook and go live on your Page with one tap
- **YouTube Live** with your stream key, or any other RTMP / RTMPS server
- **Live scoreboard overlay** from [NEXORA Scoreboard](https://nexora-scoreboard.web.app/), updated every ball: tap **Go live with NEXORA Live** there, or **scan its QR code**
- **Ends with the match**: the live stops a minute after the scorer ends the match (switch in More)
- **Replay** the last 12 seconds on the live video with one tap (while recording is on)
- **Auto highlights**: one video of every wicket, four, six and fifty, made on the phone when the live ends
- **Logos, images and text** on the video: move, resize, show or hide
- **720p / 1080p, 30 / 60 FPS**, auto bitrate and auto reconnect on weak internet
- **Live chat** from Facebook and YouTube shown on the video
- **Upright or landscape video**: turn the phone and the video turns with it (0.7.0)
- **Tap to move**: tap the scoreboard, a logo, text or the chat on the camera screen, then drag or pinch it
- **Score buttons** on the camera screen for one-phone matches, off until you switch them on (0.7.0)
- **Scenes**: save overlay layouts and switch with one tap
- **Record to phone** while streaming, or on its own
- **Camera controls**: zoom, torch, tap to focus, exposure, stabilisation, picture looks

Switched off for now (kept in the code, `web/src/lib/features.ts`): screen share, background music, picture effects.

## How to go live

1. Download the APK from [Releases](https://github.com/ismail8162/nexora-live/releases/latest) on your Android phone and install it.
2. In NEXORA Scoreboard tap **Stream & share → Go live with NEXORA Live** on the same phone. On another phone tap the QR button there, and in the app tap Widgets → Scoreboard → **Scan QR** (or paste the link).
3. Choose Facebook or YouTube, add your stream key (or log in with Facebook), and tap **LIVE**.

**Roman Urdu:** Mobile se Facebook par cricket match live karein, score board ke saath. APK install karein,
scoreboard ka link lagayein aur LIVE dabayein.

**اردو:** نیکسورا لائیو ایک مفت اینڈرائیڈ ایپ ہے جس سے آپ موبائل سے فیس بک پر کرکٹ میچ لائیو کر سکتے ہیں، اور ویڈیو پر لائیو اسکور بورڈ دکھا سکتے ہیں۔

While NEXORA Scoreboard is used on its free trial, a small NEXORA name shows at the top right of the video.

NEXORA Live is not made by or affiliated with Meta or Facebook.

---

## For developers

- `web/` — the app itself (React + Vite + Tailwind). Hosted free on Firebase: https://nexora-live-app.web.app
- `android/` — thin Kotlin shell (camera, mic, overlay mixing, RTMPS via RootEncoder). It loads the web app
  in a transparent WebView over the camera preview. Browsers cannot send RTMPS, so going live needs the shell.

### Web app

```
cd web
npm install
npm run dev          # http://localhost:5173  (add ?mock=1 to fake the phone app)
npm test
npm run deploy       # build + deploy to the nexora-live-app Hosting site only
```

`dev-overlay.html` is a test overlay for `npm run dev` only (not deployed).

### Bridge (web ⇄ Android)

Defined in `web/src/lib/bridge.ts`. The shell injects `window.NexoraNative` only on the NEXORA Live
Firebase domain, and pushes `{type:'state'|'toast'}` JSON to `window.nexoraEvent`.
The stream key goes one way (web → phone), is stored encrypted on the phone and never returned to JS.

### Never commit

Stream keys, signing keystores (`*.jks`, `*.keystore`), `keystore.properties`, `local.properties`.
