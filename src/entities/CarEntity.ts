import * as T from 'three'
import { AssetRegistry } from '../assets/AssetRegistry'
import { textTexture } from '../assets/mesh'
import type { CarRig } from '../assets/CarRig'
import type { CarState, Entrant } from '../core/RaceTypes'
export class CarEntity {
  private label?: T.Sprite
  private readonly previousVelocity = new T.Vector3()
  private readonly velocity = new T.Vector3()
  private readonly inverse = new T.Quaternion()
  readonly hitDirection = new T.Vector3(0, 0, -1)
  hit = 0
  private lastImpact = 0
  private impactDelay = 0
  constructor(
    readonly rig: CarRig,
    entry: Entrant,
    scene: T.Scene,
    label: boolean,
    private registry: AssetRegistry,
  ) {
    scene.add(rig.root)
    if (label) {
      const map = textTexture(
        (c) => {
          c.fillStyle = 'rgba(15,19,20,.9)'
          c.fillRect(6, 8, 244, 51)
          c.fillStyle = entry.color
          c.fillRect(6, 8, 7, 51)
          c.font = 'bold 27px Arial'
          c.textBaseline = 'middle'
          c.textAlign = 'center'
          c.fillStyle = 'white'
          c.fillText(entry.name.slice(0, 18), 132, 34, 222)
        },
        256,
        68,
      )
      this.label = new T.Sprite(
        new T.SpriteMaterial({ map, depthWrite: false }),
      )
      this.label.scale.set(3.05, 0.81, 1)
      scene.add(this.label)
    }
  }
  update(s: CarState, dt = 1 / 60) {
    this.rig.root.position.fromArray(s.position)
    this.rig.root.quaternion.fromArray(s.rotation)
    this.impactDelay = Math.max(0, this.impactDelay - dt)
    this.velocity.fromArray(s.velocity)
    this.hit = 0
    if (!s.ghost && this.impactDelay === 0 && s.impact > 0.14 &&
        (this.lastImpact <= 0.14 || s.impact - this.lastImpact > 0.065)) {
      this.hit = s.impact
      this.impactDelay = 0.12
      this.hitDirection.subVectors(this.previousVelocity, this.velocity).setY(0)
      if (this.hitDirection.lengthSq() < 0.25)
        this.hitDirection.set(0, 0, -1).applyQuaternion(this.rig.root.quaternion)
      this.hitDirection.normalize()
    }
    this.lastImpact = s.impact
    this.previousVelocity.copy(this.velocity)
    const dent = this.rig.dent?.value
    if (dent) {
      dent.w *= s.ghost ? 0 : Math.exp(-dt * 0.21)
      if (this.hit > 0.30) {
        this.inverse.copy(this.rig.root.quaternion).invert()
        this.velocity.copy(this.hitDirection).applyQuaternion(this.inverse)
        let x = this.velocity.x, z = this.velocity.z
        if (Math.abs(x) > Math.abs(z)) z *= 0.55
        else x *= 0.55
        dent.set(x, 0.23, z, Math.max(dent.w, (this.hit - 0.16) * 0.20))
      }
    }
    for (let i = 0; i < 4; i++) {
      const wheel = this.rig.wheels[i]
      const steering = this.rig.wheelSteering?.[i] ?? wheel
      steering.position.copy(this.rig.wheelBase[i])
      steering.position.y += s.suspension[i] || 0
      steering.rotation.order = 'YXZ'
      steering.rotation.y = i < 2 ? -s.steer : 0
      wheel.rotation.x = -s.wheelSpin
    }
    for (const brake of this.rig.brakes)
      brake.emissiveIntensity = s.brake > 0.1 ? 3.5 : 0.65
    this.label?.position
      .copy(this.rig.root.position)
      .add(new T.Vector3(0, 1.95, 0))
  }
  dispose() {
    if (this.label) {
      this.label.material.map?.dispose()
      this.label.material.dispose()
      this.label.removeFromParent()
    }
    this.registry.release(this.rig)
  }
}
