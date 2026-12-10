import type { DriveInput } from '../core/RaceTypes'
export const defaultKeys: Record<string, string[]> = {
  accelerate: ['KeyW', 'ArrowUp'],
  brakeReverse: ['KeyS', 'ArrowDown'],
  steerLeft: ['KeyA', 'ArrowLeft'],
  steerRight: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  nitro: ['ShiftLeft'],
  shiftUp: ['KeyE'],
  shiftDown: ['KeyQ'],
  cameraCycle: ['KeyC'],
  lookBack: ['KeyB'],
  resetCar: ['KeyR'],
  pause: ['Escape'],
}
export const defaultPad: Record<string, number> = {
  accelerate: 7,
  brakeReverse: 6,
  handbrake: 0,
  nitro: 1,
  shiftUp: 5,
  shiftDown: 4,
  cameraCycle: 3,
  lookBack: 2,
  resetCar: 8,
  pause: 9,
  steerLeft: 14,
  steerRight: 15,
}
export class InputManager {
  private held = new Set<string>()
  private touch: Record<string, number> = {}
  private last: Record<string, boolean> = {}
  private edges = new Set<string>()
  enabled = false
  constructor(
    public keys: Record<string, string[]>,
    public pad: Record<string, number>,
    public deadzone: number,
  ) {
    window.addEventListener('keydown', (e) => {
      if (
        !this.enabled ||
        document.querySelector('dialog[open]') ||
        (e.target as HTMLElement).matches('input,textarea,select')
      )
        return
      if (Object.values(this.keys).some((list) => list.includes(e.code))) {
        e.preventDefault()
        this.held.add(e.code)
      }
    })
    window.addEventListener('keyup', (e) => this.held.delete(e.code))
    window.addEventListener('blur', () => this.clear())
  }
  clear() {
    this.held.clear()
    this.touch = {}
    this.edges.clear()
    this.last = {}
  }
  virtual(action: string, value: number) {
    this.touch[action] = value
  }
  rebind(action: string, code: string) {
    const old = this.keys[action][0]
    for (const key in this.keys) {
      if (key === action) continue
      this.keys[key] = this.keys[key].map((item) =>
        item === code ? old : item,
      )
    }
    this.keys[action] = [code]
  }
  rebindPad(action: string, button: number) {
    const old = this.pad[action]
    for (const key in this.pad)
      if (this.pad[key] === button) this.pad[key] = old
    this.pad[action] = button
  }
  private values: Record<string, number> = {}
  poll() {
    let pad: Gamepad | undefined
    try {
      pad = Array.from(navigator.getGamepads?.() ?? []).find(
        (v): v is Gamepad => !!v?.connected,
      )
    } catch {
      /* gamepads require browser permission in some contexts */
    }
    for (const a of Object.keys(defaultKeys)) {
      const v = this.enabled
        ? Math.max(
            this.keys[a]?.some((k) => this.held.has(k)) ? 1 : 0,
            this.touch[a] || 0,
            pad?.buttons[this.pad[a]]?.value || 0,
          )
        : 0
      this.values[a] = v
      if (v > 0.4 && !this.last[a]) this.edges.add(a)
      this.last[a] = v > 0.4
    }
    const raw = pad?.axes[0] || 0
    this.axis =
      this.enabled && Math.abs(raw) > this.deadzone
        ? ((Math.abs(raw) - this.deadzone) / (1 - this.deadzone)) *
          Math.sign(raw)
        : 0
  }
  private axis = 0
  take(a: string) {
    return this.edges.delete(a)
  }
  get lookBack() {
    return !!this.values.lookBack
  }
  drive(): DriveInput {
    return {
      throttle: this.values.accelerate || 0,
      brake: this.values.brakeReverse || 0,
      steer: Math.max(
        -1,
        Math.min(
          1,
          (this.values.steerRight || 0) -
            (this.values.steerLeft || 0) +
            this.axis,
        ),
      ),
      nitro: !!this.values.nitro,
      handbrake: !!this.values.handbrake,
      shift: this.take('shiftUp') ? 1 : this.take('shiftDown') ? -1 : 0,
    }
  }
}
