import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  LineSegments,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Texture,
  Vector2,
  Vector3,
} from 'three'
import { trackPoint, type TrackSpec } from '../config/tracks'
import { addAtmosphere } from './TrackAtmosphere'
import { addForest, addTokyo } from './TrackBiomes'
import { createRain } from './TrackRain'

type Shape = 'box' | 'trunk' | 'rock' | 'cone' | 'bough' | 'lamp' | 'mark' | 'glass'
const geometries = () => ({
  box: new BoxGeometry(1, 1, 1),
  lamp: new BoxGeometry(1, 1, 1),
  glass: new BoxGeometry(1, 1, 1),
  mark: new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  trunk: new CylinderGeometry(0.42, 0.55, 1, 12),
  rock: new DodecahedronGeometry(0.62, 0),
  cone: new ConeGeometry(0.62, 1, 9),
  bough: new LatheGeometry([
    [0, -0.50], [0.36, -0.46], [0.66, -0.36], [0.57, -0.22],
    [0.38, 0.02], [0.18, 0.28], [0, 0.5],
  ].map(([r, y]) => new Vector2(r, y)), 10),
})

export class SceneryBatch {
  private batches = new Map<Shape, { matrices: Matrix4[]; colors: Color[] }>()
  private readonly transform = new Object3D()

  add(
    shape: Shape,
    position: Vector3,
    size: [number, number, number],
    color: number,
    yaw = 0,
    pitch = 0,
    roll = 0,
  ) {
    const obj = this.transform
    obj.position.copy(position)
    obj.scale.set(...size)
    obj.rotation.set(pitch, yaw, roll, 'YXZ')
    obj.updateMatrix()
    let batch = this.batches.get(shape)
    if (!batch) {
      batch = { matrices: [], colors: [] }
      this.batches.set(shape, batch)
    }
    batch.matrices.push(obj.matrix.clone())
    batch.colors.push(new Color(color))
  }
  flush(group: Group) {
    if (!this.batches.size) return
    const shapes = geometries()
    const material = new MeshStandardMaterial({ roughness: 0.88, flatShading: true })
    const glow = new MeshBasicMaterial({ color: new Color().setScalar(3.1) })
    const glass = new MeshStandardMaterial({ roughness: 0.28, metalness: 0.24 })
    for (const [shape, batch] of this.batches) {
      const mesh = new InstancedMesh(
        shapes[shape],
        shape === 'lamp' ? glow : shape === 'glass' ? glass : material,
        batch.matrices.length,
      )
      batch.matrices.forEach((matrix, i) => {
        mesh.setMatrixAt(i, matrix)
        mesh.setColorAt(i, batch.colors[i])
      })
      mesh.receiveShadow = true
      mesh.castShadow = shape === 'trunk' || shape === 'rock' || shape === 'cone' || shape === 'bough'
      mesh.computeBoundingSphere()
      group.add(mesh)
    }
    for (const type of Object.keys(shapes) as Shape[])
      if (!this.batches.has(type)) shapes[type].dispose()
    if (!this.batches.has('lamp')) glow.dispose()
    if (!this.batches.has('glass')) glass.dispose()
    if ([...this.batches.keys()].every((shape) => shape === 'lamp' || shape === 'glass'))
      material.dispose()
    this.batches.clear()
  }
}

export function addScenery(
  track: TrackSpec,
  group: Group,
  batch: SceneryBatch,
  boundaries: { side: -1 | 1; points: Vector3[] }[],
) {
  let seed = 983
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x100000000
  }
  const coast = track.id === 'sunset-coast',
    city = track.id === 'metro-harbor'
  addAtmosphere(track, group)
  const runoffEdge = track.width / 2 + track.runoff
  const propClearance = runoffEdge + (coast ? 6 : city ? 8 : 12)
  const clearOfTrack = (p: Vector3, clearance: number) =>
    track.points.every((point) => (point.x - p.x) ** 2 + (point.z - p.z) ** 2 > clearance ** 2)

  if (track.id === 'cedar-ridge') {
    addForest(track, batch, rand, clearOfTrack)
    addTrackside(track, batch, boundaries)
    return
  }
  if (track.id === 'tokyo-rain') {
    group.add(createRain())
    return addTokyo(track, group, batch, rand, clearOfTrack)
  }

  for (let j = 0; j < track.points.length; j += 6) {
    const side = rand() > 0.5 ? 1 : -1
    const distance = track.width / 2 + track.runoff + 5 + rand() * 32
    const p = trackPoint(track, j, side * distance)
    // Keep scenery outside neighboring lanes in hairpins.
    if (!clearOfTrack(p, propClearance)) continue
    const height = 5 + rand() * 6
    if (coast) {
      if (p.x < -34) continue
      p.y = -1.5 + height / 2
      batch.add('trunk', p, [0.68, height, 0.68], 0x786240)
      const crown = p.clone()
      crown.y += height * 0.48
      for (let f = 0; f < 7; f++) {
        const yaw = (f * Math.PI * 2) / 7 + rand() * 0.26
        const leaf = crown.clone().add(new Vector3(
          Math.sin(yaw) * 1.62, 0.20 + rand() * 0.42, Math.cos(yaw) * 1.62,
        ))
        batch.add(
          'rock',
          leaf,
          [0.74 + rand() * 0.45, 0.35, 3.6 + rand() * 1.3],
          f % 2 ? 0x546c38 : 0x73834c,
          yaw,
          0.12 + rand() * 0.3,
        )
      }
      for (let c = 0; c < 5; c++) {
        const tuft = p.clone().add(new Vector3((rand() - 0.5) * 9, 0, (rand() - 0.5) * 9))
        tuft.y = -1
        batch.add('cone', tuft, [0.75 + rand(), 0.72 + rand(), 0.75], c % 2 ? 0x8e9358 : 0x616e43, rand() * 6)
      }
    } else if (city) {
      if (p.x > 165) continue
      const h = 6 + rand() * 22
      p.y = h * 0.5 - 1.6
      const width = 5 + rand() * 7,
        depth = 5 + rand() * 10
      batch.add(
        'box',
        p,
        [width, h, depth],
        [0x52676e, 0x778487, 0x666964, 0x938b77][j % 4],
      )
      for (let level = 4; level < h - 0.8; level += 3.2) {
        const stripe = p.clone()
        stripe.y = level - 1.6
        batch.add('box', stripe, [width + 0.12, 0.13, depth + 0.12], 0x374b51)
        for (let bay = -1; bay <= 1; bay++) {
          const glass = stripe.clone().add(new Vector3(bay * width * 0.28, 0.77, 0))
          batch.add('box', glass, [width * 0.16, 1.2, depth + 0.05],
            (j + bay + Math.floor(level)) % 5 === 0 ? 0xc4a778 : 0x374f59)
        }
      }
      batch.add('box', p.clone().setY(h - 1.45), [width + 0.36, 0.38, depth + 0.36], 0x49595a)
    } else {
      const h = 10 + rand() * 22
      p.y = h * 0.42 - 2.3
      const yaw = rand() * 6
      batch.add('rock', p, [8 + rand() * 6, h, 10 + rand() * 6], 0xa0664a, yaw, 0.10)
      for (let layer = 0; layer < 3; layer++) {
        const ledge = p.clone().add(new Vector3(layer * 0.65, (layer - 1) * h * 0.22, layer * -0.7))
        batch.add('rock', ledge, [11 - layer, h * 0.24, 13 - layer],
          [0x8b5744, 0xc08960, 0xa97454][layer], yaw, layer * 0.04)
      }
      const tree = p.clone().addScaledVector(track.rights[j], -side * 5.5)
      if (j % 12 === 0 && clearOfTrack(tree, runoffEdge + 2)) {
        const height = 4 + rand() * 3
        batch.add('trunk', tree.clone().setY(height * 0.5 - 1.5), [0.32, height, 0.32], 0x664b3a)
        for (let tier = 0; tier < 3; tier++) {
          tree.y = height * (0.55 + tier * 0.2) - 1.45
          const width = height * (0.38 - tier * 0.077)
          batch.add('cone', tree, [width, height * 0.45, width], tier % 2 ? 0x53664f : 0x607457)
        }
      }
    }
  }
  for (let i = 0; i < 46; i++) {
    const a = (i * Math.PI * 2) / 46,
      r = (coast ? 290 : 215) + rand() * 78,
      h = 22 + rand() * (coast ? 43 : city ? 48 : 74)
    const p = new Vector3(65 + Math.cos(a) * r, h * 0.27 - 5, Math.sin(a) * r)
    if ((coast && p.x < -30) || (city && p.x > 180)) continue
    batch.add(
      city ? 'box' : 'rock',
      p,
      [city ? 12 + rand() * 13 : 48 + rand() * 44, h, city ? 16 : 47 + rand() * 24],
      city ? 0x667b86 : coast ? 0x8c8177 : 0x9b715e,
      a,
    )
  }
  addTrackside(track, batch, boundaries)
  if (city) {
    batch.add('box', new Vector3(175, -1.23, -31), [10, 1.05, 345], 0x707c7d)
    for (let j = 0; j < 64; j++) {
      const x = 172 + (j % 2) * 4.7, z = -185 + Math.floor(j / 4) * 17
      const y = (j % 4 < 2 ? 0.37 : 2.91) + (Math.floor(j / 8) % 3 === 0 ? -2.54 : 0)
      if (y < 0 || !clearOfTrack(new Vector3(x, y, z), 13)) continue
      batch.add('box', new Vector3(x, y, z), [2.6, 2.52, 12], [0x627e78, 0x9f6349, 0xa88a58, 0x536f80][j % 4])
      batch.add('box', new Vector3(x, y + 1.22, z), [2.67, 0.13, 12.1], 0x46575b)
    }
    for (let c = 0; c < 3; c++) {
      const z = -157 + c * 47
      const gold = 0xb98b47
      for (const side of [-1, 1]) {
        const support = new Vector3(181, 10, z + side * 5)
        batch.add('box', support, [1.35, 23, 1.35], gold)
        support.y = 0.3
        batch.add('box', support, [3.7, 2.1, 3.7], 0x596364)
      }
      batch.add('box', new Vector3(181, 20.2, z), [2.1, 1.15, 11.5], gold)
      batch.add('box', new Vector3(187, 23.3, z), [27, 1.65, 1.75], 0xd0a25e)
      batch.add('box', new Vector3(181, 22, z), [2.4, 2.6, 4.2], 0x6d766c)
      batch.add('box', new Vector3(196, 17, z), [0.15, 11, 0.15], 0x444e50)
      batch.add('box', new Vector3(196, 11.5, z), [2.6, 0.38, 1.8], gold)
      batch.add('lamp', new Vector3(199, 23.3, z), [0.3, 0.3, 0.3], 0xffdba3)
    }
  }
}

function addTrackside(
  track: TrackSpec,
  batch: SceneryBatch,
  boundaries: { side: -1 | 1; points: Vector3[] }[],
) {
  const coast = track.id === 'sunset-coast'
  const harbor = track.id === 'metro-harbor'
  for (const { side, points } of boundaries) {
    for (let i = 5; i < points.length - 4; i += 9) {
      const p = points[i].clone().addScaledVector(track.rights[i], side * 0.13)
      const t = track.tangents[i]
      const yaw = Math.atan2(t.x, t.z)
      p.y += (harbor ? 1.08 : 0.93) + 0.12
      batch.add('box', p, [0.22, 0.31, 0.2], 0x344443, yaw)
      const lens = p.clone().addScaledVector(t, -0.106)
      lens.y += 0.055
      batch.add('lamp', lens, [0.13, 0.11, 0.025], harbor ? 0xffc46e : 0xf8dfaa, yaw)
    }
  }
  const { side, points } = boundaries[1]
  for (let i = 11; i < points.length - 10; i += harbor ? 13 : 24) {
    const t = track.tangents[i], yaw = Math.atan2(t.x, t.z)
    const p = points[i].clone().addScaledVector(track.rights[i], side * 0.56)
    const clearance = track.width / 2 + 1.3
    if (track.points.some((q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < clearance ** 2)) continue
    if (harbor || coast) {
      const height = harbor ? 6 : 4.6
      const lamp = p.clone().setY(p.y + height)
      p.y += height / 2
      batch.add('trunk', p, [0.19, height, 0.19], 0x435052)
      lamp.addScaledVector(track.rights[i], -0.42)
      batch.add('box', lamp, [1.18, 0.17, 0.45], 0x39474a, yaw)
      lamp.y -= 0.1
      batch.add('lamp', lamp, [0.78, 0.06, 0.33], 0xffe5ba, yaw)
    } else {
      p.y += 1.2
      batch.add('box', p, [0.13, 2.4, 0.13], 0x54453d, yaw)
      p.y += 0.63
      batch.add('box', p, [1.5, 0.91, 0.15], 0x372f2a, yaw)
      p.addScaledVector(t, -0.087)
      batch.add('box', p, [0.81, 0.15, 0.04], 0xf2bd5d, yaw, 0, 0.48)
      p.y -= 0.35
      batch.add('box', p, [0.81, 0.15, 0.04], 0xf2bd5d, yaw, 0, -0.48)
    }
  }
}

export function disposeScene(group: Group) {
  const geometries = new Set<BufferGeometry>(),
    materials = new Set<Material>()
  const textures = new Set<Texture>()
  group.traverse((object) => {
    if (object instanceof InstancedMesh) object.dispose()
    if (object instanceof Mesh || object instanceof LineSegments) {
      geometries.add(object.geometry)
      const set = Array.isArray(object.material)
        ? object.material
        : [object.material]
      for (const material of set) {
        materials.add(material)
        for (const value of Object.values(material))
          if (value instanceof Texture) textures.add(value)
      }
    }
    if (
      'shadow' in object &&
      object.shadow &&
      typeof object.shadow === 'object' &&
      'dispose' in object.shadow
    )
      (object.shadow as { dispose(): void }).dispose()
  })
  textures.forEach((t) => t.dispose())
  geometries.forEach((g) => g.dispose())
  materials.forEach((m) => m.dispose())
  group.clear()
}
