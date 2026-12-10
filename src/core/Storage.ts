import { settingsDefaults, type UISettings } from '../ui/SettingsModal'
import { defaultKeys, defaultPad } from '../input/InputManager'
import { cars } from '../config/cars'
import { tracks } from '../config/tracks'
export interface Profile {
  credits: number
  unlocked: string[]
  bests: Record<string, number>
  car: string
  paint: string
  track: string
  laps: number
  opponents: number
  difficulty: 'Easy' | 'Medium' | 'Hard'
  name: string
  settings: UISettings
  keys: Record<string, string[]>
  pad: Record<string, number>
}
export const storageKey = 'gridline.racing.v1'
export function readProfile(): Profile {
  const free = cars.filter((c) => !c.price).map((c) => c.id)
  const base: Profile = {
    credits: 0,
    unlocked: free,
    bests: {},
    car: free[0],
    paint: '#b7ee38',
    track: tracks[0].id,
    laps: 3,
    opponents: 3,
    difficulty: 'Medium',
    name: 'Driver',
    settings: { ...settingsDefaults },
    keys: structuredClone(defaultKeys),
    pad: { ...defaultPad },
  }
  try {
    const m = JSON.parse(localStorage.getItem(storageKey) || '{}')
    const p = {
      ...base,
      ...m,
      settings: { ...base.settings, ...m.settings },
      keys: { ...base.keys, ...m.keys },
      pad: { ...base.pad, ...m.pad },
    }
    if (typeof m.settings?.postProcessing !== 'boolean')
      p.settings.postProcessing = !['low', 'medium'].includes(p.settings.quality)
    p.unlocked = [
      ...new Set([...free, ...(Array.isArray(m.unlocked) ? m.unlocked : [])]),
    ]
    p.bests = m.bests || {}
    if (!cars.some((c) => c.id === p.car)) p.car = free[0]
    if (!tracks.some((t) => t.id === p.track)) p.track = tracks[0].id
    if (!/^#[a-f0-9]{6}$/i.test(p.paint)) p.paint = base.paint
    return p
  } catch {
    return base
  }
}
export function persist(p: Profile) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(p))
  } catch {
    /* Private windows may disable persistent storage. */
  }
}
