# NEXORA Live

NEXORA brand ki live streaming app (NEXORA Tools aur NEXORA Scoreboard ke baad teesri).
Owner se hamesha **Roman Urdu** mein baat karni hai, aasaan alfaaz mein.

## Maqsad
Android phone se seedha **Facebook** par live jana, upar NEXORA Scoreboard ka overlay.
PRISM Live Studio jaisi features, magar apna naam, theme, layout aur icons. PRISM ka
logo, assets ya UI copy nahi karna. YouTube aur baaki platforms abhi shamil nahi.

## Do hisse (zaroori)
Browser RTMPS nahi bhej sakta, is liye sirf web app Facebook par live nahi ja sakti.

1. **Web app (asal app):** tamam screens, buttons, settings aur overlay controls.
   Firebase Hosting par publish hogi.
2. **Chhota Android shell (APK, Kotlin):** camera, mic, overlay mixing aur RTMPS
   streaming (RootEncoder: https://github.com/pedroSG94/RootEncoder). Web app ko
   transparent WebView mein camera preview ke upar load karta hai aur JavaScript
   bridge se us ke hukm leta hai.

Web app browser mein khule to Go Live band ho aur likha aaye ke APK se kholein.
Koi relay server ya paid service nahi.

## Workflow (owner ke purane projects wala, har phase mein)
Owner se ye qadam dobara poochne ki zaroorat nahi:

1. Web app banao aur computer par test karo.
2. GitHub par push karo (backup). Owner ka account pehle se linked hai. Nayi repo
   `nexora-live`, private.
3. Firebase par publish karo (Hosting) aur live link do.
4. APK banao, owner phone par test kare. OK ke baad agla phase.

Pehle dekho ke purane NEXORA projects mein GitHub aur Firebase kaise set hain, aur
wahi tareeqa apnao. Un projects mein koi tabdeeli pooche baghair nahi karni.
NEXORA Live ke liye alag Firebase Hosting site ya project rakho, taake purani
sites overwrite na hon.

## Phases

### Phase 1: Sab se nazuk hissa pehle
- Web UI: Server URL, stream key, Go Live / Stop, camera switch, mic mute
- Android shell: camera preview aur web UI
- Scoreboard URL ka overlay jo stream mein bhi nazar aaye (sirf screen par nahi)
- Facebook test live (RTMPS), privacy "Only me"
- Check: overlay transparent ho, score live badle, 15 minute tak phone na atke ya
  zyada garam na ho

### Phase 2: Studio
- 720p/1080p, 30/60 FPS, bitrate (keyframe 2 second)
- Adaptive bitrate aur auto reconnect
- Overlays: logo, image, text; move, resize, show/hide
- Saved scenes, local recording, zoom, torch, focus, exposure

### Phase 3: Extra
- Screen cast (MediaProjection) — abhi band (web/src/lib/features.ts)
- Background music (sirf apni ya royalty-free), simple filters — music aur effects abhi band (features.ts); filters ka "Adjust" chalta hai
- Facebook comments overlay (Facebook API, login aur app review lag sakta hai;
  shuru karne se pehle owner ko shartein batao)

## Hifazat
- Stream key sirf phone par encrypted save ho. Firebase, GitHub ya logs mein kabhi nahi.
- JavaScript bridge sirf apne Firebase domain ke liye khula ho. Scoreboard overlay
  wale WebView ko bridge na do.
- Signing keystore aur secrets GitHub mein na jayein.

## Theme
Dark theme, naam "NEXORA Live". Colors aur logo owner ke purane NEXORA projects se lo.

## Shuru karne se pehle
1. Android Studio / SDK, JDK, git aur Firebase CLI check karo; jo na ho us mein
   qadam ba qadam madad karo.
2. Purane projects ka folder path aur scoreboard overlay ka URL owner se poocho.
3. Phase 1 ka chhota plan dikhao, phir code likho.
