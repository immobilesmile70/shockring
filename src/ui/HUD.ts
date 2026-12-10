import { esc, formatTime, icon, openDialog } from './dom'
import { Minimap, type MapMarker } from './Minimap'
export interface HUDData {
  speed: number
  rpm: number
  gear: number
  nitro: number
  position: number
  totalCars: number
  lap: number
  laps: number
  current: number
  best: number
  total: number
  split?: number
  drift?: number
  wrongWay?: boolean
  units?: string
  markers?: MapMarker[]
  performance?: string
}
export class HUD {
  private root = document.querySelector<HTMLElement>('#hud-root')!
  private map?: Minimap
  private el: Record<string, HTMLElement> = {}
  private pauseDialog?: HTMLDialogElement
  private finishAt?: number
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  constructor(private action: (action: string) => void) {
    this.root.addEventListener('click', (e) => {
      const el = (e.target as Element).closest<HTMLElement>('[data-hud-act]')
      if (el) this.action(el.dataset.hudAct!)
    })
  }
  open(points: [number, number][], name: string) {
    this.finishAt = undefined
    this.root.hidden = false
    this.root.classList.add('racing')
    this.root.innerHTML = `<div class="race-top"><div class="race-position panel"><label>POSITION</label><strong data-read="position"></strong><small data-read="grid"></small></div><div class="race-lap panel"><label>LAP</label><strong data-read="lap"></strong><small data-read="laps"></small></div><div class="race-location panel">${icon('circuit', 17)} ${esc(name)}</div></div>
 <div class="race-tools"><button class="tool" aria-label="Cycle camera" data-hud-act="cameraCycle">${icon('camera')}</button><button class="tool" aria-label="Reset car" data-hud-act="resetCar">${icon('rotate')}</button><button class="tool" aria-label="Pause race" data-hud-act="pause">${icon('pause')}</button></div>
 <div class="timing panel"><div>Lap <b data-read="current"></b></div><div>Best <b data-read="best"></b></div><div>Total <b data-read="total"></b></div><div>Split <b data-read="split"></b></div></div>
 <div class="countdown" data-read="start" hidden><div class="grid-lights" aria-hidden="true"><i></i><i></i><i></i></div><strong data-read="countdown" role="status"></strong></div>
 <div class="finish-banner" data-read="finish" role="status" hidden><i class="finish-checks" aria-hidden="true"></i><div><strong>Finished</strong><span data-read="classification"></span></div></div>
 <div class="race-alert" data-read="alert"></div><div class="perf-read" data-read="perf"></div>
 <div class="map-box"><canvas aria-label="Circuit minimap"></canvas></div><div class="instruments panel"><div class="rpm-strip"><i data-read="rpm"></i></div><div class="dials"><div><strong data-read="speed"></strong><label data-read="units"></label></div><div class="gear"><strong data-read="gear"></strong><label>GEAR</label></div></div><div class="boost-line"><label>NITRO</label><div><i data-read="nitro"></i></div></div></div>`
    this.el = Object.fromEntries(
      Array.from(
        this.root.querySelectorAll<HTMLElement>('[data-read]'),
        (node) => [node.dataset.read!, node],
      ),
    )
    this.map = new Minimap(this.root.querySelector('canvas')!, points)
  }
  startSignal(label: string) {
    if (this.finishAt !== undefined) return
    const { start, countdown } = this.el
    start.hidden = !label
    countdown.textContent = label
    start.classList.toggle('launch', label === 'GO!')
    const lit = label === 'GO!' ? 3 : 4 - Number(label)
    start.querySelectorAll('.grid-lights i').forEach((light, index) =>
      light.classList.toggle('lit', index < lit),
    )
    if (label && !this.reducedMotion.matches)
      countdown.animate([
        { opacity: 0, transform: 'translateY(8px) scale(1.1)' },
        { opacity: 1, transform: 'none' },
      ], { duration: 190, easing: 'ease-out' })
  }
  showFinish(rank: number, time: number) {
    this.finishAt ??= performance.now()
    this.el.start.hidden = true
    const classification = 'P' + rank + ' · ' + formatTime(time)
    if (this.el.classification.textContent !== classification)
      this.el.classification.textContent = classification
    this.el.finish.hidden = false
    return Math.max(0, 1600 - (performance.now() - this.finishAt))
  }
  update(data: HUDData) {
    if (!this.map) return
    const txt = (key: string, value: string | number) => {
      if (this.el[key].textContent !== String(value))
        this.el[key].textContent = String(value)
    }
    txt(
      'speed',
      Math.round(Math.abs(data.speed) * (data.units === 'mph' ? 0.621371 : 1)),
    )
    txt('units', data.units === 'mph' ? 'MPH' : 'KM/H')
    txt('gear', data.gear < 0 ? 'R' : data.gear === 0 ? 'N' : data.gear)
    txt('position', data.position)
    txt('grid', '/ ' + data.totalCars)
    txt('lap', Math.min(data.laps, data.lap))
    txt('laps', '/ ' + data.laps)
    for (const k of ['current', 'best', 'total'] as const)
      txt(k, formatTime(data[k]))
    txt(
      'split',
      Number.isFinite(data.split)
        ? ((data.split ?? 0) >= 0 ? '+' : '−') +
            Math.abs(data.split!).toFixed(2)
        : '—',
    )
    txt(
      'alert',
      data.wrongWay
        ? 'Wrong way'
        : data.drift && data.drift >= 1
          ? 'Drift +' + Math.floor(data.drift)
          : '',
    )
    txt('perf', data.performance ?? '')
    this.el.rpm.style.transform = `scaleX(${Math.max(0, Math.min(1, data.rpm / 8000))})`
    this.el.rpm.classList.toggle('redline', data.rpm > 7100)
    this.el.nitro.style.transform = `scaleX(${Math.max(0, Math.min(1, data.nitro))})`
    this.map.draw(data.markers ?? [])
  }
  pause(onResume: () => void, onGarage: () => void) {
    let decided = false
    const d = openDialog(
      'Race paused',
      `<div class="dialog-actions"><button class="secondary" data-garage>Return to garage</button><button class="primary" data-resume>Resume race ${icon('arrow', 16)}</button></div>`,
      () => {
        if (!decided && this.pauseDialog === d) onResume()
        this.pauseDialog = undefined
      },
    )
    this.pauseDialog = d
    d.querySelector('[data-resume]')!.addEventListener('click', () => {
      decided = true
      d.close()
      onResume()
    })
    d.querySelector('[data-garage]')!.addEventListener('click', () => {
      decided = true
      d.close()
      onGarage()
    })
  }
  closePause() {
    this.pauseDialog?.close()
    this.pauseDialog = undefined
  }
  close() {
    this.closePause()
    this.root.innerHTML = ''
    this.root.hidden = true
    this.root.classList.remove('racing')
    this.map = undefined
  }
}
