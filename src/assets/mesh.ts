import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
export function disposeTree(root: T.Object3D) {
  const geos = new Set<T.BufferGeometry>(),
    mats = new Set<T.Material>(),
    maps = new Set<T.Texture>()
  root.traverse((o) => {
    if (
      o instanceof T.Mesh ||
      o instanceof T.Points ||
      o instanceof T.LineSegments
    ) {
      geos.add(o.geometry)
      for (const m of [o.material].flat()) {
        mats.add(m)
        for (const v of Object.values(m))
          if (v instanceof T.Texture) maps.add(v)
      }
    }
    if (o instanceof T.Light && 'shadow' in o)
      (o as T.DirectionalLight).shadow?.dispose()
  })
  for (const g of geos) g.dispose()
  for (const m of mats) m.dispose()
  for (const t of maps) t.dispose()
  root.removeFromParent()
}
export const material = (
  color: T.ColorRepresentation,
  metalness = 0.12,
  roughness = 0.45,
) => new T.MeshStandardMaterial({ color, metalness, roughness })
export function box(
  g: T.Object3D,
  m: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  l: number,
) {
  const o = new T.Mesh(new T.BoxGeometry(w, h, l), m)
  o.position.set(x, y, z)
  g.add(o)
  o.castShadow = o.receiveShadow = true
  return o
}
export function bakeStatic(g: T.Group) {
  const sets = new Map<T.Material, T.BufferGeometry[]>()
  for (const o of [...g.children]) {
    if (!(o instanceof T.Mesh) || Array.isArray(o.material)) continue
    o.updateMatrix()
    const geo = o.geometry.index
      ? o.geometry.toNonIndexed()
      : o.geometry.clone()
    geo.applyMatrix4(o.matrix)
    geo.deleteAttribute('uv1')
    if (!geo.attributes.uv)
      geo.setAttribute(
        'uv',
        new T.Float32BufferAttribute(
          new Float32Array(geo.attributes.position.count * 2),
          2,
        ),
      )
    const geos = sets.get(o.material) || []
    geos.push(geo)
    sets.set(o.material, geos)
    o.geometry.dispose()
    g.remove(o)
  }
  for (const [mat, geos] of sets) {
    const geo = mergeGeometries(geos)
    if (geo) {
      const o = new T.Mesh(geo, mat)
      o.castShadow = o.receiveShadow = true
      g.add(o)
    }
    for (const g of geos) g.dispose()
  }
}
export function textTexture(
  draw: (c: CanvasRenderingContext2D) => void,
  w = 512,
  h = 256,
) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
