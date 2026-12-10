import RAPIER from '@dimforge/rapier3d-compat'
import { Quaternion, Vector3 } from 'three'
import type { CarSpec, Triple } from '../config/cars'
import type { TrackSpec } from '../config/tracks'
import { idleInput, type DriveInput } from '../core/RaceTypes'
import {
  groundRay,
  obstacleRay,
  PhysicsWorld,
  vehicleGroup,
} from './PhysicsWorld'
import { surfaceAt } from './SurfaceZones'

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v))
const gearFractions = [0, 0.23, 0.37, 0.52, 0.69, 0.84, 1]
const zero = { x: 0, y: 0, z: 0 }
const up = new Vector3(0, 1, 0)
const identity = { x: 0, y: 0, z: 0, w: 1 }
export const steeringLimit = (speed: number) => 0.60 / (1 + speed * 0.030)

export class VehicleController {
  readonly body: RAPIER.RigidBody
  readonly collider: RAPIER.Collider
  readonly forward = new Vector3(0, 0, -1)
  readonly right = new Vector3(1, 0, 0)
  readonly orientation = new Quaternion()
  private readonly vertical = new Vector3()
  private readonly velocity = new Vector3()
  private readonly anchor = new Vector3()
  private readonly contact = new Vector3()
  private readonly direction = new Vector3()
  private readonly wheelRight = new Vector3()
  private readonly impulse = new Vector3()
  private readonly normal = new Vector3()
  private readonly ray = new RAPIER.Ray(zero, { x: 0, y: -1, z: 0 })
  private readonly compression = [0, 0, 0, 0]
  readonly suspension = [0, 0, 0, 0]
  private input: DriveInput = idleInput
  private reverseHold = 0
  private ghostTime = 0
  private shiftDelay = 0
  private driftBlend = 0
  private steeringInput = 0
  private brakePressure = 0
  private readonly previousVelocity = new Vector3()
  speedMps = 0
  signedSpeed = 0
  gear = 1
  rpm = 1000
  nitro = 1
  steer = 0
  wheelSpin = 0
  boosting = false
  drifting = false
  driftScore = 0
  impact = 0
  offTrack = false
  constructor(
    readonly physics: PhysicsWorld,
    readonly spec: CarSpec,
    readonly id: string,
  ) {
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setCcdEnabled(true)
      .setCanSleep(false)
      .setAngularDamping(0.32)
    this.body = physics.world.createRigidBody(desc)
    const [w, h, l] = spec.chassisSize
    const chassis = RAPIER.ColliderDesc.cuboid(w * 0.48, h * 0.66, l * 0.47)
      .setTranslation(0, h * 0.3, 0)
      .setFriction(0.19)
      .setRestitution(0.07)
      .setMassProperties(
        spec.mass,
        { x: 0, y: -h * 0.47, z: 0 },
        {
          x: spec.mass * l * l * 0.095,
          y: spec.mass * (l * l + w * w) * 0.095,
          z: spec.mass * w * w * 0.21,
        },
        identity,
      )
      .setCollisionGroups(vehicleGroup(false))
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
    this.collider = physics.world.createCollider(chassis, this.body)
  }
  place(point: Vector3, tangent: Vector3, ghost: boolean) {
    this.body.setTranslation(
      { x: point.x, y: point.y + this.spec.wheelRadius + 0.08, z: point.z },
      true,
    )
    const rot = new Quaternion().setFromAxisAngle(
      up,
      Math.atan2(-tangent.x, -tangent.z),
    )
    this.body.setRotation(rot, true)
    this.body.setLinvel(zero, true)
    this.body.setAngvel(zero, true)
    this.gear = 1
    this.steer = 0
    this.steeringInput = 0
    this.brakePressure = 0
    this.driftBlend = 0
    this.speedMps = 0
    this.signedSpeed = 0
    this.reverseHold = 0
    this.ghostTime = ghost ? 2 : 0
    this.collider.setCollisionGroups(vehicleGroup(ghost))
    this.syncPose()
  }
  private syncPose() {
    this.orientation.copy(this.body.rotation())
    this.forward.set(0, 0, -1).applyQuaternion(this.orientation)
    this.right.set(1, 0, 0).applyQuaternion(this.orientation)
    this.vertical.set(0, 1, 0).applyQuaternion(this.orientation)
    this.velocity.copy(this.body.linvel())
    this.speedMps = Math.hypot(this.velocity.x, this.velocity.z)
    this.signedSpeed = this.velocity.dot(this.forward)
  }
  private arcadeSteering(
    requested: number, speed: number, wheelbase: number, tireGrip: number,
    counter: number, dt: number,
  ) {
    const demand = requested * (0.78 + 0.22 * Math.abs(requested))
    const unwinding = this.steeringInput * (demand - this.steeringInput) < 0
    const rate = unwinding ? 6.5 : 5 - 2 * clamp(speed / 40, 0, 1)
    this.steeringInput += clamp(demand - this.steeringInput, -rate * dt, rate * dt)

    // Derive wheel lock from the turn rate the tires can sustain at this speed.
    const lateralAcceleration = 9.81 * tireGrip * 1.2
    const yawLimit = Math.min(1.25, lateralAcceleration / Math.max(1, speed))
    const gripLock = Math.min(0.66, Math.atan2(wheelbase * yawLimit, speed))
    const driftLock = Math.max(gripLock, steeringLimit(speed))
    const lock = gripLock + (driftLock - gripLock) * this.driftBlend
    return clamp(this.steeringInput * lock + counter * this.driftBlend, -0.68, 0.68)
  }
  private transmission(input: DriveInput, dt: number, manual: boolean) {
    const vmax = this.spec.topSpeed / 3.6
    if (this.signedSpeed < 1.1 && input.brake > 0.28 && input.throttle < 0.05)
      this.reverseHold += dt
    else this.reverseHold = 0
    if (this.reverseHold > 0.24) this.gear = -1
    if (this.gear === -1 && input.throttle > 0.1 && this.signedSpeed > -0.8)
      this.gear = 1
    this.shiftDelay = Math.max(0, this.shiftDelay - dt)
    if (this.gear > 0) {
      const ratio =
        Math.max(this.signedSpeed, 0) / (vmax * gearFractions[this.gear])
      if (!this.shiftDelay) {
        const change = manual
          ? (input.shift ?? 0)
          : ratio > 0.94
            ? 1
            : this.gear > 1 &&
                this.signedSpeed < vmax * gearFractions[this.gear - 1] * 0.74
              ? -1
              : 0
        const next = clamp(this.gear + change, 1, 6)
        if (next !== this.gear) {
          this.gear = next
          this.shiftDelay = 0.19
        }
      }
    }
    const speedToRedline = this.gear < 0 ? 10 : vmax * gearFractions[this.gear]
    const target = clamp(
      950 +
        (Math.abs(this.signedSpeed) / speedToRedline) * 6350 +
        input.throttle * Math.max(0, 1200 - this.speedMps * 150),
      950,
      7550,
    )
    this.rpm += (target - this.rpm) * (1 - Math.exp(-dt * 12))
  }
  update(
    input: DriveInput,
    dt: number,
    track: TrackSpec,
    lane: number,
    manual: boolean,
    arcade = false,
  ) {
    this.input = input
    this.syncPose()
    this.previousVelocity.copy(this.velocity)
    if (this.ghostTime > 0) {
      this.ghostTime -= dt
      if (this.ghostTime <= 0)
        this.collider.setCollisionGroups(vehicleGroup(false))
    }
    this.transmission(input, dt, manual)
    const s = this.spec,
      spring = s.suspension
    const surface = surfaceAt(lane, track.width, s.offRoad)
    this.offTrack = surface.offTrack
    const absSpeed = Math.abs(this.signedSpeed)
    const sideSpeed = this.velocity.dot(this.right)
    const requestedSteer = clamp(input.steer, -1, 1)
    this.driftBlend += (Number(input.handbrake) - this.driftBlend) * (1 - Math.exp(-dt * 11))
    const wheelbase = s.wheelPositions[2][2] - s.wheelPositions[0][2]
    const aeroGrip = 1 + (s.aero * absSpeed * absSpeed) / 2800
    const counter = absSpeed > 6 ? clamp((sideSpeed / absSpeed) * 0.16, -0.14, 0.14) : 0
    if (arcade) {
      this.steer = this.arcadeSteering(
        requestedSteer, absSpeed, wheelbase, s.grip * surface.grip * aeroGrip, counter, dt,
      )
    } else {
      const targetSteer = clamp(requestedSteer * steeringLimit(absSpeed) + (input.handbrake ? counter : 0), -0.61, 0.61)
      this.steer += (targetSteer - this.steer) * (1 - Math.exp(-dt * 11))
    }
    const rearGrip = arcade
      ? 1 - this.driftBlend * (1 - Math.max(0.24, s.rearSlip))
      : input.handbrake ? s.rearSlip : 1
    const recovery = arcade ? 1 + 0.38 * (1 - this.driftBlend) : 1
    this.drifting =
      input.handbrake && this.speedMps > 6 && Math.abs(sideSpeed) > 0.7
    this.boosting =
      input.nitro &&
      input.throttle > 0.15 &&
      this.nitro > 0.012 &&
      this.gear > 0
    this.nitro = clamp(
      this.nitro + dt * (this.boosting ? -0.225 : this.drifting ? 0.1 : 0.035),
      0,
      1,
    )
    if (this.drifting && !this.offTrack && this.impact < 0.15)
      this.driftScore += Math.abs(sideSpeed) * dt * 2.4
    const forwardDrive = this.gear > 0 && this.signedSpeed > -0.9
    const brakeDemand = forwardDrive ? input.brake : input.throttle
    const pressureRate = brakeDemand > this.brakePressure ? 6 : 12
    this.brakePressure = arcade
      ? this.brakePressure + clamp(brakeDemand - this.brakePressure, -pressureRate * dt, pressureRate * dt)
      : brakeDemand
    const drive = forwardDrive
      ? input.throttle
      : this.gear < 0
        ? -input.brake * 0.55
        : 0
    const top =
      this.gear < 0 ? 10 : (s.topSpeed / 3.6) * (this.boosting ? 1.1 : 1)
    const limiter = clamp((top - absSpeed) / Math.max(1.6, top * 0.065), 0, 1)
    const torque =
      0.83 + 0.21 * Math.sin(clamp((this.rpm - 900) / 6500, 0, 1) * Math.PI)
    const driveAcceleration =
      drive *
      s.acceleration *
      torque *
      (this.shiftDelay > 0.12 ? (arcade && !manual ? 0.84 : 0.62) : 1) *
      (arcade && drive > 0 ? 1 + 0.14 * clamp(1 - absSpeed / 16, 0, 1) : 1) *
      limiter
    const drag = surface.drag + this.speedMps * 0.00083
    const boost = this.boosting ? s.boost * limiter : 0
    const yawAxis = this.vertical
    const origin = this.body.translation()
    let contacts = 0
    for (let w = 0; w < 4; w++) {
      const [x, , z] = s.wheelPositions[w]
      this.anchor.set(x, 0.28, z).applyQuaternion(this.orientation).add(origin)
      this.ray.origin = this.anchor
      this.ray.dir = { x: -yawAxis.x, y: -yawAxis.y, z: -yawAxis.z }
      const hit = this.physics.world.castRayAndGetNormal(
        this.ray,
        s.wheelRadius + spring.rest + spring.travel,
        false,
        undefined,
        groundRay,
        undefined,
        this.body,
      )
      if (!hit) {
        this.suspension[w] = -spring.travel
        this.compression[w] = 0
        continue
      }
      const length = hit.timeOfImpact - s.wheelRadius
      const compression = clamp(spring.rest - length, 0, spring.travel)
      this.compression[w] = compression
      this.suspension[w] = clamp(0.28 - length, -spring.travel, spring.travel)
      if (!compression) continue
      contacts++
      this.contact.copy(this.anchor).addScaledVector(yawAxis, -hit.timeOfImpact)
      this.normal.copy(hit.normal)
      if (this.normal.y < 0) this.normal.negate()
      const pointVel = this.body.velocityAtPoint(this.contact)
      const normalVelocity = this.normal.dot(pointVel)
      const damping = normalVelocity < 0 ? spring.compression : spring.rebound
      const load = clamp(
        compression * spring.stiffness - normalVelocity * damping,
        0,
        s.mass * 9,
      )
      this.direction.copy(this.forward)
      if (w < 2) this.direction.applyAxisAngle(yawAxis, -this.steer)
      this.direction
        .addScaledVector(this.normal, -this.direction.dot(this.normal))
        .normalize()
      this.wheelRight.crossVectors(this.direction, this.normal).normalize()
      const sideVelocity = this.wheelRight.dot(pointVel)
      const longitudinal = this.direction.dot(pointVel)
      const driftGrip = w < 2 ? 1 : rearGrip
      const grip = surface.grip * s.grip * driftGrip * recovery
      const sideForce = clamp(
        -sideVelocity * s.mass * 2.7 * driftGrip * recovery,
        -load * grip * aeroGrip,
        load * grip * aeroGrip,
      )
      const driven =
        s.drive === 'AWD' ? 1 : (s.drive === 'FWD' ? w < 2 : w >= 2) ? 2 : 0
      const braking =
        this.brakePressure *
        (Math.abs(longitudinal) < 1 ? Math.abs(longitudinal) : 1) *
        Math.sign(longitudinal) *
        (arcade ? 19 : 15)
      const wheelForce =
        (driveAcceleration * driven + boost - braking - longitudinal * drag) *
        s.mass *
        0.25
      this.impulse
        .copy(this.normal)
        .multiplyScalar(load)
        .addScaledVector(this.wheelRight, sideForce)
        .addScaledVector(
          this.direction,
          clamp(wheelForce, -load * 2.4, load * 2.4),
        )
        .multiplyScalar(dt)
      this.body.applyImpulseAtPoint(this.impulse, this.contact, true)
    }
    if (contacts >= 2) {
      if (arcade && !surface.offTrack && this.impact < 0.12 && yawAxis.y > 0.7) {
        // Apply steering assistance through the grounded rigid body, including in reverse.
        const targetYaw = clamp(-this.signedSpeed * Math.tan(this.steer) / wheelbase, -1.25, 1.25)
        const yawRate = yawAxis.dot(this.body.angvel())
        const response = 4.2 * clamp((absSpeed - 1) / 7, 0, 1) * (1 - 0.85 * this.driftBlend)
        const inertia = s.mass * (s.chassisSize[0] ** 2 + s.chassisSize[2] ** 2) * 0.21
        this.body.applyTorqueImpulse(
          this.impulse.copy(yawAxis).multiplyScalar(clamp(targetYaw - yawRate, -1.1, 1.1) * response * inertia * dt),
          true,
        )
      }
      const roll =
        (this.compression[0] -
          this.compression[1] +
          this.compression[2] -
          this.compression[3]) *
        spring.antiRoll
      this.body.applyTorqueImpulse(
        this.impulse.copy(this.forward).multiplyScalar(roll * dt),
        true,
      )
      const force = s.aero * this.speedMps * this.speedMps
      this.body.applyImpulse({ x: 0, y: -force * dt, z: 0 }, true)
      if (surface.curb && this.speedMps > 7)
        this.body.applyImpulse(
          { x: 0, y: Math.sin(this.wheelSpin * 3) * dt * s.mass * 0.7, z: 0 },
          true,
        )
    }
    this.wheelSpin =
      (this.wheelSpin + (this.signedSpeed / s.wheelRadius) * dt) % (Math.PI * 2)
  }
  afterStep(dt: number) {
    this.syncPose()
    this.impact = Math.max(0, this.impact - dt * 2.8)
    if (this.physics.collisions.has(this.collider.handle)) {
      const change = Math.hypot(this.velocity.x - this.previousVelocity.x, this.velocity.z - this.previousVelocity.z)
      this.impact = Math.max(this.impact, clamp((change - 0.4) / 10, 0, 1))
    }
  }
  clearRaceTraffic() {
    this.ghostTime = 0
    this.collider.setCollisionGroups(vehicleGroup(true))
  }
  obstacleDistance(yaw: number, range: number) {
    this.direction.copy(this.forward).applyAxisAngle(this.vertical, -yaw)
    this.anchor
      .copy(this.body.translation())
      .addScaledVector(this.forward, this.spec.chassisSize[2] * 0.45)
    this.anchor.y += 0.17
    this.ray.origin = this.anchor
    this.ray.dir = this.direction
    const hit = this.physics.world.castRay(
      this.ray,
      range,
      true,
      undefined,
      obstacleRay,
      undefined,
      this.body,
    )
    return hit?.timeOfImpact ?? range
  }
  state() {
    const p = this.body.translation(),
      q = this.body.rotation(),
      v = this.body.linvel()
    return {
      id: this.id,
      position: [p.x, p.y, p.z] as Triple,
      rotation: [q.x, q.y, q.z, q.w] as [number, number, number, number],
      velocity: [v.x, v.y, v.z] as Triple,
      speed: this.speedMps * 3.6,
      rpm: this.rpm,
      gear: this.gear,
      nitro: this.nitro,
      steer: this.steer,
      wheelSpin: this.wheelSpin,
      suspension: [...this.suspension],
      throttle: this.input.throttle,
      brake: this.input.brake,
      boosting: this.boosting,
      drifting: this.drifting,
      driftScore: this.driftScore,
      impact: this.impact,
      offTrack: this.offTrack,
      ghost: this.ghostTime > 0,
    }
  }
}
