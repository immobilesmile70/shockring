import {
  brand,
  esc,
  formatTime,
  icon,
  optionList,
  type ActionHandler,
} from './dom'
import '../style.css'
import './garage.css'
export interface MenuModel {
  cars: {
    id: string
    name: string
    category: string
    drive: string
    price: number
    stats: number[]
    topSpeed: number
    description?: string
  }[]
  tracks: {
    id: string
    name: string
    category: string
    points: [number, number][]
    length?: number
  }[]
  car: string
  paint: string
  track: string
  laps: number
  opponents: number
  difficulty: string
  credits: number
  unlocked: string[]
  devUnlock?: boolean
  bests?: Record<string, number>
  muted?: boolean
}
const paints = [
  ['#b7ee38', 'Acid lime'],
  ['#eceee9', 'Arctic white'],
  ['#ff693a', 'Signal orange'],
  ['#457deb', 'Cobalt blue'],
  ['#ec4759', 'Rosso red'],
  ['#42474c', 'Graphite'],
]
export function projectRoute(
  points: [number, number][],
  width: number,
  height: number,
  pad = 5,
) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys)
  const scale = Math.min(
    (width - 2 * pad) / (maxX - minX || 1),
    (height - 2 * pad) / (maxY - minY || 1),
  )
  return (x: number, y: number) => [
    (width - (maxX - minX) * scale) / 2 + (x - minX) * scale,
    (height - (maxY - minY) * scale) / 2 + (y - minY) * scale,
  ]
}
function route(points: [number, number][]) {
  if (points.length < 2) return ''
  const fit = projectRoute(points, 132, 75, 7),
    p = points
      .filter((_, i) => i % Math.max(1, Math.floor(points.length / 160)) === 0)
      .map(([x, z]) => fit(x, z))
  const path =
    'M' + p.map((v) => v.map((n) => n.toFixed(1)).join(' ')).join(' L') + 'Z'
  return `<svg class="route" viewBox="0 0 132 75" aria-hidden="true"><path class="route-shadow" d="${path}"/><path d="${path}"/><circle cx="${p[0][0]}" cy="${p[0][1]}" r="3"/></svg>`
}
export class MenuUI {
  private model: MenuModel
  private picksOpen = false
  private readonly setup: HTMLDialogElement
  constructor(
    private root: HTMLElement,
    model: MenuModel,
    private onAction: ActionHandler,
  ) {
    this.model = model
    root.innerHTML = `<div class="showroom">
 <div id="garage-view" aria-label="Interactive 3D car preview"></div>
 <div id="showroom-status" role="status" aria-live="polite" hidden></div>
 <header class="showroom-header">
   <div class="showroom-brand">${brand()}<strong>GRIDLINE</strong><span>RACING</span></div>
   <div class="showroom-tools"><span class="credits" id="credit-balance"></span>
     ${this.tool('sound', 'mute', 'Mute sound')}${this.tool('keyboard', 'controls', 'Controls')}${this.tool('settings', 'settings', 'Settings')}
   </div>
 </header>
 <div class="showroom-bottom">
   <section class="showroom-car" aria-label="Vehicle selection">
     <div id="studio-caption" aria-live="polite"></div>
     <div class="showroom-selection">
       <div class="showroom-picker">
         ${this.tool('left', 'prev', 'Previous car')}
         <button class="showroom-button" data-act="picker" id="car-index" aria-expanded="false" aria-controls="car-picker">Cars</button>
         ${this.tool('right', 'next', 'Next car')}
         <div id="car-picker" class="showroom-car-list" hidden></div>
       </div>
       <div id="telemetry"></div>
     </div>
     <div class="showroom-secondary"><span class="showroom-orbit">${icon('orbit', 14)} Drag to look around</span>
       <details class="showroom-performance"><summary>Car stats</summary><div id="showroom-stats" class="stat-list"></div></details>
     </div>
   </section>
   <div class="head-actions showroom-race">
     <div class="showroom-race-options">
       <button class="showroom-button" data-act="setup" id="selected-circuit" aria-haspopup="dialog"></button>
       <button class="showroom-button multiplayer" data-act="lobby" aria-label="Multiplayer">${icon('users', 19)} <span>Multiplayer</span></button>
     </div>
     <button class="primary start-button showroom-start" data-act="start"></button>
   </div>
 </div>
 <dialog class="pit-dialog showroom-setup" id="race-setup" aria-labelledby="setup-title">
   <header class="dialog-head"><h2 id="setup-title">Race setup</h2><button class="tool" data-act="close-setup" data-close aria-label="Close">${icon('close')}</button></header>
   <div class="dialog-content"><div class="track-tiles" id="track-tiles"></div><div class="race-options" id="race-options"></div>
     <div class="dialog-actions"><button class="primary" data-act="close-setup">Done ${icon('check', 16)}</button></div>
   </div>
 </dialog>
 </div>`
    this.setup = root.querySelector<HTMLDialogElement>('#race-setup')!
    root.addEventListener('click', this.click)
    root.addEventListener('change', (e) => {
      const el = e.target as HTMLSelectElement
      if (el.dataset.field) {
        const field = el.dataset.field
        this.onAction(
          field,
          field === 'difficulty' ? el.value : Number(el.value),
        )
        this.setup.querySelector<HTMLElement>(`[data-field="${CSS.escape(field)}"]`)?.focus()
      }
    })
    this.update(model)
  }
  private tool(iconName: string, action: string, label: string) {
    return `<button data-act="${action}" class="showroom-button showroom-tool" aria-label="${label}" title="${label}">${icon(iconName, 20)}</button>`
  }
  private click = (event: MouseEvent) => {
    const el = (event.target as Element).closest<HTMLElement>('[data-act]')
    if (!el) return
    const act = el.dataset.act!,
      m = this.model
    if (act === 'setup' || act === 'close-setup') {
      if (act === 'setup') this.setup.showModal()
      else this.setup.close()
      return
    }
    if (act === 'picker') {
      this.picksOpen = !this.picksOpen
      this.update(m)
      return
    }
    if (act === 'prev' || act === 'next') {
      const i = m.cars.findIndex((c) => c.id === m.car)
      this.onAction(
        'car',
        m.cars[(i + (act === 'prev' ? -1 : 1) + m.cars.length) % m.cars.length]
          .id,
      )
      return
    }
    if (act === 'car') {
      this.picksOpen = false
    }
    this.onAction(act, el.dataset.value)
    if (act === 'track' || act === 'paint') {
      const value = CSS.escape(el.dataset.value ?? '')
      this.root.querySelector<HTMLElement>(`[data-act="${act}"][data-value="${value}"]`)?.focus()
    }
    if (act === 'car') this.root.querySelector<HTMLElement>('#car-index')?.focus()
  }
  update(m: MenuModel) {
    this.model = m
    const car = m.cars.find((c) => c.id === m.car) ?? m.cars[0],
      track = m.tracks.find((t) => t.id === m.track) ?? m.tracks[0]
    if (!car || !track) return
    const own = m.unlocked.includes(car.id) || m.devUnlock
    const set = (id: string, html: string) => {
      this.root.querySelector('#' + id)!.innerHTML = html
    }
    set(
      'credit-balance',
      `${icon('coins', 18)} <strong>${m.credits.toLocaleString()}</strong> <span>CR</span>`,
    )
    const mute = this.root.querySelector('[data-act="mute"]')!
    mute.innerHTML = icon(m.muted ? 'mute' : 'sound', 20)
    mute.setAttribute('aria-label', m.muted ? 'Unmute sound' : 'Mute sound')
    mute.setAttribute('title', m.muted ? 'Unmute sound' : 'Mute sound')
    set(
      'studio-caption',
      `<h1>${esc(car.name)}</h1><div class="showroom-spec"><span>${esc(car.category)}</span><span>${esc(car.drive)}</span><span>${Math.round(car.topSpeed)} KM/H</span></div>`,
    )
    set(
      'selected-circuit',
      `${icon('circuit', 19)}<span><small>Race setup</small><strong>${esc(track.name)}</strong></span>`,
    )
    this.root
      .querySelector('#car-index')!
      .setAttribute('aria-expanded', String(this.picksOpen))
    const picker = this.root.querySelector<HTMLElement>('#car-picker')!
    picker.hidden = !this.picksOpen
    if (this.picksOpen)
      picker.innerHTML = m.cars
        .map(
          (c) =>
            `<button data-act="car" data-value="${esc(c.id)}" aria-pressed="${c.id === m.car}">${esc(c.name)}${icon(m.unlocked.includes(c.id) || m.devUnlock ? 'wheel' : 'lock', 15)}</button>`,
        )
        .join('')
    const selected = paints.find(
      ([hex]) => hex.toLowerCase() === m.paint.toLowerCase(),
    )
    const choices = selected
      ? paints
      : [...paints.slice(0, 5), [m.paint, 'Custom']]
    set(
      'telemetry',
      `<div class="showroom-swatches" role="group" aria-label="Paint finish">${choices.map(([hex, label]) => `<button data-act="paint" data-value="${esc(hex)}" aria-label="${esc(label)} paint" aria-pressed="${hex.toLowerCase() === m.paint.toLowerCase()}" title="${esc(label)}" style="--swatch:${/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#aaa'}"></button>`).join('')}</div>`,
    )
    set('showroom-stats', ['Acceleration', 'Handling', 'Drift', 'Nitro'].map((label, i) => {
      const value = Math.round(Math.max(0, Math.min(100, car.stats[i + 1] ?? 0)))
      return `<div class="stat"><span>${label}</span><strong>${value}</strong><div class="meter" role="meter" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${value}"><i style="width:${value}%"></i></div></div>`
    }).join(''))
    const start = this.root.querySelector<HTMLButtonElement>('.start-button')!
    start.dataset.act = own ? 'start' : 'unlock'
    start.disabled = !own && car.price > m.credits
    start.innerHTML = own
      ? `${icon('flag', 18)} Start race ${icon('right', 16)}`
      : `${icon('lock', 16)} Unlock · ${car.price.toLocaleString()} CR`
    set(
      'track-tiles',
      m.tracks
        .map(
          (t) =>
            `<button class="track-card" data-act="track" data-value="${esc(t.id)}" aria-pressed="${track.id === t.id}"><span class="track-copy"><strong>${esc(t.name)}</strong><small>${esc(t.category)}</small></span>${route(t.points)}</button>`,
        )
        .join(''),
    )
    const diffValues =
      m.difficulty === m.difficulty.toLowerCase()
        ? ['easy', 'medium', 'hard']
        : ['Easy', 'Medium', 'Hard']
    set(
      'race-options',
      `<div class="setup-fields"><label>Laps<select data-field="laps">${optionList(
        Array.from({ length: 10 }, (_, i) => i + 1),
        m.laps,
      )}</select></label><label>AI drivers<select data-field="opponents">${optionList([1, 2, 3, 4, 5, 6, 7], m.opponents)}</select></label><label>Difficulty<select data-field="difficulty">${optionList(diffValues, m.difficulty, ['Easy', 'Medium', 'Hard'])}</select></label></div><span class="best-lap">${icon('clock', 15)} Personal best <b>${formatTime(m.bests?.[track.id])}</b></span>`,
    )
  }
  show(visible: boolean) {
    if (!visible && this.setup.open) this.setup.close()
    this.root.hidden = !visible
  }
}
