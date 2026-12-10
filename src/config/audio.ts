export const audioLibraryFile = 'audio-library.json'
export const audioFolders = { menu: 'music/menu', race: 'music/race', crash: 'sfx/crash' }
export type AudioLibrary = Record<keyof typeof audioFolders, string[]>

export const audioManifest = {
  engineLoop: { url: null },
  tireScreech: { url: null },
  nitroLoop: { url: null },
  collisionImpact: { url: null },
  countdownBeep: { url: null },
  countdownGo: { url: null },
  lapComplete: { url: null },
  uiClick: { url: null },
  gearShift: { url: null },
  bgMusic: { url: null },
} as Record<
  | 'engineLoop'
  | 'tireScreech'
  | 'nitroLoop'
  | 'collisionImpact'
  | 'countdownBeep'
  | 'countdownGo'
  | 'lapComplete'
  | 'uiClick'
  | 'gearShift'
  | 'bgMusic',
  { url: string | null }
>
export type Sound = keyof typeof audioManifest
