import * as T from 'three'
import type { CarState } from '../core/RaceTypes'
import type { CarRig } from '../assets/CarRig'
import type { UISettings } from '../ui/SettingsModal'
import { rainLayer } from '../entities/TrackRain'
export const particleLayer = 2
const up = new T.Vector3(0, 1, 0)
export class CameraRig {
  readonly camera = new T.PerspectiveCamera(61, 1, 0.065, 1000)
  mode = 0
  private target = new T.Vector3()
  private fresh = true
  private kick = 0
  constructor() {
    this.camera.layers.enable(rainLayer)
    this.camera.layers.enable(particleLayer)
  }
  cycle() {
    this.mode = (this.mode + 1) % 5
  }
  update(
    s: CarState,
    rig: CarRig,
    dt: number,
    back: boolean,
    settings: UISettings,
  ) {
    const pos = rig.root.position,
      front = new T.Vector3(0, 0, -1).applyQuaternion(rig.root.quaternion)
    const flat = front.clone()
    flat.y = 0
    flat.normalize()
    const chase = this.mode < 2,
      sign = back ? -1 : 1,
      far = this.mode === 1
    rig.root.visible = this.mode !== 4
    let dst: T.Vector3, at: T.Vector3
    if (chase) {
      const distance = (far ? 9.8 : 6.1) + Math.min(s.speed / 140, 1.8)
      dst = pos
        .clone()
        .addScaledVector(flat, -distance * sign)
        .addScaledVector(up, far ? 4.4 : 2.5)
      at = pos
        .clone()
        .addScaledVector(flat, sign * 4.4)
        .addScaledVector(up, 0.63)
    } else {
      dst =
        this.mode === 4
          ? rig.eye.getWorldPosition(new T.Vector3())
          : pos
              .clone()
              .addScaledVector(front, (this.mode === 2 ? 1.05 : 2.26) * sign)
              .addScaledVector(up, this.mode === 2 ? 0.68 : 0.19)
      at = dst.clone().addScaledVector(front, sign * 20)
    }
    if (settings.shake && s.impact > 0.08)
      this.kick = Math.max(this.kick, s.impact * 0.16)
    this.kick *= Math.exp(-dt * 10)
    if (settings.shake && this.kick > 0.001) {
      dst.x += (Math.random() - 0.5) * this.kick
      dst.y += (Math.random() - 0.5) * this.kick
    }
    const a = this.fresh ? 1 : 1 - Math.exp(-dt * (chase ? 10 : 30))
    this.camera.position.lerp(dst, a)
    this.target.lerp(at, a)
    const fov =
      58 +
      (settings.dynamicFov
        ? Math.min(s.speed / 180, 1.4) * 10 + (s.boosting ? 8 : 0)
        : 0)
    this.camera.fov += (fov - this.camera.fov) * a
    this.camera.far = settings.drawDistance + 100
    this.camera.lookAt(this.target)
    if (chase) this.camera.rotateZ(s.steer * Math.min(s.speed / 90, 1) * 0.039)
    this.camera.updateProjectionMatrix()
    this.fresh = false
  }
}
