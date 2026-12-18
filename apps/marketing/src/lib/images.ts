/** Screenshots of the real app, filled with the sample data from `scripts/seed-data.sh`. */
export const APP_SHOTS = {
  chat: { width: 2160, height: 1350 },
  classroom: { width: 2160, height: 1350 },
  home: { width: 2160, height: 1350 },
  "home-ar": { width: 2160, height: 1350 },
  "home-fr": { width: 2160, height: 1350 },
  "matrix-detail": { width: 2120, height: 1448 },
  onboarding: { width: 2160, height: 1350 },
  reader: { width: 2160, height: 1350 },
  refine: { width: 2160, height: 1350 },
  slides: { width: 2160, height: 1350 },
  study: { width: 2160, height: 1350 },
  "study-ar": { width: 2160, height: 1350 },
} as const;

export type AppShot = keyof typeof APP_SHOTS;

export function appShotSrc(shot: AppShot): string {
  return `/img/app/${shot}.webp`;
}
