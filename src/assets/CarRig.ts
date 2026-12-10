import type { Group, MeshStandardMaterial, Object3D, Vector3, Vector4 } from 'three'

export interface CarRig {
  root: Group
  wheels: Object3D[]
  wheelSteering?: Object3D[]
  wheelBase: Vector3[]
  brakes: MeshStandardMaterial[]
  eye: Object3D
  exhaust: Object3D[]
  reflective: MeshStandardMaterial[]
  dent?: { value: Vector4 }
}
