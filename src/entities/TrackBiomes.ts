import {
  CanvasTexture,
  Color,
  Group,
  InstancedMesh,
  MathUtils,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { trackPoint, type TrackSpec } from '../config/tracks'
import type { SceneryBatch } from './TrackScenery'

type ClearOfTrack = (position: Vector3, clearance: number) => boolean

export function addForest(
  track: TrackSpec,
  batch: SceneryBatch,
  random: () => number,
  clearOfTrack: ClearOfTrack,
) {
  const edge = track.width / 2 + track.runoff
  const greens = [0x294b39, 0x3d5c42, 0x486b4d, 0x526f4d]
  const tree = (position: Vector3, height: number, broadleaf: boolean, near: boolean) => {
    const yaw = random() * Math.PI * 2
    const width = height * (broadleaf ? 0.34 : 0.26)
    const base = -1.52 + Math.sin(position.x * 0.052 + position.z * 0.034)
      * Math.cos(position.z * 0.063 - position.x * 0.031) * 0.46
    const p = position.clone().setY(base + height * 0.48)
    batch.add('trunk', p, [height * 0.064, height * 0.96, height * 0.064], 0x5e4f3b, yaw)
    for (let tier = 0; tier < 4; tier++) {
      const spread = width * (1.45 - tier * 0.28)
      p.set(position.x, base + height * (0.46 + tier * 0.155), position.z)
      p.x += Math.sin(yaw + tier * 1.6) * width * 0.17
      p.z += Math.cos(yaw + tier * 1.6) * width * 0.17
      batch.add(broadleaf ? 'rock' : near ? 'bough' : 'cone', p,
        [spread, height * (broadleaf ? 0.26 : 0.39), spread * (0.86 + 0.18 * random())],
        greens[(tier + Math.floor(random() * 2)) % greens.length], yaw + tier * 0.83, 0, 0.06 * (tier - 1))
    }
  }
  for (let i = 1; i < track.points.length; i += 5)
    for (const side of [-1, 1]) {
      const p = trackPoint(track, i, side * (edge + 7 + random() * 11))
      if (!clearOfTrack(p, edge + 6)) continue
      tree(p, 9 + random() * 11, i % 4 === 1, true)
      for (let j = 0; j < 3; j++) {
        const undergrowth = p.clone().add(new Vector3((random() - 0.5) * 9, 0, (random() - 0.5) * 9))
        if (!clearOfTrack(undergrowth, edge + 1.9)) continue
        undergrowth.y = -0.96
        batch.add('rock', undergrowth, [1.6, 0.8 + random(), 1.1],
          j === 0 ? 0x5c6952 : 0x5a783e, random() * 6)
      }
    }

  for (let z = -235; z < 217; z += 13)
    for (let x = -117; x < 278; x += 13) {
      if (random() < 0.52) continue
      const p = new Vector3(x + (random() - 0.5) * 9, 0, z + (random() - 0.5) * 9)
      if (clearOfTrack(p, edge + 17)) tree(p, 10 + random() * 14, false, false)
    }

  // Ferns and rocks sit behind the barriers, with enough room for nearby bends.
  for (let i = 0; i < track.points.length; i += 3) {
    const side = i % 2 ? 1 : -1
    const near = trackPoint(track, i, side * (edge + 1.8 + random() * 4.5)).setY(-0.97)
    if (!clearOfTrack(near, edge + 1.4)) continue
    batch.add('rock', near, [1.25, 0.9, 1.43], 0x616854, random() * 6)
    for (let leaf = 0; leaf < 4; leaf++) {
      const a = leaf * Math.PI / 2 + random()
      const p = near.clone().add(new Vector3(Math.sin(a) * 0.40, 0.28, Math.cos(a) * 0.40))
      batch.add('cone', p, [0.31, 1.08, 0.30], leaf % 2 ? 0x6d853e : 0x526f3b, a, 0.65)
    }
  }
}

const signs = [
  { title: '電気街', subtitle: 'ELECTRIC TOWN', background: '#06516d', light: '#baf6ff' },
  { title: '深夜食堂', subtitle: 'LATE NIGHT DINER', background: '#762945', light: '#fff1d4' },
  { title: '地下鉄', subtitle: 'METRO ENTRANCE', background: '#244a76', light: '#bde7ff' },
  { title: '珈琲', subtitle: 'KISSATEN', background: '#73332b', light: '#ffd893' },
  { title: '歌舞伎町', subtitle: 'KABUKICHŌ', background: '#6a1846', light: '#ffe5f6' },
  { title: '書店', subtitle: 'BOOKS & ZINES', background: '#2b5349', light: '#dbffce' },
]

function addSigns(group: Group, transforms: Object3D[][]) {
  if (typeof document === 'undefined') return
  transforms.forEach((items, i) => {
    if (!items.length) return
    const canvas = document.createElement('canvas')
    canvas.width = 384
    canvas.height = 192
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const sign = signs[i]
    ctx.fillStyle = sign.background
    ctx.fillRect(0, 0, 384, 192)
    ctx.strokeStyle = sign.light
    ctx.lineWidth = 4
    ctx.strokeRect(13, 13, 358, 166)
    ctx.fillStyle = sign.light
    ctx.textAlign = 'center'
    ctx.font = 'bold 67px "Yu Gothic", "Noto Sans CJK JP", "Meiryo", sans-serif'
    ctx.fillText(sign.title, 192, 107, 322)
    ctx.font = 'bold 21px sans-serif'
    ctx.fillText(sign.subtitle, 192, 154, 322)
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = 4
    const material = new MeshBasicMaterial({ map: texture, color: new Color().setScalar(2.1) })
    const mesh = new InstancedMesh(new PlaneGeometry(1, 1), material, items.length)
    items.forEach((item, index) => mesh.setMatrixAt(index, item.matrix))
    group.add(mesh)
  })
}

export function addTokyo(
  track: TrackSpec,
  group: Group,
  batch: SceneryBatch,
  random: () => number,
  clearOfTrack: ClearOfTrack,
) {
  const n = track.points.length
  const edge = track.width / 2 + track.runoff
  const lampColors = [0x7adfff, 0xff7a9f, 0xf4d4ad, 0x80b9ff, 0xeac2ff, 0xbbeeb5]
  const facades = [0x444e60, 0x52505d, 0x686364, 0x3e4956, 0x464d45]
  const signsByType = signs.map(() => [] as Object3D[])
  const lampPositions: Vector3[] = []
  for (let i = 1; i < n; i += 7)
    for (const side of [-1, 1]) {
      const width = 6.4 + random() * 4.1, depth = 7.5 + random() * 5.5
      const radius = Math.hypot(width / 2, depth / 2)
      const front = track.rights[i].clone().multiplyScalar(-side)
      const yaw = Math.atan2(front.x, front.z)
      const across = new Vector3(front.z, 0, -front.x)
      const base = trackPoint(track, i, side * (edge + 4.3 + radius))
      if (!clearOfTrack(base, edge + radius + 2.65)) continue
      const floors = 3 + Math.floor(random() * 8), height = floors * 2.85
      const panel = lampColors[(i + (side < 0 ? 2 : 0)) % lampColors.length]
      const position = (x: number, y: number, z: number) =>
        base.clone().addScaledVector(across, x).addScaledVector(front, z).setY(base.y + y)
      const face = depth / 2
      batch.add('box', position(0, height * 0.5 - 0.2, 0), [width, height + 0.4, depth],
        facades[Math.floor(random() * facades.length)], yaw)
      batch.add('box', position(0, height + 0.28, 0), [width + 0.40, 0.52, depth + 0.28], 0x323a46, yaw)
      batch.add('glass', position(0, 1.45, face + 0.025), [width * 0.82, 2.75, 0.09], 0x3b4c61, yaw)
      batch.add('lamp', position(0, 0.26, face + 0.08), [width * 0.81, 0.10, 0.09], panel, yaw)
      batch.add('box', position(0, 2.75, face + 0.49), [width + 0.08, 0.27, 1.18], 0x313843, yaw)
      batch.add('lamp', position(0, 2.63, face + 0.76), [width * 0.84, 0.055, 0.12], panel, yaw)
      for (let bay = -1; bay <= 1; bay++) {
        batch.add('box', position(bay * width * 0.32, 1.45, face + 0.075), [0.10, 2.55, 0.12], 0x9fa7a4, yaw)
        for (let floor = 1; floor < floors; floor++) {
          const lit = random()
          batch.add(lit > 0.56 ? 'lamp' : 'glass',
            position(bay * width * 0.28, floor * 2.85 + 1.2, face + 0.037),
            [width * 0.18, 1.20, 0.09],
            lit > 0.81 ? 0xd49b64 : lit > 0.56 ? 0x728ca4 : 0x2b3c4a, yaw)
        }
      }
      if (i % 3 !== 1 || i < 16) {
        const sign = new Object3D()
        sign.position.copy(position(width * 0.06, 4.27, face + 0.12))
        sign.rotation.y = yaw
        sign.scale.set(Math.min(width * 0.76, 5.6), 1.85, 1)
        sign.updateMatrix()
        signsByType[(i + (side < 0 ? 3 : 0)) % signs.length].push(sign)
        const x = width * (side > 0 ? 0.39 : -0.39)
        batch.add('box', position(x, 6.1, face + 0.52), [0.72, 3.9, 1.05], 0x303b4d, yaw)
        batch.add('lamp', position(x, 6.1, face + 1.061), [0.44, 3.55, 0.044], panel, yaw)
      }
      if (i % 4 === 0) {
        batch.add('box', position(-width * 0.37, 1, face + 0.36), [0.91, 2, 0.66], 0x627c9b, yaw)
        batch.add('lamp', position(-width * 0.37, 1.2, face + 0.70), [0.70, 0.62, 0.035], 0x9bc4ec, yaw)
      }
    }

  for (let i = 0; i < n; i += 9) {
    const side = i % 2 ? 1 : -1
    const p = trackPoint(track, i, side * (edge + 1.31))
    if (!clearOfTrack(p, edge + 0.54)) continue
    const t = track.tangents[i]
    const yaw = Math.atan2(t.x, t.z)
    const arm = p.clone().addScaledVector(track.rights[i], -side * 0.35).setY(p.y + 5.7)
    batch.add('trunk', p.clone().setY(p.y + 2.82), [0.18, 5.60, 0.18], 0x475164)
    batch.add('box', arm, [1.28, 0.14, 0.48], 0x657080, yaw)
    batch.add('lamp', arm.clone().setY(arm.y - 0.084), [0.98, 0.06, 0.37], 0xc0d7fa, yaw)
    lampPositions.push(arm.clone().setY(arm.y - 0.23))
  }

  for (const u of [0.077, 0.212, 0.412, 0.653, 0.87]) {
    const i = Math.round(n * u)
    const yaw = Math.atan2(track.tangents[i].x, track.tangents[i].z)
    for (let stripe = -7; stripe <= 7; stripe++) {
      const p = trackPoint(track, i, stripe * 0.87).setY(2.023)
      batch.add('mark', p, [0.43, 1, 3.15], 0xbfc6c5, yaw)
    }
  }

  for (let i = 0; i < 29; i++) {
    const a = (i / 29) * 2 * Math.PI
    const radius = 205 + random() * 82
    const height = 12 + random() * 57
    const p = new Vector3(104 + Math.cos(a) * radius, height * 0.5 + 1.8, -33 + Math.sin(a) * radius)
    batch.add('box', p, [10 + random() * 13, height, 12 + random() * 14], 0x323b4e, a)
    if (i % 5 === 0) batch.add('lamp', p.clone().setY(p.y + height * 0.5 + 0.16),
      [0.44, 0.31, 0.44], 0xff776b, a)
  }
  addSigns(group, signsByType)

  const lamps = lampPositions.map((position) => ({ position, distance: 0 }))
  // Reuse three physical light sources for the closest street fixtures.
  const lights = Array.from({ length: Math.min(3, lamps.length) }, () => new PointLight(0xd3e5ff, 0, 34))
  group.add(...lights)
  return (position: Vector3) => {
    for (const lamp of lamps) lamp.distance = lamp.position.distanceToSquared(position)
    lamps.sort((a, b) => a.distance - b.distance)
    lights.forEach((light, i) => {
      light.position.copy(lamps[i].position)
      light.intensity = 165 * (1 - MathUtils.smoothstep(lamps[i].distance, 24 ** 2, 37 ** 2))
    })
  }
}
