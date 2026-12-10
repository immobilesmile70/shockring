import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  Object3D,
  Vector3,
} from 'three'
import { trackPoint, wrap, type TrackSpec } from '../config/tracks'
import type { PhysicsWorld } from '../physics/PhysicsWorld'
import { addScenery, disposeScene, SceneryBatch } from './TrackScenery'
import { createTrackBarriers, createTrackSurface, trackBoundaries } from './TrackRibbon'
import { createTrackEnvironment, trackAtmosphere } from './TrackAtmosphere'
import { createWetRoadReflection } from './WetRoadReflection'

export class TrackBuilder {
  readonly group = new Group()
  readonly sun: DirectionalLight
  readonly environment
  readonly reflection?: ReturnType<typeof createWetRoadReflection>
  readonly updateLighting?: (position: Vector3) => void
  constructor(
    readonly track: TrackSpec,
    readonly physics: PhysicsWorld | null = null,
    trackModel?: Object3D,
  ) {
    this.group.name = track.name
    this.environment = createTrackEnvironment(track)
    const atmosphere = trackAtmosphere(track)
    const sky = new HemisphereLight(atmosphere.cloud, track.ground, atmosphere.skyStrength)
    const sun = new DirectionalLight(atmosphere.sun, atmosphere.sunStrength)
    this.sun = sun
    sun.target.position.set(65, 3, -25)
    sun.position.copy(sun.target.position).addScaledVector(atmosphere.direction, 210)
    sun.castShadow = true
    Object.assign(sun.shadow.camera, {
      left: -170,
      right: 170,
      top: 170,
      bottom: -170,
      far: 410,
    })
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.normalBias = 0.05
    sun.shadow.bias = -0.0003
    this.group.add(sky, sun, sun.target)

    let modelRoad = false,
      modelWalls = false
    if (trackModel) {
      trackModel.updateMatrixWorld(true)
      trackModel.traverse((node) => {
        if (!(node instanceof Mesh)) return
        const road = node.name.startsWith('COLLIDER_ROAD'),
          wall = node.name.startsWith('COLLIDER_WALL')
        if (road || wall) {
          road ? (modelRoad = true) : (modelWalls = true)
          const geo = node.geometry.clone().applyMatrix4(node.matrixWorld)
          const pos = geo.getAttribute('position'),
            vertices = new Float32Array(pos.count * 3)
          for (let i = 0; i < pos.count; i++)
            vertices.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3)
          const indices = geo.index
            ? Uint32Array.from(geo.index.array)
            : Uint32Array.from({ length: pos.count }, (_, i) => i)
          physics?.addTrimesh(vertices, indices, wall)
          geo.dispose()
          node.visible = false
        } else {
          node.castShadow = true
          node.receiveShadow = true
        }
      })
      this.group.add(trackModel)
    }
    const batch = new SceneryBatch()
    const half = track.width / 2
    const boundaries = trackBoundaries(track)
    const surface = createTrackSurface(track, boundaries, physics, !trackModel, !modelRoad)
    if (surface) {
      this.group.add(surface)
      const normals = surface.material[0].normalMap
      if (track.id === 'tokyo-rain' && normals) {
        this.reflection = createWetRoadReflection(surface.geometry, track.points[0].y, normals)
        this.group.add(this.reflection)
      }
    }
    if (!modelWalls) this.group.add(...createTrackBarriers(track, boundaries, physics))
    const n = track.points.length
    for (let i = 0; !trackModel && i < n; i += 2) {
      const j = (i + Math.min(2, n - i)) % n
      for (const side of [-1, 1]) {
        const ca = trackPoint(track, i, (half - 0.09) * side),
          cb = trackPoint(track, j, (half - 0.09) * side)
        const direction = cb.clone().sub(ca).normalize()
        const curb = ca.clone().lerp(cb, 0.5)
        curb.y += 0.018
        batch.add(
          'box',
          curb,
          [0.44, 0.043, ca.distanceTo(cb) + 0.015],
          i % 4 === 0 ? 0xbd4731 : 0xede2cb,
          Math.atan2(direction.x, direction.z),
          -Math.asin(direction.y),
          -Math.asin(track.rights[i].y),
        )
      }
      if (i % 8 === 0) {
        const p = trackPoint(track, i)
        p.y += 0.019
        const t = track.tangents[i]
        batch.add(
          'mark',
          p,
          [0.1, 1, 2.9],
          0xa3a59b,
          Math.atan2(t.x, t.z),
          -Math.asin(t.y),
          -Math.asin(track.rights[i].y),
        )
      }
    }
    const start = track.points[0],
      t = track.tangents[0],
      yaw = Math.atan2(t.x, t.z)
    if (!trackModel) {
      for (let row = 0; row < 2; row++)
        for (let col = 0; col < 20; col++) {
          const p = trackPoint(
            track,
            0,
            ((col - 9.5) * track.width) / 20,
          ).addScaledVector(t, row * 0.46)
          p.y += 0.018
          batch.add(
            'mark',
            p,
            [track.width / 20, 1, 0.46],
            (row + col) % 2 ? 0x24282a : 0xf3eee4,
            yaw,
            -Math.asin(t.y),
            -Math.asin(track.rights[0].y),
          )
        }
      for (const side of [-1, 1]) {
        const p = trackPoint(track, 0, (half + 1.2) * side)
        p.y += 3.8
        batch.add('box', p, [0.55, 7.6, 0.7], 0x303b3b, yaw)
      }
      const bar = start.clone()
      bar.y += 7.22
      batch.add('box', bar, [track.width + 3, 0.96, 0.82], 0x26302e, yaw)
      for (let i = 0; i < 9; i++) {
        const p = trackPoint(track, 0, (i - 4) * 0.7)
        p.y += 7.15
        batch.add('box', p, [0.50, 0.39, 0.9], 0x16241e, yaw)
        batch.add('lamp', p, [0.30, 0.20, 0.93], 0xcbe96a, yaw)
      }
      for (let gate = 1; gate < track.checkpoints; gate++) {
        const idx = Math.round((n * gate) / track.checkpoints)
        for (const side of [-1, 1]) {
          const p = trackPoint(track, idx, side * (half + 0.85))
          p.y += 1.15
          batch.add('box', p, [0.26, 2.3, 0.32], 0xd0e868)
          const top = p.clone()
          top.y += 0.63
          batch.add('box', top, [0.3, 0.35, 0.34], 0x2b3933)
        }
      }
      // Each grid box is drawn as a U open in the direction of travel.
      for (let slot = 0; slot < 8; slot++) {
        const i = wrap(-2 - slot * 2, n),
          lane = (slot % 2 ? 1 : -1) * track.width * 0.21
        for (const s of [-1, 1]) {
          const p = trackPoint(track, i, lane + s * 1.22)
          p.y += 0.019
          batch.add(
            'mark',
            p,
            [0.09, 1, 2.8],
            0xdfe2d5,
            Math.atan2(track.tangents[i].x, track.tangents[i].z),
            -Math.asin(track.tangents[i].y),
            -Math.asin(track.rights[i].y),
          )
        }
      }
      this.updateLighting = addScenery(track, this.group, batch, boundaries)
    }
    for (const obstacle of trackModel ? [] : track.obstacles) {
      const i = Math.floor(obstacle.u * n),
        p = trackPoint(track, i, obstacle.lane),
        tt = track.tangents[i]
      const yaw = Math.atan2(tt.x, tt.z)
      p.y += 0.49
      const pitch = -Math.asin(tt.y)
      const roll = -Math.asin(track.rights[i].y)
      const rotation = new Object3D()
      rotation.rotation.set(pitch, yaw, roll, 'YXZ')
      physics?.addBox(p, rotation.quaternion, [obstacle.width / 2, 0.5, 1.2], true)
      batch.add('box', p, [obstacle.width, 1, 2.4], 0xbd6336, yaw, pitch, roll)
      const stripe = p.clone().add(new Vector3(0, 0.23, 0).applyQuaternion(rotation.quaternion))
      batch.add('box', stripe, [obstacle.width + 0.02, 0.23, 2.41], 0xeee2cd, yaw, pitch, roll)
    }
    batch.flush(this.group)
  }
  dispose() {
    this.group.removeFromParent()
    if (this.reflection) {
      this.reflection.removeFromParent()
      this.reflection.geometry.dispose()
      this.reflection.dispose()
    }
    this.environment.dispose()
    disposeScene(this.group)
  }
}
