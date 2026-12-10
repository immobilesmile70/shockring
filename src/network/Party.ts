import { PeerManager } from './PeerManager'
import { packSnapshot, unpackSnapshot } from './NetSync'
import { cars } from '../config/cars'
import { tracks } from '../config/tracks'
import type { Profile } from '../core/Storage'
import { LobbyUI } from '../ui/LobbyUI'
import type {
  DriveInput,
  Entrant,
  RaceOptions,
  RaceSnapshot,
} from '../core/RaceTypes'
import { idleInput } from '../core/RaceTypes'
type Member = Entrant & { ready: boolean }
export interface Grid {
  entries: Entrant[]
  track: string
  options: RaceOptions
}
export interface PartyHooks {
  prepare: (grid: Grid) => Promise<void>
  go: (time: number) => void
  state: (s: RaceSnapshot) => void
  results: (s: RaceSnapshot) => void
  abort: (reason: string) => void
  reset: (id: string) => void
  onClose: () => void
  save: () => void
}
const colors = [
  '#c0ef56',
  '#ff8650',
  '#5dc2de',
  '#dd68b1',
  '#f5cc5b',
  '#8187ed',
  '#ededdf',
  '#70d7b2',
]
const names = [
  'I. Sato',
  'M. Keller',
  'R. Silva',
  'A. Park',
  'T. Rossi',
  'N. Reyes',
  'J. Hart',
]
export function gridWithAI(humans: Entrant[], n: number): Entrant[] {
  const bots = Array.from({ length: n }, (_, i) => ({
    id: 'ai-' + i,
    name: names[i % 7],
    carId: cars[(i + 1) % 6].id,
    color: colors[(humans.length + i) % 8],
    ai: true,
  }))
  return [...humans, ...bots].slice(0, 8)
}
export class Party {
  readonly net: PeerManager
  readonly ui: LobbyUI
  private members: Member[] = []
  private chat: string[] = []
  private backfill = false
  private ready = false
  private lanUrl = ''
  private code = ''
  private status = ''
  private track: string
  private laps: number
  private loading = false
  private loaded = new Set<string>()
  private inputs = new Map<string, { value: DriveInput; time: number }>()
  private clockOffset = 0
  rtt = 0
  private timer = 0
  constructor(
    private profile: Profile,
    private hooks: PartyHooks,
  ) {
    this.track = profile.track
    this.laps = profile.laps
    this.ui = new LobbyUI((a, v) => {
      this.action(a, v).catch((e) => this.notice(e.message))
    })
    this.net = new PeerManager({
      room: (host, room, lanUrl) => {
        this.lanUrl = lanUrl
        this.status = host ? 'Waiting for drivers…' : 'Connecting to host…'
        this.members = host ? [this.self()] : []
        this.net.room = room
        this.draw()
      },
      open: () => {
        if (this.host) {
          this.status = 'Driver connected.'
          this.draw()
        } else {
          this.status = 'Connected'
          this.net.send('events', { type: 'hello', ...this.self() })
          this.ping()
        }
      },
      left: (id) => {
        if (this.host) {
          this.members = this.members.filter((p) => p.id !== id)
          this.loaded.delete(id)
          this.inputs.delete(id)
          this.broadcast()
          this.maybeGo()
        } else {
          const active = this.net.busy
          this.leave()
          if (active) this.hooks.abort('The host left the race.')
          else this.notice('The host left the room.')
        }
      },
      error: (m) => this.notice(m),
      receive: (id, lane, m) => this.receive(id, lane, m),
    })
  }
  get host() {
    return this.net.isHost
  }
  get connected() {
    return !!this.net.room
  }
  get id() {
    return this.net.id
  }
  get humanIds() {
    return this.members.map((r) => r.id)
  }
  private self(): Member {
    return {
      id: this.net.id,
      name: this.profile.name || 'Driver',
      carId: this.owned().some((c) => c.id === this.profile.car)
        ? this.profile.car
        : cars[0].id,
      color: this.profile.paint,
      ready: this.ready || this.host,
    }
  }
  private owned() {
    return cars.filter(
      (c) =>
        this.profile.unlocked.includes(c.id) || this.profile.settings.devUnlock,
    )
  }
  open() {
    if (!this.connected) {
      this.track = this.profile.track
      this.laps = this.profile.laps
    }
    this.ui.open()
    this.draw()
  }
  private notice(message: string) {
    this.status = message
    this.draw()
  }
  private draw() {
    this.ui.update({
      room: this.net.room,
      joined: this.connected,
      host: this.host,
      name: this.profile.name,
      ready: this.ready,
      online: this.net.online,
      backfill: this.backfill,
      car: this.self().carId,
      cars: this.owned(),
      tracks,
      track: this.track,
      laps: this.laps,
      lanUrl: this.lanUrl,
      code: this.code,
      status: this.status,
      chat: this.chat,
      roster: this.members.map((p) => ({
        name: p.name,
        car: cars.find((c) => c.id === p.carId)?.name || '',
        ready: p.ready,
        host: p.id === this.net.hostId,
      })),
    })
  }
  private broadcast() {
    if (this.host)
      this.net.send('events', {
        type: 'lobby',
        members: this.members,
        chat: this.chat,
        backfill: this.backfill,
        laps: this.laps,
        track: this.track,
      })
    this.draw()
  }
  private ping() {
    if (this.connected && !this.host)
      this.net.send('events', { type: 'ping', time: Date.now() })
  }
  private updateSelf() {
    if (this.host) {
      this.members = [
        this.self(),
        ...this.members.filter((m) => m.id !== this.id),
      ]
      this.broadcast()
    } else if (this.connected)
      this.net.send('events', { type: 'hello', ...this.self() })
    this.draw()
  }
  private async action(a: string, v?: string | number | boolean) {
    if (a === 'close') {
      this.leave()
      this.hooks.onClose()
      return
    }
    if (a === 'leave') {
      this.leave()
      this.draw()
      return
    }
    if (a === 'online') {
      this.net.online = !!v
      return
    }
    if (a === 'create' || a === 'join') {
      this.net.lan(a === 'join' ? String(v) : undefined)
      this.notice('Contacting LAN relay…')
      return
    }
    if (a === 'offer' || a === 'answer') {
      this.notice('Gathering connection details…')
      this.code = await (a === 'offer'
        ? this.net.offer()
        : this.net.answer(String(v)))
      this.notice('Copy your code to the other driver.')
      return
    }
    if (a === 'accept') {
      await this.net.accept(String(v))
      this.notice('Answer accepted. Connecting…')
      return
    }
    if (a === 'name') {
      this.profile.name = String(v).trim().slice(0, 24) || 'Driver'
      this.hooks.save()
      this.updateSelf()
      return
    }
    if (a === 'car' && this.owned().some((c) => c.id === v)) {
      this.profile.car = String(v)
      this.hooks.save()
      this.updateSelf()
      return
    }
    if (a === 'ready') {
      this.ready = !!v
      this.updateSelf()
      return
    }
    if (a === 'chat') {
      const line = String(v).slice(0, 200).trim()
      if (!line) return
      if (this.host) {
        this.chat = [...this.chat, this.profile.name + ' · ' + line].slice(-20)
        this.broadcast()
      } else this.net.send('events', { type: 'chat', text: line })
      return
    }
    if (!this.host) return
    if (a === 'track' && tracks.some((t) => t.id === v)) this.track = String(v)
    if (a === 'laps') this.laps = Math.max(1, Math.min(10, Number(v) || 3))
    if (a === 'backfill') this.backfill = !!v
    if (a === 'start') {
      if (this.members.length < 2 || !this.members.every((p) => p.ready)) {
        this.notice('At least two drivers must be connected and ready.')
        return
      }
      if (this.net.busy) return
      const grid: Grid = {
        entries: gridWithAI(
          this.members,
          this.backfill ? 8 - this.members.length : 0,
        ),
        track: this.track,
        options: {
          difficulty: this.profile.difficulty,
          laps: this.laps,
          rubberBand: this.profile.settings.rubberBand,
          manual: this.profile.settings.manual,
        },
      }
      this.net.lock(true)
      this.loading = true
      this.loaded.clear()
      this.inputs.clear()
      this.net.send('events', { type: 'prepare', grid })
      await this.prepare(grid)
      return
    }
    this.broadcast()
  }
  private async prepare(grid: Grid) {
    this.ui.close()
    this.net.busy = true
    try {
      await this.hooks.prepare(grid)
      if (!this.net.busy) return
      if (this.host) {
        this.loaded.add(this.id)
        this.maybeGo()
      } else this.net.send('events', { type: 'loaded' })
    } catch (e) {
      this.net.send('events', { type: 'failed' })
      this.leave()
      this.hooks.abort(String(e))
    }
  }
  private maybeGo() {
    if (
      !this.loading ||
      !this.host ||
      !this.members.every((m) => this.loaded.has(m.id))
    )
      return
    this.loading = false
    const time = Date.now() + 3250
    this.net.send('events', { type: 'go', time })
    this.hooks.go(time)
  }
  private receive(id: string, lane: string, m: any) {
    if (this.host) {
      if (lane === 'state') {
        if (
          m.type === 'drive' &&
          m.input &&
          this.net.busy &&
          this.members.some((p) => p.id === id)
        ) {
          const input = m.input,
            bound = (n: unknown, lo: number) =>
              Math.min(1, Math.max(lo, Number(n) || 0))
          this.inputs.set(id, {
            time: performance.now(),
            value: {
              throttle: bound(input.throttle, 0),
              brake: bound(input.brake, 0),
              steer: bound(input.steer, -1),
              handbrake: !!input.handbrake,
              nitro: !!input.nitro,
              shift: this.inputs.get(id)?.value.shift || 0,
            },
          })
        }
        return
      }
      if (m.type === 'hello' && !this.net.busy) {
        let p = this.members.find((p) => p.id === id)
        if (!p) {
          if (this.members.length >= 8) return
          p = {
            id,
            name: 'Guest',
            color: colors[this.members.length],
            carId: cars[0].id,
            ready: false,
          }
          this.members.push(p)
        }
        p.name = String(m.name || 'Guest').slice(0, 24)
        p.carId = cars.find((c) => c.id === m.carId)?.id || cars[0].id
        p.color = /^#[a-f0-9]{6}$/i.test(m.color) ? m.color : p.color
        p.ready = !!m.ready
        this.broadcast()
      } else if (m.type === 'ping') {
        this.net.send(
          'events',
          { type: 'pong', time: m.time, server: Date.now() },
          id,
        )
      } else if (m.type === 'latency') {
        this.rtt = Number(m.value) || 0
      } else if (m.type === 'loaded') {
        this.loaded.add(id)
        this.maybeGo()
      } else if (m.type === 'reset' && this.net.busy) this.hooks.reset(id)
      else if (m.type === 'shift' && this.net.busy) {
        const i = this.inputs.get(id)
        if (i) i.value.shift = m.dir === -1 ? -1 : 1
      } else if (m.type === 'failed') {
        this.net.send('events', { type: 'abort' })
        this.leave()
        this.hooks.abort('A driver could not load the circuit.')
      } else if (m.type === 'chat') {
        const p = this.members.find((p) => p.id === id)
        if (p) {
          this.chat = [
            ...this.chat,
            p.name + ' · ' + String(m.text).slice(0, 200),
          ].slice(-20)
          this.broadcast()
        }
      }
      return
    }
    if (id !== this.net.hostId) return
    if (lane === 'state') {
      if (m.type === 'snapshot' && this.net.busy) {
        const s = unpackSnapshot(m.data)
        if (s) this.hooks.state(s)
      }
      return
    }
    if (m.type === 'lobby') {
      this.members = m.members
      this.track = m.track
      this.laps = m.laps
      this.backfill = m.backfill
      this.chat = m.chat
      this.draw()
    }
    if (m.type === 'pong') {
      this.rtt = Date.now() - m.time
      this.clockOffset = m.server - m.time - this.rtt / 2
      this.net.send('events', { type: 'latency', value: this.rtt })
    }
    if (m.type === 'prepare') void this.prepare(m.grid)
    if (m.type === 'go') this.hooks.go(m.time - this.clockOffset)
    if (m.type === 'result') {
      this.net.busy = false
      this.hooks.results(m.snapshot)
    }
    if (m.type === 'abort') {
      this.leave()
      this.hooks.abort('The race was cancelled.')
    }
  }
  input(value: DriveInput) {
    this.net.send('state', { type: 'drive', input: value })
    if (value.shift)
      this.net.send('events', { type: 'shift', dir: value.shift })
  }
  hostInputs() {
    const result: Record<string, DriveInput> = {}
    for (const [id, i] of this.inputs) {
      result[id] = performance.now() - i.time < 900 ? { ...i.value } : idleInput
      i.value.shift = 0
    }
    return result
  }
  tick(dt: number) {
    this.timer += dt
    if (this.timer > 1.5) {
      this.timer = 0
      this.ping()
    }
  }
  reset() {
    this.net.send('events', { type: 'reset' })
  }
  snapshot(data: RaceSnapshot) {
    this.net.send('state', { type: 'snapshot', data: packSnapshot(data) })
  }
  finish(s: RaceSnapshot) {
    this.net.send('events', { type: 'result', snapshot: s })
    this.net.lock(false)
    this.ready = false
    this.members.forEach((p) => (p.ready = p.id === this.id))
    this.broadcast()
  }
  rematch() {
    this.net.busy = false
    this.ready = false
    this.updateSelf()
    this.open()
  }
  leave() {
    this.net.close()
    this.members = []
    this.chat = []
    this.code = ''
    this.status = ''
    this.lanUrl = ''
    this.loaded.clear()
    this.inputs.clear()
    this.ready = false
    this.loading = false
    this.rtt = 0
    this.clockOffset = 0
  }
}
