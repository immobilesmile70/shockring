import assert from 'node:assert/strict'
import test from 'node:test'
import { Ray } from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { trackPoint, tracks } from '../src/config/tracks'
import { TrackBuilder } from '../src/entities/TrackBuilder'
import { drivingSurface, trackBoundaries } from '../src/entities/TrackRibbon'
import { groundRay, obstacleRay, PhysicsWorld } from '../src/physics/PhysicsWorld'

for (const track of tracks) {
  test(track.name + ' has one continuous driving surface and aligned barriers', async () => {
    const physics = await PhysicsWorld.create()
    const builder = new TrackBuilder(track, physics)
    const boundaries = trackBoundaries(track)
    const { geometry } = drivingSurface(track, boundaries)
    try {
      const position = geometry.getAttribute('position')
      const indices = geometry.index!
      const a = new Vector3(), b = new Vector3(), c = new Vector3()
      for (let i = 0; i < indices.count; i += 3) {
        a.fromBufferAttribute(position, indices.getX(i))
        b.fromBufferAttribute(position, indices.getX(i + 1)).sub(a)
        c.fromBufferAttribute(position, indices.getX(i + 2)).sub(a)
        assert.ok(b.cross(c).y > 0, 'driving triangle folds at index ' + i)
      }

      physics.step()
      const half = track.width / 2
      for (const { side, points, widths } of boundaries) {
        for (let i = 0; i < points.length; i++) {
          assert.ok(widths[i] > half, 'runoff disappears at sample ' + i)
          const next = (i + 1) % points.length
          const middle = (lane: number) =>
            trackPoint(track, i, lane).lerp(trackPoint(track, next, lane), 0.5)
          const edge = points[i].clone().lerp(points[next], 0.5)
          const shoulder = middle(side * half).lerp(edge, 0.5)
          for (const point of [middle(side * half * 0.6), shoulder]) {
            const ray = new Ray(point.clone().add(new Vector3(0, 1, 0)), { x: 0, y: -1, z: 0 })
            const hits: number[] = []
            physics.world.intersectionsWithRay(ray, 2, false, (hit) => {
              hits.push(hit.timeOfImpact)
              return true
            }, undefined, groundRay)
            assert.equal(hits.length, 1, 'ground collider count at sample ' + i)
            assert.ok(Math.abs(hits[0] - 1) < 0.08, 'ride height at sample ' + i)
          }

          const forward = points[next].clone().sub(points[i]).setY(0).normalize()
          const outward = new Vector3(-forward.z, 0, forward.x).multiplyScalar(side)
          edge.y += 0.55
          const ray = new Ray(edge.clone().addScaledVector(outward, -0.9), outward)
          const hit = physics.world.castRay(ray, 1.1, false, undefined, obstacleRay)
          assert.ok(hit && Math.abs(hit.timeOfImpact - 0.9) < 0.02, 'barrier at sample ' + i)
        }
      }
    } finally {
      geometry.dispose()
      builder.dispose()
      physics.dispose()
    }
  })
}
