import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from 'three'
import { trackPoint, type TrackSpec } from '../config/tracks'
import type { PhysicsWorld } from '../physics/PhysicsWorld'
import { trackMaterials } from './TrackMaterials'

type Side = -1 | 1
const sides = [-1, 1] as const

export function trackBoundaries(track: TrackSpec) {
  const edge = track.width / 2 + track.runoff
  return sides.map((side) => {
    const n = track.points.length
    const limits = Array<number>(n).fill(edge)
    const chord = new Vector3()
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n
      chord.subVectors(track.points[next], track.points[i])
      chord.y = 0
      const length = chord.length()
      chord.divideScalar(length)
      // Only count the offset terms that shorten this segment. Bounding both
      // endpoints this way keeps the strip forward even as the runoff varies.
      const inward =
        Math.max(0, side * track.rights[i].dot(chord)) +
        Math.max(0, -side * track.rights[next].dot(chord))
      if (inward === 0) continue
      const safe = (length * 0.87) / inward
      limits[i] = Math.min(limits[i], safe)
      limits[next] = Math.min(limits[next], safe)
    }
    // Spread each reduction over a few samples to avoid a notch in the wall.
    const widths = limits.map((limit, i) => {
      for (let j = 1; j <= 8; j++) {
        const blend = j / 9
        for (const direction of sides) {
          const nearby = limits[(n + i + direction * j) % n]
          limit = Math.min(limit, nearby + (edge - nearby) * blend)
        }
      }
      return limit
    })
    return {
      side,
      widths,
      points: widths.map((width, i) => trackPoint(track, i, side * width)),
    }
  })
}

type Boundary = ReturnType<typeof trackBoundaries>[number]

function ribbon(rows: Vector3[][], reverse = false) {
  const positions: number[] = [], uv: number[] = []
  const columns = rows[0].length
  const bands = Array.from({ length: columns - 1 }, () => [] as number[])
  rows.forEach((row, i) => {
    for (const p of row) {
      positions.push(p.x, p.y, p.z)
      uv.push(p.x * 0.27, p.z * 0.27)
    }
    const next = ((i + 1) % rows.length) * columns
    for (let j = 0; j < columns - 1; j++) {
      const a = i * columns + j, b = a + 1, c = next + j, d = c + 1
      bands[j].push(...(reverse ? [a, c, b, b, c, d] : [a, b, c, b, d, c]))
    }
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(bands.flat())
  geometry.computeVertexNormals()
  return { geometry, bands }
}

export function drivingSurface(track: TrackSpec, boundaries: Boundary[]) {
  const half = track.width / 2
  const [left, right] = boundaries
  return ribbon(track.points.map((_, i) => [
    left.points[i], trackPoint(track, i, -half),
    trackPoint(track, i, half), right.points[i],
  ]))
}

export function createTrackSurface(
  track: TrackSpec,
  boundaries: Boundary[],
  physics: PhysicsWorld | null,
  render: boolean,
  collide: boolean,
) {
  if (!render && !collide) return
  const { geometry, bands } = drivingSurface(track, boundaries)
  if (collide && physics) physics.addTrimesh(
    geometry.getAttribute('position').array as Float32Array,
    Uint32Array.from(geometry.index!.array),
    false,
  )
  if (!render) {
    geometry.dispose()
    return
  }
  let start = 0
  bands.forEach((band, i) => {
    geometry.addGroup(start, band.length, i === 1 ? 0 : 1)
    start += band.length
  })
  const mesh = new Mesh(geometry, trackMaterials(track))
  mesh.receiveShadow = true
  return mesh
}

export function createTrackBarriers(
  track: TrackSpec,
  boundaries: Boundary[],
  physics: PhysicsWorld | null,
) {
  const tokyo = track.id === 'tokyo-rain'
  const metro = tokyo || track.id === 'metro-harbor'
  const height = tokyo ? 0.70 : metro ? 1.08 : 0.93
  const width = metro ? 0.38 : 0.28
  const meshes: Mesh[] = []
  for (const { side, points } of boundaries) {
    const rows = points.map((point, i) => {
      const top = point.clone()
      top.y += height
      const outside = track.rights[i].clone().setY(0).normalize().multiplyScalar(side * width)
      const low = point.clone()
      low.y -= 0.08
      return [low, top, top.clone().add(outside), low.clone().add(outside)]
    })
    const reverse = side < 0
    if (physics) {
      const { geometry } = ribbon(rows, reverse)
      physics.addTrimesh(
        geometry.getAttribute('position').array as Float32Array,
        Uint32Array.from(geometry.index!.array),
        true,
      )
      geometry.dispose()
    }
    const detailed = rows.map(([bottom, top, outerTop, outerBottom]) => [
      bottom, bottom.clone().lerp(top, 0.38), bottom.clone().lerp(top, 0.66),
      bottom.clone().lerp(top, 0.73), top, outerTop, outerBottom,
    ])
    const { geometry } = ribbon(detailed, reverse)
    const colors: number[] = []
    detailed.forEach((_, i) => {
      const panel = Math.floor(i / 4)
      const upper = tokyo
        ? (panel % 5 === 0 ? 0x8f8381 : 0x555f67)
        : metro
        ? (panel % 4 === 0 ? 0xc3aa57 : 0xbbc8c5)
        : (panel % 2 ? 0xa7afaa : 0x929b92)
      for (const color of [0x41494d, 0x444e52, upper, 0xd1d9d6, upper, upper, 0x626e70]) {
        const c = new Color(color)
        colors.push(c.r, c.g, c.b)
      }
    })
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    const wall = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true,
      metalness: metro ? 0.14 : 0.47, roughness: tokyo ? 0.52 : 0.64 }))
    wall.receiveShadow = true
    meshes.push(wall)

    if (tokyo) {
      const sidewalk = ribbon(points.map((point, i) => {
        const outside = track.rights[i].clone().multiplyScalar(side)
        const lip = point.clone().addScaledVector(outside, width)
        lip.y += 0.12
        const back = lip.clone().addScaledVector(outside, 3.2)
        return side > 0 ? [lip, back] : [back, lip]
      }))
      const pavement = new Mesh(
        sidewalk.geometry,
        new MeshStandardMaterial({ color: 0x60636a, roughness: 0.53 }),
      )
      pavement.receiveShadow = true
      meshes.push(pavement)
    }

    // The ground-facing retaining wall is below the driving surface.
    const under = ribbon(points.map((point, i) => {
      const lip = point.clone()
      lip.y -= 0.07
      const foot = lip.clone().addScaledVector(track.rights[i], side * 0.17)
      foot.y = -2.1
      return [lip, foot]
    }), reverse)
    const retaining = new Mesh(
      under.geometry,
      new MeshStandardMaterial({ color: metro ? 0x535c5d : track.ground, roughness: 1 }),
    )
    retaining.receiveShadow = true
    meshes.push(retaining)
  }
  return meshes
}
