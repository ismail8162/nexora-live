// Features switched off for now. Nothing is deleted: set one to true to bring it back.
// Off because they don't help a cricket live stream: showing the phone screen, background music
// (Facebook and YouTube mute or stop lives with songs) and picture effects (black & white, vintage…).
export const FEATURES = {
  screenCast: false,
  music: false,
  pictureEffects: false,
} as const;
