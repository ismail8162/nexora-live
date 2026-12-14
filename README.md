# NEXORA Live

Go live on Facebook from an Android phone, with the NEXORA Scoreboard overlay mixed into the video.

- `web/` — the app itself (React + Vite + Tailwind). Hosted free on Firebase: https://nexora-live-app.web.app
- `android/` — thin Kotlin shell (camera, mic, overlay mixing, RTMPS via RootEncoder). It loads the web app
  in a transparent WebView over the camera preview. Browsers cannot send RTMPS, so going live needs the shell.

## Web app

```
cd web
npm install
npm run dev          # http://localhost:5173  (add ?mock=1 to fake the phone app)
npm test
npm run deploy       # build + deploy to the nexora-live-app Hosting site only
```

`dev-overlay.html` is a test overlay for `npm run dev` only (not deployed).

## Bridge (web ⇄ Android)

Defined in `web/src/lib/bridge.ts`. The shell injects `window.NexoraNative` only on the NEXORA Live
Firebase domain, and pushes `{type:'state'|'toast'}` JSON to `window.nexoraEvent`.
The stream key goes one way (web → phone), is stored encrypted on the phone and never returned to JS.

## Never commit

Stream keys, signing keystores (`*.jks`, `*.keystore`), `keystore.properties`, `local.properties`.
