import type { CarState } from '../core/RaceTypes'
import type { EnginePack } from '../config/cars'

const packs = ['Sport1', 'Sport2', 'Bass', 'Muscle'] as const
const effectsLoops = ['turbo/Turbo.WAV', 'turbo/NOS.wav', 'misc/Brakes.wav']
const effects = [
  'drift/AsphaltSkid.wav', 'drift/AsphaltSkid2.wav',
  'turbo/TurboBlow1.wav', 'turbo/TurboBlow2.wav',
  'exhaust/ExhaustFire1.wav', 'exhaust/ExhaustFire2.wav',
]
const centers = [900, 2600, 4700, 6800, 2600, 4700, 6800]
type Voice = { source: AudioBufferSourceNode; level: GainNode }

function engineFiles(pack: EnginePack) {
  const stages = pack === 'Muscle'
    ? ['Idle', 'Low', 'High', 'High', 'Off', 'Off', 'Off']
    : ['Idle', 'Low', 'Med', 'High', 'Low_Off', 'Med_Off', 'High_Off']
  return stages.map((stage) => `engine/${pack}/${pack}_${stage}.wav`)
}

export class CarSamples {
  private readonly voices = new Map<string, Voice[]>()
  private previous?: CarState
  private skid?: AudioBufferSourceNode
  private skidVariant = 0
  private variant = 0

  constructor(
    private readonly ctx: AudioContext, private readonly output: AudioNode,
    private readonly banks: Map<EnginePack, (AudioBuffer | undefined)[]>,
    private readonly shared: (AudioBuffer | undefined)[],
  ) {}

  static async load(ctx: AudioContext, output: AudioNode, decode: (path: string) => Promise<AudioBuffer | undefined>) {
    const files = Array.from(new Set([...packs.flatMap(engineFiles), ...effectsLoops, ...effects]))
    const decoded = new Map(await Promise.all(files.map(async (file) =>
      [file, await decode('sfx/car/' + file)] as const,
    )))
    const shared = [...effectsLoops, ...effects].map((file) => decoded.get(file))
    const banks = new Map<EnginePack, (AudioBuffer | undefined)[]>()
    for (const pack of packs) {
      const engine = engineFiles(pack).map((file) => decoded.get(file))
      if (engine.every(Boolean)) banks.set(pack, [...engine, ...shared.slice(0, 3)])
    }
    if (banks.size) return new CarSamples(ctx, output, banks, shared)
  }

  update(player?: CarState, nearby: readonly CarState[] = [], engines?: ReadonlyMap<string, EnginePack>) {
    const t = this.ctx.currentTime
    const active = new Set<string>()
    if (player) for (const car of [player, ...nearby]) {
      const distance = Math.hypot(car.position[0] - player.position[0], car.position[2] - player.position[2])
      if (distance > 42) continue
      const local = car.id === player.id
      const engine = engines?.get(car.id) ?? 'Sport1'
      const bank = this.banks.get(engine) ?? this.banks.values().next().value!
      active.add(car.id)
      const volume = local ? 1 : 0.67 * Math.min(1, (42 - distance) / 8) / (1 + distance * 0.15)
      const throttle = Math.max(0, Math.min(1, car.throttle))
      const rpm = Math.max(900, car.rpm)
      const stage = rpm < 2600 ? (rpm - 900) / 1700 : 1 + (rpm - 2600) / 2100
      const wet = 0.10 + throttle * 0.90
      let channels = this.voices.get(car.id)
      if (!channels) {
        channels = Array.from({ length: local ? bank.length : 7 }, (_, i) => {
          const source = this.ctx.createBufferSource(), level = this.ctx.createGain()
          source.buffer = bank[i] ?? null
          source.loop = true
          level.gain.value = 0
          source.connect(level).connect(this.output)
          source.start()
          return { source, level }
        })
        this.voices.set(car.id, channels)
      }
      channels.forEach(({ source, level }, i) => {
        const band = i < 4 ? i : i - 3
        let weight = Math.max(0, 1 - Math.abs(Math.min(3, stage) - band))
        if (i > 0) weight *= i < 4 ? wet : 1 - wet
        if (i >= 7) weight = i === 7 ? throttle * Math.min(1, rpm / 7200) * 0.20 :
          i === 8 ? (car.boosting ? 0.5 : 0) : car.speed > 15 ? car.brake * 0.24 : 0
        if (i < 7) {
          const reference = engine === 'Muscle' && i >= 4
            ? 3900 : engine === 'Muscle' && i === 2 ? 5600 : centers[i]
          source.playbackRate.setTargetAtTime(Math.max(0.63, Math.min(1.43, rpm / reference)), t, 0.055)
        }
        level.gain.setTargetAtTime(volume * weight, t, 0.065)
      })
    }
    for (const [id, channels] of this.voices) {
      if (active.has(id)) continue
      for (const { source, level } of channels) {
        level.gain.setTargetAtTime(0, t, 0.03)
        source.stop(t + 0.14)
        source.onended = () => { source.disconnect(); level.disconnect() }
      }
      this.voices.delete(id)
    }
    if (player?.drifting && !this.skid) {
      this.skid = this.play(3 + this.skidVariant++ % 2, 0.45, true)
    } else if (!player?.drifting && this.skid) {
      this.skid.stop()
      this.skid = undefined
    }
    if (player && this.previous && this.previous.id === player.id) {
      if (this.previous.throttle > 0.63 && player.throttle < 0.28 && player.rpm > 3200)
        this.play(5 + this.variant++ % 2, 0.40)
      if (this.previous.gear > 0 && player.gear > this.previous.gear && player.speed > 15)
        this.play(7 + this.variant++ % 2, 0.45)
    }
    this.previous = player
  }

  private play(index: number, volume: number, loop = false) {
    const buffer = this.shared[index]
    if (!buffer) return
    const source = this.ctx.createBufferSource(), level = this.ctx.createGain()
    source.buffer = buffer
    source.loop = loop
    level.gain.value = volume
    source.connect(level).connect(this.output)
    source.onended = () => { source.disconnect(); level.disconnect() }
    source.start()
    return source
  }
}
