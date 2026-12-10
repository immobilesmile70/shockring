import { icon } from './dom'
export class MobileControls {
  private root = document.createElement('div')
  private fingers = new Map<number, string>()
  private padPointer: number | null = null
  constructor(private onInput: (action: string, value: number) => void) {
    this.root.className = 'touch-ctl'
    this.root.hidden = true
    document.body.append(this.root)
    const steer = (el: HTMLElement, event: PointerEvent) => {
      const r = el.getBoundingClientRect(),
        v = Math.max(
          -1,
          Math.min(1, (2 * (event.clientX - r.left)) / r.width - 1),
        )
      this.onInput('steerLeft', Math.max(0, -v))
      this.onInput('steerRight', Math.max(0, v))
      el.style.setProperty('--knob', String(50 + v * 36) + '%')
    }
    this.root.addEventListener('pointerdown', (e) => {
      const el = (e.target as Element).closest<HTMLElement>('[data-drive]')
      if (!el) return
      const action = el.dataset.drive!
      if (action === 'pad' && this.padPointer !== null) return
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      this.fingers.set(e.pointerId, action)
      el.classList.add('held')
      if (action === 'pad') {
        this.padPointer = e.pointerId
        steer(el, e)
      } else this.onInput(action, 1)
    })
    this.root.addEventListener('pointermove', (e) => {
      if (this.padPointer === e.pointerId)
        steer(this.root.querySelector('[data-drive="pad"]')!, e)
    })
    const release = (e: PointerEvent) => {
      const a = this.fingers.get(e.pointerId)
      if (!a) return
      this.fingers.delete(e.pointerId)
      if (Array.from(this.fingers.values()).includes(a)) return
      const el = this.root.querySelector<HTMLElement>(`[data-drive="${a}"]`)
      el?.classList.remove('held')
      if (a === 'pad') {
        this.onInput('steerLeft', 0)
        this.onInput('steerRight', 0)
        this.padPointer = null
        el?.style.setProperty('--knob', '50%')
      } else this.onInput(a, 0)
    }
    for (const event of [
      'pointerup',
      'pointercancel',
      'lostpointercapture',
    ] as const)
      this.root.addEventListener(event, release)
    window.addEventListener('blur', () => this.release())
  }
  private release() {
    for (const action of this.fingers.values()) {
      if (action === 'pad') {
        this.onInput('steerLeft', 0)
        this.onInput('steerRight', 0)
      } else this.onInput(action, 0)
    }
    this.fingers.clear()
    this.padPointer = null
    this.root
      .querySelectorAll('.held')
      .forEach((el) => el.classList.remove('held'))
  }
  show(mode: string, layout: string) {
    this.hide()
    if (
      mode === 'off' ||
      (mode === 'auto' &&
        navigator.maxTouchPoints === 0 &&
        !matchMedia('(pointer:coarse)').matches)
    )
      return
    const b = (act: string, label: string, content?: string) =>
      `<button data-drive="${act}" aria-label="${label}">${content ?? label}</button>`
    this.root.innerHTML = `<div class="touch-left">${layout === 'pad' ? b('pad', 'Virtual steering pad', '<span></span>') : b('steerLeft', 'Steer left', icon('left')) + b('steerRight', 'Steer right', icon('right'))}</div><div class="touch-right">${b('handbrake', 'Drift')}${b('nitro', 'Nitro')}${b('brakeReverse', 'Brake')}${b('accelerate', 'Gas')}</div>`
    this.root.hidden = false
    document.body.classList.add('touch-enabled')
  }
  hide() {
    this.release()
    this.root.hidden = true
    document.body.classList.remove('touch-enabled')
  }
}
