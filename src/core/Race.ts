import { Vector3, type Object3D } from 'three'
import { cars } from '../config/cars'
import {
  nearestSample,
  trackPoint,
  wrap,
  type TrackSpec,
} from '../config/tracks'
import { PhysicsWorld } from '../physics/PhysicsWorld'
import { VehicleController } from '../physics/VehicleController'
import { TrackBuilder } from '../entities/TrackBuilder'
import { AIDriver } from '../ai/AIDriver'
import {
  idleInput,
  type CarState,
  type DriveInput,
  type Entrant,
  type RaceOptions,
  type RaceSnapshot,
} from './RaceTypes'
export * from './RaceTypes'

const minDriftSpeedMps = 15
const extremeSteerThreshold = 0.9
const autoDriftDelay = 0.2

interface Driver {
  entry: Entrant
  vehicle: VehicleController
  ai: AIDriver | null
  extremeSteerDirection: number
  extremeSteerTime: number
  sample: number
  lap: number
  nextGate: number
  lapStart: number
  bestLap: number
  bestSectors: number[]
  sectors: number[]
  split: number
  progress: number
  rank: number
  finishTime: number | null
  lastPosition: Vector3
}

export class Race {
  readonly trackGroup: TrackBuilder['group']
  readonly vehicles: Driver[] = []
  elapsed = 0
  readonly course: TrackBuilder
  private disposed = false
  private constructor(
    readonly track: TrackSpec,
    readonly options: RaceOptions,
    readonly physics: PhysicsWorld,
    entrants: Entrant[],
    model?: Object3D,
  ) {
    this.course = new TrackBuilder(track, physics, model)
    this.trackGroup = this.course.group
    const n = track.points.length
    for (const [index, entry] of entrants.entries()) {
      const spec = cars.find((c) => c.id === entry.carId) ?? cars[0]
      const sample = wrap(-2 - index * 2, n),
        lane = (index % 2 ? 1 : -1) * track.width * 0.21
      const vehicle = new VehicleController(physics, spec, entry.id)
      vehicle.place(
        trackPoint(track, sample, lane),
        track.tangents[sample],
        false,
      )
      this.vehicles.push({
        entry,
        vehicle,
        ai: entry.ai
          ? new AIDriver(
              index,
              options.difficulty,
              options.rubberBand !== false,
            )
          : null,
        extremeSteerDirection: 0,
        extremeSteerTime: 0,
        sample,
        lap: 1,
        nextGate: 0,
        lapStart: 0,
        bestLap: 0,
        bestSectors: [],
        sectors: [],
        split: 0,
        progress: (sample - n) / n,
        rank: index + 1,
        finishTime: null,
        lastPosition: new Vector3().copy(vehicle.body.translation()),
      })
    }
    physics.step()
  }

  static async create(
    track: TrackSpec,
    entrants: Entrant[],
    options: RaceOptions,
    optionalTrackModel?: Object3D,
  ) {
    return new Race(
      track,
      options,
      await PhysicsWorld.create(),
      entrants.slice(0, 8),
      optionalTrackModel,
    )
  }
  reset(id: string, sample?: number) {
    const d = this.vehicles.find((r) => r.entry.id === id)
    if (!d || d.finishTime !== null) return
    d.sample = sample ?? nearestSample(this.track, d.vehicle.body.translation())
    const lane =
      (this.vehicles.indexOf(d) % 2 ? 1 : -1) * this.track.width * 0.15
    d.vehicle.place(
      trackPoint(this.track, d.sample, lane),
      this.track.tangents[d.sample],
      true,
    )
    d.extremeSteerDirection = 0
    d.extremeSteerTime = 0
    d.lastPosition.copy(d.vehicle.body.translation())
  }
  private playerInput(d: Driver, input: DriveInput, dt: number): DriveInput {
    const fastEnough = d.vehicle.speedMps >= minDriftSpeedMps
    const direction = fastEnough && Math.abs(input.steer) >= extremeSteerThreshold
      ? Math.sign(input.steer)
      : 0
    if (direction !== d.extremeSteerDirection) {
      d.extremeSteerDirection = direction
      d.extremeSteerTime = 0
    }
    if (direction) d.extremeSteerTime += dt

    const handbrake = fastEnough && (input.handbrake || d.extremeSteerTime >= autoDriftDelay)
    return handbrake === input.handbrake ? input : { ...input, handbrake }
  }
  step(controls: Record<string, DriveInput>, dt = 1 / 60) {
    if (this.disposed) return
    this.elapsed += dt
    let humanProgress = -Infinity
    for (const d of this.vehicles)
      if (!d.entry.ai) humanProgress = Math.max(humanProgress, d.progress)
    for (const d of this.vehicles) {
      const p = d.vehicle.body.translation()
      d.lastPosition.copy(p)
      const lane =
        (p.x - this.track.points[d.sample].x) * this.track.rights[d.sample].x +
        (p.z - this.track.points[d.sample].z) * this.track.rights[d.sample].z
      const input =
        d.finishTime !== null
          ? { ...idleInput, brake: d.vehicle.speedMps > 1 ? 0.7 : 0 }
          : d.ai
            ? d.ai.drive(
                this.track,
                d.sample,
                lane,
                d.vehicle,
                dt,
                Number.isFinite(humanProgress) ? humanProgress - d.progress : 0,
                () => this.reset(d.entry.id),
              )
            : this.playerInput(d, controls[d.entry.id] ?? idleInput, dt)
      d.vehicle.update(
        input,
        dt,
        this.track,
        lane,
        this.options.manual === true && !d.ai,
        !d.ai && d.finishTime === null,
      )
    }
    this.physics.step(dt)
    for (const d of this.vehicles) {
      d.vehicle.afterStep(dt)
      d.sample = nearestSample(
        this.track,
        d.vehicle.body.translation(),
        d.sample,
      )
      if (d.vehicle.body.translation().y < this.track.points[d.sample].y - 7)
        this.reset(d.entry.id)
      if (d.finishTime === null) {
        this.progressDriver(d, dt)
        if (d.ai && d.finishTime === null) {
          const n = this.track.points.length
          const gate = Math.round(d.nextGate * n / this.track.checkpoints) % n
          const beyond = wrap(d.sample - gate, n)
          // Recover a missed gate before the AI can run an uncounted lap.
          if (beyond > 6 && beyond < n / 2)
            this.reset(d.entry.id, wrap(gate - 4, n))
        }
      }
    }
    const sorted = [...this.vehicles].sort((a, b) => {
      if (a.finishTime !== null || b.finishTime !== null)
        return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity)
      return b.progress - a.progress
    })
    sorted.forEach((d, i) => (d.rank = i + 1))
  }
  private progressDriver(d: Driver, dt: number) {
    const t = this.track,
      n = t.points.length,
      idx = Math.round((d.nextGate * n) / t.checkpoints) % n
    const target = t.points[idx],
      tangent = t.tangents[idx],
      p = d.vehicle.body.translation()
    const before =
      (d.lastPosition.x - target.x) * tangent.x +
      (d.lastPosition.z - target.z) * tangent.z
    const after = (p.x - target.x) * tangent.x + (p.z - target.z) * tangent.z
    if (
      before <= 0 &&
      after > 0 &&
      Math.hypot(p.x - target.x, p.z - target.z) < t.width / 2 + t.runoff + 1 &&
      Math.abs(p.y - target.y) < 4
    ) {
      const time = this.elapsed - dt * (after / (after - before))
      if (d.nextGate === 0 && d.sectors.length) {
        const lapTime = time - d.lapStart
        d.sectors.push(lapTime)
        d.split = d.bestLap ? lapTime - d.bestLap : 0
        if (!d.bestLap || lapTime < d.bestLap) {
          d.bestLap = lapTime
          d.bestSectors = [...d.sectors]
        }
        d.sectors = []
        if (d.lap >= this.options.laps) {
          d.finishTime = time
          d.progress = this.options.laps
          d.vehicle.clearRaceTraffic()
          return
        }
        d.lap++
        d.lapStart = time
      } else if (d.nextGate > 0) {
        const sectorTime = time - d.lapStart
        d.sectors.push(sectorTime)
        if (d.bestSectors.length)
          d.split = sectorTime - d.bestSectors[d.nextGate - 1]
      }
      d.nextGate = (d.nextGate + 1) % t.checkpoints
    }
    const u = d.sample / n
    if (d.nextGate === 0 && !d.sectors.length) {
      d.progress = Math.min(0, u > 0.5 ? u - 1 : 0)
      return
    }
    const next = d.nextGate || t.checkpoints,
      lo = (next - 1) / t.checkpoints,
      hi = next / t.checkpoints
    const raw = u < 0.05 && next === t.checkpoints ? u + 1 : u
    d.progress = d.lap - 1 + Math.max(lo - 0.05, Math.min(hi - 0.0001, raw))
  }
  snapshot(): RaceSnapshot {
    return {
      elapsed: this.elapsed,
      cars: this.vehicles.map((d) => {
        const t = this.track.tangents[d.sample],
          f = d.vehicle.forward
        return {
          ...d.vehicle.state(),
          wrongWay:
            d.vehicle.speedMps > 2 &&
            (f.x * t.x + f.z * t.z < -0.25 || d.vehicle.signedSpeed < -3),
          lap: d.lap,
          checkpoint: d.nextGate,
          progress: d.progress,
          rank: d.rank,
          lapTime: (d.finishTime ?? this.elapsed) - d.lapStart,
          bestLap: d.bestLap,
          finishTime: d.finishTime,
          split: d.split,
        } satisfies CarState
      }),
    }
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.course.dispose()
    this.physics.dispose()
  }
}
