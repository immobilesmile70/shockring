import RAPIER from '@dimforge/rapier3d-compat'
import type { Quaternion, Vector3 } from 'three'

const ground = 1,
  barrier = 2,
  car = 4
export const groundRay = (car << 16) | ground
export const obstacleRay = (car << 16) | (car | barrier)
export const vehicleGroup = (ghost: boolean) =>
  (car << 16) | (ghost ? ground : ground | barrier | car)
let initialized: Promise<void> | undefined
export const initializePhysics = () => (initialized ??= RAPIER.init())

export class PhysicsWorld {
  readonly world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  private readonly events = new RAPIER.EventQueue(true)
  private readonly groundHandles = new Set<number>()
  readonly collisions = new Set<number>()
  static async create() {
    await initializePhysics()
    return new PhysicsWorld()
  }
  addTrimesh(vertices: Float32Array, indices: Uint32Array, wall: boolean) {
    const desc = RAPIER.ColliderDesc.trimesh(
      vertices,
      indices,
      RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
    )
      .setFriction(wall ? 0.06 : 0.55)
      .setFrictionCombineRule(wall ? RAPIER.CoefficientCombineRule.Min : RAPIER.CoefficientCombineRule.Average)
      .setCollisionGroups(((wall ? barrier : ground) << 16) | car)
    const c = this.world.createCollider(desc)
    if (!wall) this.groundHandles.add(c.handle)
  }
  addBox(
    position: Vector3,
    rotation: Quaternion,
    half: [number, number, number],
    wall: boolean,
  ) {
    const desc = RAPIER.ColliderDesc.cuboid(...half)
      .setTranslation(position.x, position.y, position.z)
      .setRotation(rotation)
      .setFriction(0.16)
      .setRestitution(0.08)
      .setCollisionGroups(((wall ? barrier : ground) << 16) | car)
    const c = this.world.createCollider(desc)
    if (!wall) this.groundHandles.add(c.handle)
  }
  step(dt = 1 / 60) {
    this.world.timestep = dt
    this.world.step(this.events)
    this.collisions.clear()
    this.events.drainCollisionEvents((a, b, started) => {
      if (started && !this.groundHandles.has(a) && !this.groundHandles.has(b)) {
        this.collisions.add(a)
        this.collisions.add(b)
      }
    })
  }
  dispose() {
    this.events.free()
    this.world.free()
    this.groundHandles.clear()
    this.collisions.clear()
  }
}
