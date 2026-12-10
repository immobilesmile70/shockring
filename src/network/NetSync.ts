import { Quaternion } from 'three'
import type { RaceSnapshot, CarState } from '../core/RaceTypes'
const qa = new Quaternion(),
  qb = new Quaternion()
export function interpolate(
  a: RaceSnapshot,
  b: RaceSnapshot,
  t: number,
): RaceSnapshot {
  return {
    elapsed: a.elapsed + (b.elapsed - a.elapsed) * t,
    cars: b.cars.map((end, i) => {
      const start = a.cars[i]
      if (!start || start.id !== end.id || (end.ghost && !start.ghost))
        return end
      const result: CarState = {
        ...end,
        position: [...end.position],
        rotation: [...end.rotation],
      }
      for (let n = 0; n < 3; n++)
        result.position[n] =
          start.position[n] + (end.position[n] - start.position[n]) * t
      qa.fromArray(start.rotation)
        .slerp(qb.fromArray(end.rotation), t)
        .toArray(result.rotation)
      result.steer = start.steer + (end.steer - start.steer) * t
      const spinDelta = end.wheelSpin - start.wheelSpin
      result.wheelSpin =
        start.wheelSpin +
        Math.atan2(Math.sin(spinDelta), Math.cos(spinDelta)) * t
      return result
    }),
  }
}
// Packet order is shared by both peers. Quantize transform data and pack booleans
// into a mask to avoid sending repeated field names on the 20 Hz state channel.
export function packSnapshot(snapshot: RaceSnapshot) {
  const q = (n: number) => Math.round(n * 1000) / 1000
  return [
    q(snapshot.elapsed),
    ...snapshot.cars.map((c) => [
      c.id,
      ...c.position.map(q),
      ...c.rotation.map(q),
      ...c.velocity.map(q),
      q(c.speed),
      Math.round(c.rpm),
      c.gear,
      q(c.nitro),
      q(c.steer),
      q(c.wheelSpin),
      ...c.suspension.map(q),
      q(c.throttle),
      q(c.brake),
      +c.boosting |
        (+c.drifting << 1) |
        (+c.offTrack << 2) |
        (+c.wrongWay << 3) |
        (+c.ghost << 4),
      q(c.driftScore),
      q(c.impact),
      c.lap,
      c.checkpoint,
      q(c.progress),
      c.rank,
      q(c.lapTime),
      q(c.bestLap),
      c.finishTime === null ? -1 : q(c.finishTime),
      q(c.split),
    ]),
  ]
}
export function unpackSnapshot(packet: unknown): RaceSnapshot | undefined {
  if (
    !Array.isArray(packet) ||
    !Number.isFinite(packet[0]) ||
    packet.length < 2 ||
    packet.length > 9
  )
    return
  const cars: CarState[] = []
  for (const p of packet.slice(1)) {
    if (
      !Array.isArray(p) ||
      p.length !== 34 ||
      typeof p[0] !== 'string' ||
      !p.slice(1).every(Number.isFinite)
    )
      return
    cars.push({
      id: p[0],
      position: [p[1], p[2], p[3]],
      rotation: [p[4], p[5], p[6], p[7]],
      velocity: [p[8], p[9], p[10]],
      speed: p[11],
      rpm: p[12],
      gear: p[13],
      nitro: p[14],
      steer: p[15],
      wheelSpin: p[16],
      suspension: p.slice(17, 21),
      throttle: p[21],
      brake: p[22],
      boosting: !!(p[23] & 1),
      drifting: !!(p[23] & 2),
      offTrack: !!(p[23] & 4),
      wrongWay: !!(p[23] & 8),
      ghost: !!(p[23] & 16),
      driftScore: p[24],
      impact: p[25],
      lap: p[26],
      checkpoint: p[27],
      progress: p[28],
      rank: p[29],
      lapTime: p[30],
      bestLap: p[31],
      finishTime: p[32] < 0 ? null : p[32],
      split: p[33],
    })
  }
  return { elapsed: packet[0], cars }
}
export class NetSync {
  private queue: { time: number; data: RaceSnapshot }[] = []
  push(data: RaceSnapshot, now = performance.now()) {
    if (this.queue.length && this.queue.at(-1)!.data.elapsed > data.elapsed)
      return
    this.queue.push({ time: now, data })
    if (this.queue.length > 12) this.queue.shift()
  }
  sample(now = performance.now()) {
    const t = now - 80,
      q = this.queue
    if (!q.length) return
    while (q.length > 2 && q[1].time <= t) q.shift()
    const a = q[0],
      b = q[1]
    if (!b || t <= a.time) return a.data
    if (t < b.time)
      return interpolate(
        a.data,
        b.data,
        (t - a.time) / Math.max(1, b.time - a.time),
      )
    const dt = Math.min(0.12, (t - b.time) / 1000)
    return {
      ...b.data,
      cars: b.data.cars.map((c) => ({
        ...c,
        position: c.position.map(
          (p, i) => p + c.velocity[i] * dt,
        ) as CarState['position'],
      })),
    }
  }
  clear() {
    this.queue = []
  }
}
