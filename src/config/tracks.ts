import { CatmullRomCurve3, Vector3 } from 'three'
import type { Triple } from './cars'

export const wrap = (n: number, m: number) => ((n % m) + m) % m
export interface TrackSpec {
  id: string
  name: string
  type: string
  difficulty: string
  width: number
  runoff: number
  curve: CatmullRomCurve3
  length: number
  points: Vector3[]
  tangents: Vector3[]
  rights: Vector3[]
  checkpoints: number
  modelUrl: string | null
  sky: number
  fog: number
  ground: number
  obstacles: { u: number; lane: number; width: number }[]
}

function track(
  id: string,
  name: string,
  type: string,
  difficulty: string,
  width: number,
  runoff: number,
  coordinates: Triple[],
  sky: number,
  ground: number,
): TrackSpec {
  const curve = new CatmullRomCurve3(
    coordinates.map((p) => new Vector3(...p)),
    true,
    'centripetal',
  )
  curve.arcLengthDivisions = 1600
  const length = curve.getLength()
  const count = Math.ceil(length / 2)
  const points: Vector3[] = [],
    tangents: Vector3[] = [],
    rights: Vector3[] = []
  for (let i = 0; i < count; i++) {
    const u = i / count
    const p = curve.getPointAt(u),
      tangent = curve.getTangentAt(u)
    const next = curve.getTangentAt(wrap(u + 6 / length, 1))
    const bend = tangent.x * next.z - tangent.z * next.x
    // The Tokyo street surface uses a level reflection plane.
    const bank = id === 'tokyo-rain' ? 0 : Math.max(-0.095, Math.min(0.095, bend * 0.42))
    points.push(p)
    tangents.push(tangent)
    rights.push(new Vector3(-tangent.z, -bank, tangent.x).normalize())
  }
  return {
    id,
    name,
    type,
    difficulty,
    width,
    runoff,
    curve,
    length,
    points,
    tangents,
    rights,
    checkpoints: 12,
    modelUrl: null,
    sky,
    fog: sky,
    ground,
    obstacles: [],
  }
}

export const tracks: TrackSpec[] = [
  track(
    'sunset-coast',
    'Sunset Coast',
    'Circuit',
    'Easy',
    15.5,
    6.5,
    [
      [0, 2, 5],
      [0, 2, -72],
      [22, 3, -133],
      [89, 5, -139],
      [137, 6, -97],
      [130, 4, -49],
      [92, 3, -12],
      [108, 2, 29],
      [148, 2, 61],
      [136, 2, 112],
      [77, 2, 140],
      [19, 2, 111],
      [-8, 2, 62],
    ],
    0xf2b38a,
    0x808654,
  ),
  track(
    'canyon-switchbacks',
    'Canyon Switchbacks',
    'Mountain pass',
    'Hard',
    13,
    3.4,
    [
      [0, 3, 0],
      [-4, 5, -67],
      [8, 10, -116],
      [45, 16, -134],
      [71, 19, -124],
      [69, 20, -103],
      [36, 18, -72],
      [39, 18, -52],
      [63, 21, -47],
      [112, 26, -91],
      [141, 27, -76],
      [136, 22, -37],
      [97, 18, -3],
      [117, 16, 26],
      [121, 12, 68],
      [77, 8, 103],
      [23, 4, 87],
    ],
    0xe5ba94,
    0xa46e4e,
  ),
  track(
    'metro-harbor',
    'Metro Harbor',
    'Street circuit',
    'Medium',
    14,
    1.8,
    [
      [0, 2, 0],
      [0, 2, -68],
      [12, 2, -85],
      [70, 2, -85],
      [87, 2, -99],
      [89, 2, -142],
      [102, 2, -155],
      [151, 2, -155],
      [163, 2, -140],
      [163, 2, -51],
      [148, 2, -35],
      [101, 2, -35],
      [87, 2, -18],
      [87, 2, 14],
      [87, 4.8, 32],
      [87, 5.9, 38],
      [87, 2, 58],
      [87, 2, 82],
      [73, 2, 97],
      [15, 2, 97],
      [0, 2, 82],
    ],
    0xa9bcc4,
    0x697678,
  ),
  track(
    'cedar-ridge',
    'Cedar Ridge',
    'Forest road',
    'Medium',
    13.2,
    2.5,
    [
      [0, 1.1, 0], [0, 1.1, -51], [-15, 2, -95], [5, 4.8, -138],
      [56, 9, -152], [104, 13, -130], [123, 17, -91], [104, 19, -53],
      [129, 20, -18], [162, 17, -6], [187, 13, 34], [165, 9, 75],
      [123, 5.2, 88], [94, 3.8, 123], [50, 2.1, 133], [9, 1, 113],
      [-21, 0.8, 74], [-17, 1.1, 43],
    ],
    0x97ada4,
    0x465a38,
  ),
  track(
    'tokyo-rain',
    'Tokyo After Rain',
    'Night street circuit',
    'Medium',
    14.6,
    2.1,
    [
      [0, 2, 0], [0, 2, -67], [2, 2, -105], [24, 2, -132],
      [75, 2, -134], [103, 2, -156], [128, 2, -177], [186, 2, -177],
      [215, 2, -151], [217, 2, -90], [196, 2, -59], [157, 2, -52],
      [129, 2, -26], [127, 2, 34], [106, 2, 73], [61, 2, 93],
      [17, 2, 91], [0, 2, 69],
    ],
    0x26364e,
    0x31363f,
  ),
]
tracks[2].obstacles.push(
  { u: 0.118, lane: -4.9, width: 2.4 },
  { u: 0.448, lane: 5.1, width: 2.4 },
)

export function trackPoint(track: TrackSpec, index: number, lane = 0): Vector3 {
  const i = wrap(Math.round(index), track.points.length)
  return track.points[i].clone().addScaledVector(track.rights[i], lane)
}

export function nearestSample(
  track: TrackSpec,
  position: { x: number; y: number; z: number },
  hint?: number,
): number {
  const points = track.points
  let min = Infinity,
    best = 0
  const count = hint === undefined ? points.length : 45
  const start = hint === undefined ? 0 : hint - 22
  for (let k = 0; k < count; k++) {
    const i = wrap(start + k, points.length),
      p = points[i]
    const dist =
      (p.x - position.x) ** 2 +
      (p.y - position.y) ** 2 +
      (p.z - position.z) ** 2
    if (dist < min) {
      min = dist
      best = i
    }
  }
  return min > 25 ** 2 && hint !== undefined
    ? nearestSample(track, position)
    : best
}
