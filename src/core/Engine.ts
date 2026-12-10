export class Engine {
  private accumulator = 0
  private previous = 0
  private raf = 0
  private backgroundTimer = 0
  fps = 60
  constructor(
    private fixed: (dt: number) => void,
    private frame: (dt: number, alpha: number) => void,
  ) {}
  start() {
    this.previous = performance.now()
    document.addEventListener('visibilitychange', this.schedule)
    this.schedule()
  }
  private advance(now: number, background: boolean) {
    const raw = (now - this.previous) / 1000,
      dt = Math.min(background ? 1.25 : 0.18, Math.max(0, raw))
    this.previous = now
    if (!background) this.fps += (1 / Math.max(raw, 0.001) - this.fps) * 0.05
    this.accumulator += dt
    while (this.accumulator >= 1 / 60) {
      this.fixed(1 / 60)
      this.accumulator -= 1 / 60
    }
    if (!background) this.frame(dt, this.accumulator * 60)
  }
  private tick = (now: number) => {
    this.advance(now, false)
    this.raf = requestAnimationFrame(this.tick)
  }
  private schedule = () => {
    cancelAnimationFrame(this.raf)
    clearInterval(this.backgroundTimer)
    // Browsers suspend animation frames in background tabs. Keep the host's
    // fixed simulation and RTC clocks alive when a guest tab has focus.
    if (document.hidden)
      this.backgroundTimer = window.setInterval(
        () => this.advance(performance.now(), true),
        50,
      )
    else this.raf = requestAnimationFrame(this.tick)
  }
  dispose() {
    cancelAnimationFrame(this.raf)
    clearInterval(this.backgroundTimer)
    document.removeEventListener('visibilitychange', this.schedule)
  }
}
