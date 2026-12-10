import { Vector3 } from 'three'
import { trackPoint, wrap, type TrackSpec } from '../config/tracks'
import type { Difficulty, DriveInput } from '../core/RaceTypes'
import { steeringLimit, type VehicleController } from '../physics/VehicleController'

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v))
const tuning = {
  Easy: { throttle: 0.7, cruise: 28, corner: 7.0, braking: 9, boost: false },
  Medium: { throttle: 0.93, cruise: 40, corner: 8.5, braking: 10, boost: true },
  Hard: { throttle: 1, cruise: 51, corner: 9.5, braking: 11.2, boost: true },
}
export class AIDriver {
  private readonly target = new Vector3()
  private avoidance = 0
  private reverseTime = 0
  private stuck = 0
  private recoveryTime = 0
  private recoveryStart = -1
  private steer = 0
  private readonly tune: typeof tuning.Easy
  constructor(
    private readonly index: number,
    difficulty: Difficulty,
    private readonly rubberBand: boolean,
  ) {
    this.tune = tuning[difficulty] ?? tuning.Medium
  }
  drive(
    track: TrackSpec,
    sample: number,
    lane: number,
    car: VehicleController,
    dt: number,
    gap: number,
    reset: () => void,
  ): DriveInput {
    const speed = car.speedMps,
      n = track.points.length,
      spacing = track.length / n
    const reach = clamp(4.8 + speed * 0.42, 5.5, 20)
    const look = wrap(sample + Math.max(2, Math.round(reach / spacing)), n)
    const getCurve = (i: number) => {
      const back = track.tangents[wrap(i - 2, n)],
        ahead = track.tangents[wrap(i + 2, n)]
      return (
        Math.atan2(
          ahead.x * back.z - ahead.z * back.x,
          ahead.x * back.x + ahead.z * back.z,
        ) /
        (4 * spacing)
      )
    }
    const corner = getCurve(look)
    // Distinct lanes narrow towards the center approaching a hairpin.
    const lanePreference =
      [-0.19, 0.19, -0.1, 0.12, 0.02, -0.14, 0.15, -0.04][this.index % 8] *
      track.width
    const laneTarget = lanePreference / (1 + Math.abs(corner) * 11)
    this.target
      .copy(trackPoint(track, look, laneTarget))
      .sub(car.body.translation())
    const heading = Math.atan2(
      this.target.dot(car.right),
      this.target.dot(car.forward),
    )
    // Pure pursuit converts heading error into a front wheel angle for the actual wheelbase.
    const wheelbase =
      car.spec.wheelPositions[2][2] - car.spec.wheelPositions[0][2]
    const frontAngle = Math.atan2(
      2 * wheelbase * Math.sin(heading),
      Math.max(3, this.target.length()),
    )
    let steer = clamp((frontAngle / steeringLimit(speed)) * 1.18, -1, 1)
    if (Math.abs(heading) > 1.2) steer = Math.sign(heading)
    const t = this.tune
    const pace = this.rubberBand ? clamp(1 + gap * 0.16, 0.95, 1.06) : 1
    let targetSpeed = t.cruise * pace * (1 + (this.index % 3) * 0.014)
    const brakingRange = 12 + (speed * speed) / (2 * t.braking)
    for (let dist = 4; dist <= brakingRange; dist += 4) {
      const ahead = wrap(sample + Math.round(dist / spacing), n)
      const curvature = Math.abs(getCurve(ahead))
      const crest = Math.max(
        0,
        (track.tangents[wrap(ahead - 2, n)].y -
          track.tangents[wrap(ahead + 2, n)].y) /
          (4 * spacing),
      )
      const allowed = Math.min(
        Math.sqrt((t.corner * pace) / Math.max(0.001, curvature)),
        Math.sqrt(5 / Math.max(0.001, crest)),
      )
      targetSpeed = Math.min(
        targetSpeed,
        Math.sqrt(
          allowed ** 2 + 2 * t.braking * Math.max(0, dist - 6 - speed * 0.25),
        ),
      )
    }
    if (Math.abs(heading) > 0.62 || Math.abs(lane) > track.width * 0.43)
      targetSpeed = Math.min(targetSpeed, 12)
    const range = clamp(5 + speed * 0.58, 6, 23)
    const rays = [-0.66, -0.24, 0, 0.24, 0.66].map((yaw) =>
      car.obstacleDistance(yaw, range),
    )
    const left = Math.min(rays[0] * 1.15, rays[1]),
      right = Math.min(rays[4] * 1.15, rays[3])
    const nearCenter = rays[2] / range
    let avoid = 0
    if (nearCenter < 0.9 || Math.min(left, right) < range * 0.62) {
      avoid = clamp(((right - left) / range) * 1.1, -0.78, 0.78)
      if (nearCenter < 0.8 && Math.abs(avoid) < 0.13)
        avoid = (lane > 0 ? -1 : 1) * 0.31
      if (nearCenter < 0.57)
        targetSpeed = Math.min(targetSpeed, Math.max(5, nearCenter * speed + 4))
    }
    this.avoidance += (avoid - this.avoidance) * (1 - Math.exp(-dt * 4.5))
    steer = clamp(steer + this.avoidance, -1, 1)
    this.steer += (steer - this.steer) * (1 - Math.exp(-dt * 10))
    this.stuck = speed < 1 ? this.stuck + dt : 0
    if (this.stuck > 2 && this.recoveryStart < 0) {
      this.reverseTime = 1.2
      this.recoveryStart = sample
      this.recoveryTime = 2
    }
    if (this.recoveryStart >= 0) {
      this.recoveryTime += dt
      const advance = wrap(sample - this.recoveryStart + n * 0.5, n) - n * 0.5
      if (advance * spacing > 3) {
        this.recoveryStart = -1
        this.stuck = 0
      } else if (this.recoveryTime > 4) {
        reset()
        this.recoveryStart = -1
        this.stuck = 0
        this.reverseTime = 0
      }
    }
    if (this.reverseTime > 0) {
      this.reverseTime -= dt
      return {
        throttle: 0,
        brake: 1,
        steer: -Math.sign(this.steer || lane || 1),
        handbrake: false,
        nitro: false,
      }
    }
    if (car.gear < 0)
      return { throttle: 1, brake: 0, steer: this.steer, handbrake: false, nitro: false }
    const difference = targetSpeed - speed
    return {
      throttle:
        difference > -0.45 ? clamp(0.2 + difference * 0.22, 0, t.throttle) : 0,
      brake: clamp((-difference - 0.65) / 5, 0, t.braking / 12),
      steer: this.steer,
      handbrake: false,
      nitro:
        t.boost &&
        difference > 5 &&
        speed > 13 &&
        Math.abs(this.steer) < 0.14 &&
        nearCenter > 0.95,
    }
  }
}
