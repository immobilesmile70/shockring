import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshPhysicalMaterial,
  RepeatWrapping,
  Vector2,
} from 'three'
import type { TrackSpec } from '../config/tracks'

function roadTextures() {
  const size = 128
  const height = new Float32Array(size * size)
  const albedo = new Uint8Array(height.length * 4)
  const normals = new Uint8Array(albedo.length)
  const roughness = new Uint8Array(albedo.length)
  let seed = 7229
  for (let i = 0; i < height.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    height[i] = (seed >>> 16) / 65535
  }
  const at = (x: number, y: number) => height[(y & (size - 1)) * size + (x & (size - 1))]
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const h = at(x, y)
      const patch = Math.sin((x + y * 2) * Math.PI / 64) * Math.cos(y * Math.PI / 32)
      const grain = 126 + h * 91 + patch * 11
      albedo.set([grain, grain, grain, 255], i)
      const dx = (at(x - 1, y) - at(x + 1, y)) * 0.72
      const dy = (at(x, y - 1) - at(x, y + 1)) * 0.72
      const inv = 1 / Math.hypot(dx, dy, 1)
      normals.set([(dx * inv * 0.5 + 0.5) * 255, (dy * inv * 0.5 + 0.5) * 255, (inv * 0.5 + 0.5) * 255, 255], i)
      const grit = 183 + h * 38 + patch * 27
      roughness.set([grit, grit, grit, 255], i)
    }

  function texture(pixels: Uint8Array) {
    const map = new DataTexture(pixels, size, size)
    map.wrapS = map.wrapT = RepeatWrapping
    map.minFilter = LinearMipmapLinearFilter
    map.magFilter = LinearFilter
    map.generateMipmaps = true
    map.anisotropy = 4
    map.needsUpdate = true
    return map
  }

  return { map: texture(albedo), normalMap: texture(normals), roughnessMap: texture(roughness) }
}

export function trackMaterials(track: TrackSpec) {
  const textures = roadTextures()
  const wet = track.id === 'tokyo-rain'
  const paved = wet || track.id === 'metro-harbor'
  const road = new MeshPhysicalMaterial({
    ...textures,
    color: wet ? 0x384453 : paved ? 0x454d54 : 0x444543,
    normalScale: new Vector2(0.55, 0.55),
    roughness: wet ? 0.46 : 0.95,
    clearcoat: wet ? 0.96 : 0.15,
    clearcoatRoughness: wet ? 0.19 : 0.7,
    clearcoatNormalMap: textures.normalMap,
    clearcoatNormalScale: new Vector2(0.12, 0.12),
  })
  const shoulder = new MeshPhysicalMaterial({
    ...textures,
    color: paved ? 0x697477 : track.id === 'canyon-switchbacks' ? 0x9a6b4d : track.ground,
    roughness: wet ? 0.64 : 1,
    normalScale: new Vector2(0.8, 0.8),
    clearcoat: wet ? 0.48 : 0,
    clearcoatRoughness: 0.31,
  })
  return [road, shoulder]
}
