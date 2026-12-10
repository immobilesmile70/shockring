import { audioLibraryFile, audioManifest, type AudioLibrary, type Sound } from '../config/audio'
import { engineWave, effect, noise, tone } from './ProceduralAudio'
import type { CarState } from '../core/RaceTypes'
import type { UISettings } from '../ui/SettingsModal'
import { ShuffleQueue } from './ShuffleQueue'
import { CarSamples } from './CarSamples'
import { cars, type EnginePack } from '../config/cars'

type Scene = 'menu' | 'race'
type MotorId = 'engineLoop' | 'tireScreech' | 'nitroLoop' | 'wind'
type Motor = {
  voice: AudioBufferSourceNode | OscillatorNode
  gain: GainNode
  filter: BiquadFilterNode
  second?: OscillatorNode
  exhaustGain?: GainNode
}
const cylinders: Record<string, number> = {
  'apex-hatch': 4,
  'tarmac-rally': 4,
  'veloce-gt': 6,
  'iron-drift-v8': 8,
  'circuit-rs': 6,
  'hyperion-x': 10,
}
const assetUrl = (path: string) => import.meta.env.BASE_URL + path

export class AudioManager {
  private ctx?: AudioContext
  private master?: GainNode
  private sfx?: GainNode
  private music?: GainNode
  private track?: HTMLAudioElement
  private trackUrl?: string
  private scene: Scene = 'menu'
  private library?: AudioLibrary
  private playlist = new ShuffleQueue<string>([])
  private crashes = new ShuffleQueue<AudioBuffer>([])
  private readonly failedTracks = new Set<string>()
  private readonly clips = new Map<Sound, AudioBuffer>()
  private readonly motors = new Map<MotorId, Motor>()
  private readonly abort = new AbortController()
  private noiseBuffer?: AudioBuffer
  private timer?: number
  private firing = 4
  private carSamples?: CarSamples
  private engines = new Map<string, EnginePack>()
  private lastGear = 0
  private lastImpact = 0
  private impactPeak = 0
  private crashLatch = false

  constructor(private settings: UISettings) {
    void fetch(assetUrl(audioLibraryFile), { signal: this.abort.signal })
      .then((response) => response.ok ? response.json() as Promise<AudioLibrary> : undefined)
      .then((library) => {
        if (!library || this.abort.signal.aborted) return
        this.library = library
        this.playlist = new ShuffleQueue(library.race)
        this.syncMusic(true)
        if (this.ctx) void this.loadCrashes(this.ctx)
      })
      .catch(() => {})
  }

  async unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume()
      this.syncMusic()
      return
    }
    const c = new AudioContext()
    this.ctx = c
    const compressor = c.createDynamicsCompressor()
    compressor.threshold.value = -10
    compressor.knee.value = 18
    compressor.ratio.value = 4
    compressor.attack.value = 0.004
    compressor.release.value = 0.16
    this.master = c.createGain()
    this.sfx = c.createGain()
    this.music = c.createGain()
    this.sfx.connect(compressor)
    this.music.connect(compressor)
    compressor.connect(this.master).connect(c.destination)
    this.track = new Audio()
    this.track.preload = 'auto'
    c.createMediaElementSource(this.track).connect(this.music)
    this.track.onended = () => this.syncMusic(true)
    this.track.onerror = () => {
      if (this.trackUrl) this.failedTracks.add(this.trackUrl)
      this.syncMusic(true)
    }
    this.apply(this.settings)

    const buffer = this.noiseBuffer = noise(c)
    for (const id of ['engineLoop', 'tireScreech', 'nitroLoop', 'wind'] as const) {
      const gain = c.createGain(), filter = c.createBiquadFilter()
      gain.gain.value = 0
      filter.connect(gain).connect(this.sfx)
      if (id === 'engineLoop') {
        const voice = c.createOscillator(), second = c.createOscillator()
        voice.setPeriodicWave(engineWave(c))
        voice.frequency.value = 38
        second.setPeriodicWave(engineWave(c, true))
        second.frequency.value = 23
        const rumble = c.createGain()
        const exhaust = c.createBiquadFilter()
        exhaust.type = 'lowpass'
        exhaust.frequency.value = 420
        exhaust.Q.value = 0.65
        rumble.gain.value = 0.78
        second.connect(exhaust).connect(rumble).connect(gain)
        voice.connect(filter)
        filter.type = 'lowpass'
        filter.frequency.value = 320
        voice.start()
        second.start()
        this.motors.set(id, { voice, gain, filter, second, exhaustGain: rumble })
      } else {
        const voice = c.createBufferSource()
        voice.buffer = buffer
        voice.loop = true
        filter.type = 'bandpass'
        filter.frequency.value = id === 'tireScreech' ? 2100 : id === 'wind' ? 430 : 750
        filter.Q.value = id === 'tireScreech' ? 2.8 : 0.64
        voice.connect(filter)
        voice.start()
        this.motors.set(id, { voice, gain, filter })
      }
    }
    let beat = 0
    this.timer = window.setInterval(() => {
      if (!this.music || !this.track?.paused || !this.musicOn || c.state !== 'running') return
      const race = this.scene === 'race'
      const root = (race ? [55, 49, 65.41, 58.27] : [55, 55, 65.41, 49])[Math.floor(beat / 8) % 4]
      if (beat % 2 === 0) tone(c, this.music, root, 0.17, 'triangle', 0.12)
      tone(c, this.music, root * [4, 6, 8, 5][beat % 4], 0.13, 'sine', race ? 0.046 : 0.031)
      beat++
    }, 225)
    if (this.library) void this.loadCrashes(c)
    void CarSamples.load(c, this.sfx, (url) => this.decode(c, assetUrl(url))).then((bank) => {
      if (!this.abort.signal.aborted) this.carSamples = bank
    })
    await c.resume()
    await Promise.all(Object.entries(audioManifest).map(async ([key, item]) => {
      const id = key as Sound
      if (!item.url || id === 'bgMusic') return
      const buffer = await this.decode(c, item.url)
      if (!buffer) return
      this.clips.set(id, buffer)
      const motor = this.motors.get(id as MotorId)
      if (motor) {
        const source = c.createBufferSource()
        source.loop = true
        source.buffer = buffer
        motor.voice.stop()
        motor.voice.disconnect()
        motor.second?.stop()
        motor.second?.disconnect()
        motor.second = undefined
        motor.voice = source
        source.connect(motor.gain)
        source.start()
      }
    }))
  }

  private async decode(ctx: AudioContext, url: string) {
    try {
      const response = await fetch(url, { signal: this.abort.signal })
      if (!response.ok) return
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer())
      if (!this.abort.signal.aborted) return buffer
    } catch { /* Procedural audio covers unavailable or unsupported clips. */ }
  }

  private async loadCrashes(ctx: AudioContext) {
    const clips = await Promise.all((this.library?.crash ?? []).map((url) => this.decode(ctx, assetUrl(url))))
    this.crashes = new ShuffleQueue(clips.filter((clip): clip is AudioBuffer => Boolean(clip)))
  }

  private get musicOn() {
    return this.settings.musicEnabled && this.settings.music > 0 && !this.settings.mute
  }

  setScene(scene: Scene) {
    if (scene === this.scene) return
    this.scene = scene
    this.syncMusic(true)
  }

  private syncMusic(next = false) {
    const track = this.track
    if (!track || this.abort.signal.aborted) return
    if (next || !this.trackUrl) {
      let url: string | undefined
      if (this.scene === 'menu') {
        const menu = this.library?.menu[0]
        if (menu) url = assetUrl(menu)
      } else {
        for (let i = 0; i < (this.library?.race.length ?? 0) * 2; i++) {
          const item = this.playlist.next()
          if (item && !this.failedTracks.has(assetUrl(item))) {
            url = assetUrl(item)
            break
          }
        }
      }
      if (url && this.failedTracks.has(url)) url = undefined
      const legacy = audioManifest.bgMusic.url
      if (!url && legacy && !this.failedTracks.has(legacy)) url = legacy
      track.loop = this.scene === 'menu' || url === legacy
      if (url !== this.trackUrl) {
        this.trackUrl = url
        if (url) track.src = url
        else {
          track.pause()
          track.removeAttribute('src')
          track.load()
        }
      } else if (url && track.ended) track.currentTime = 0
    }
    if (this.trackUrl && this.musicOn) {
      if (track.paused) void track.play().catch(() => {})
    } else track.pause()
  }

  apply(settings: UISettings) {
    this.settings = settings
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.master!.gain.setTargetAtTime(settings.mute ? 0 : settings.master * 1.14, t, 0.025)
    this.music!.gain.setTargetAtTime(this.musicOn ? settings.music : 0, t, 0.035)
    this.sfx!.gain.setTargetAtTime(settings.sfx * 1.25, t, 0.025)
    this.syncMusic()
  }

  setVehicle(id: string, entries: readonly { id: string; carId: string }[] = []) {
    this.firing = cylinders[id] ?? 4
    this.engines = new Map(entries.map((entry) => [
      entry.id, cars.find((car) => car.id === entry.carId)?.enginePack ?? 'Sport1',
    ]))
  }

  play(id: Sound, level = 1) {
    const c = this.ctx
    if (!c || !this.sfx) return
    const crash = id === 'collisionImpact' ? this.crashes.next() : undefined
    const buffer = crash ?? this.clips.get(id)
    if (!buffer) {
      effect(c, this.sfx, id, level, this.noiseBuffer)
      return
    }
    const voice = c.createBufferSource(), gain = c.createGain()
    voice.buffer = buffer
    if (crash) voice.playbackRate.value = 0.94 + Math.random() * 0.12
    gain.gain.value = level
    voice.connect(gain).connect(this.sfx)
    voice.onended = () => {
      gain.disconnect()
      voice.disconnect()
    }
    voice.start()
  }

  drive(s?: CarState, nearby: readonly CarState[] = []) {
    const c = this.ctx
    if (!c) return
    const t = c.currentTime
    this.carSamples?.update(s, nearby, this.engines)
    const speed = Math.min(1, (s?.speed ?? 0) / 220)
    for (const [id, m] of this.motors) {
      let volume = 0
      if (s && id === 'engineLoop') {
        const rpm = Math.max(720, s.rpm)
        const firing = rpm * this.firing / 120
        volume = 0.15 + 0.38 * s.throttle + speed * 0.032
        if ('frequency' in m.voice) {
          m.voice.frequency.setTargetAtTime(firing, t, 0.028)
          m.second?.frequency.setTargetAtTime(Math.max(24, firing * 0.5), t, 0.038)
          m.exhaustGain?.gain.setTargetAtTime(0.78 + s.throttle * 0.43, t, 0.045)
          m.filter.frequency.setTargetAtTime(145 + rpm * (0.056 + s.throttle * 0.125), t, 0.065)
        } else m.voice.playbackRate.setTargetAtTime(Math.max(0.38, rpm / 3300), t, 0.052)
      } else if (s && id === 'tireScreech') {
        volume = (s.drifting ? 0.33 : s.offTrack ? 0.16 : Math.max(0, s.brake - 0.68) * 0.30) * speed
        m.filter.frequency.setTargetAtTime(s.offTrack ? 690 : 1120 + speed * 1680, t, 0.045)
      } else if (s && id === 'nitroLoop') {
        volume = s.boosting ? 0.35 : 0
        m.filter.frequency.setTargetAtTime(620 + speed * 1260, t, 0.07)
      } else if (s && id === 'wind') {
        volume = 0.12 * speed ** 1.65
        m.filter.frequency.setTargetAtTime(320 + speed * 1390, t, 0.14)
      }
      m.gain.gain.setTargetAtTime(volume, t, 0.045)
      if (this.carSamples && id !== 'wind') m.gain.gain.setTargetAtTime(0, t, 0.045)
    }
    if (!s) {
      this.lastGear = 0
      this.crashLatch = false
      this.impactPeak = 0
      return
    }
    if (!this.carSamples && this.lastGear > 0 && s.gear > 0 && s.gear !== this.lastGear && s.speed > 12)
      this.play('gearShift', 0.42 + s.throttle * 0.26)
    this.lastGear = s.gear
    if (s.impact < 0.07) this.crashLatch = false
    this.impactPeak = Math.min(this.impactPeak, s.impact)
    if (s.impact > 0.13 && (!this.crashLatch || s.impact > this.impactPeak + 0.19) && t - this.lastImpact > 0.16) {
      this.play('collisionImpact', 0.22 + s.impact * 0.9)
      this.lastImpact = t
      this.impactPeak = s.impact
      this.crashLatch = true
    }
  }

  dispose() {
    this.abort.abort()
    clearInterval(this.timer)
    if (this.track) {
      this.track.onended = this.track.onerror = null
      this.track.pause()
      this.track.removeAttribute('src')
      this.track.load()
    }
    void this.ctx?.close()
  }
}
