import { esc, openDialog, optionList, type UIValue } from './dom'
export const settingsDefaults = {
  quality: 'high',
  resolution: '1',
  shadows: 1024,
  antialias: true,
  postProcessing: true,
  particles: 'high',
  drawDistance: 450,
  dynamicFov: true,
  shake: true,
  performance: false,
  units: 'kmh',
  manual: false,
  rubberBand: true,
  devUnlock: false,
  touch: 'auto',
  layout: 'buttons',
  deadzone: 0.15,
  master: 0.82,
  sfx: 0.9,
  music: 0.34,
  musicEnabled: true,
  mute: false,
}
export type UISettings = typeof settingsDefaults
type Key = keyof UISettings
const layouts: Record<string, [string, number, string, number, boolean]> = {
  low: ['0.5', 0, 'off', 200, false],
  medium: ['0.75', 512, 'low', 310, false],
  high: ['1', 1024, 'high', 450, true],
  ultra: ['native', 2048, 'high', 700, true],
}
export function showSettings(
  settings: UISettings,
  onChange: (key: Key, value: UIValue) => void,
  onControls?: () => void,
) {
  const state = { ...settingsDefaults, ...settings }
  let tab = 'Graphics'
  const dialog = openDialog('Settings', '')
  const content = dialog.querySelector<HTMLElement>('.dialog-content')!
  function select(
    key: Key,
    label: string,
    values: readonly (number | string)[],
    labels?: readonly string[],
  ) {
    return `<label class="setting-row"><span>${esc(label)}</span><select data-key="${key}">${optionList(values, String(state[key]), labels)}</select></label>`
  }
  function toggle(key: Key, label: string, note?: string) {
    return `<label class="setting-row"><span>${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</span><input data-key="${key}" type="checkbox" role="switch" ${state[key] ? 'checked' : ''}></label>`
  }
  function slider(
    key: Key,
    label: string,
    min: number,
    max: number,
    step: number,
    unit = '',
  ) {
    const value = Number(state[key])
    return `<label class="range-row"><span>${label}<output>${max === 1 ? Math.round(value * 100) + '%' : value + unit}</output></span><input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${value}" data-unit="${unit}"></label>`
  }
  function draw() {
    const tabContent =
      tab === 'Graphics'
        ? [
            select(
              'quality',
              'Quality preset',
              ['low', 'medium', 'high', 'ultra', 'custom'],
              ['Low', 'Medium', 'High', 'Ultra', 'Custom'],
            ),
            select(
              'resolution',
              'Resolution scale',
              ['0.5', '0.75', '1', '1.25', 'native'],
              ['0.5×', '0.75×', '1.0×', '1.25×', 'Native DPR'],
            ),
            select(
              'shadows',
              'Shadow maps',
              [0, 512, 1024, 2048],
              ['Off', 'Low · 512', 'Medium · 1024', 'High · 2048'],
            ),
            select(
              'particles',
              'Particle density',
              ['off', 'low', 'high'],
              ['Off', 'Low', 'High'],
            ),
            slider('drawDistance', 'Draw distance', 100, 900, 10, ' m'),
            toggle('postProcessing', 'Race post-processing', 'Circuit color grading, ambient occlusion, HDR bloom, sun glare and wet-road reflections.'),
            toggle(
              'antialias',
              'Antialiasing',
              'Applies when the renderer restarts.',
            ),
            toggle('dynamicFov', 'Dynamic field of view'),
            toggle('shake', 'Collision camera shake'),
            toggle('performance', 'Performance overlay'),
          ]
        : tab === 'Audio'
          ? [
              slider('master', 'Master volume', 0, 1, 0.01),
              slider('sfx', 'Engine and effects', 0, 1, 0.01),
              toggle('musicEnabled', 'Play background music'),
              slider('music', 'Music volume', 0, 1, 0.01),
              toggle('mute', 'Mute all audio'),
            ]
          : tab === 'Driving'
            ? [
                select(
                  'units',
                  'Speed units',
                  ['kmh', 'mph'],
                  ['Kilometers per hour', 'Miles per hour'],
                ),
                toggle('manual', 'Manual shifting'),
                toggle('rubberBand', 'AI rubber-banding'),
                toggle('devUnlock', 'Unlock all cars', 'Developer mode'),
              ]
            : [
                select(
                  'touch',
                  'On-screen controls',
                  ['auto', 'on', 'off'],
                  ['Auto', 'Always on', 'Off'],
                ),
                select(
                  'layout',
                  'Steering layout',
                  ['buttons', 'pad'],
                  ['Left / right buttons', 'Virtual steering pad'],
                ),
                slider('deadzone', 'Gamepad deadzone', 0, 1, 0.01),
                onControls
                  ? '<button class="secondary mapping-button" id="rebind-controls">Remap controls</button>'
                  : '',
              ]
    content.innerHTML = `<div class="dialog-tabs">${['Graphics', 'Audio', 'Driving', 'Input'].map((t) => `<button data-tab="${t}" aria-pressed="${tab === t}">${t}</button>`).join('')}</div><div class="setting-rows">${tabContent.join('')}</div>`
  }
  function assign(key: Key, value: UIValue) {
    Object.assign(state, { [key]: value })
    onChange(key, value)
  }
  content.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button')
    if (b?.dataset.tab) {
      tab = b.dataset.tab
      draw()
    } else if (b?.id === 'rebind-controls') {
      dialog.close()
      onControls?.()
    }
  })
  content.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement,
      key = el.dataset.key as Key
    if (el.type !== 'range') return
    const val = Number(el.value)
    assign(key, val)
    el.parentElement!.querySelector('output')!.textContent =
      el.max === '1'
        ? Math.round(val * 100) + '%'
        : val + (el.dataset.unit ?? '')
    if (key === 'drawDistance') {
      assign('quality', 'custom')
      const q = content.querySelector<HTMLSelectElement>('[data-key="quality"]')
      if (q) q.value = 'custom'
    }
  })
  content.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement,
      key = el.dataset.key as Key
    if (!key || el.type === 'range') return
    const value =
      el.type === 'checkbox'
        ? el.checked
        : typeof state[key] === 'number'
          ? Number(el.value)
          : el.value
    if (key === 'quality' && layouts[String(value)]) {
      const [r, s, p, d, effects] = layouts[String(value)]
      assign('resolution', r)
      assign('shadows', s)
      assign('particles', p)
      assign('drawDistance', d)
      assign('postProcessing', effects)
    }
    if (['resolution', 'shadows', 'particles', 'postProcessing'].includes(key))
      assign('quality', 'custom')
    assign(key, value)
    draw()
    content.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus()
  })
  draw()
}
