import * as T from 'three'
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { assets } from '../config/assets'
import type { CarSpec } from '../config/cars'
import type { CarRig } from './CarRig'
import { disposeTree } from './mesh'
export class AssetRegistry {
  private draco?: DRACOLoader
  private loader?: Promise<GLTFLoader>
  private disposed = false
  async model(url: string | null) {
    if (!url) return
    try {
      this.loader ??= Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/loaders/DRACOLoader.js'),
      ]).then(([{ GLTFLoader }, { DRACOLoader }]) => {
        if (this.disposed) throw new Error('Asset registry is disposed')
        this.draco = new DRACOLoader().setDecoderPath(assets.dracoPath)
        return new GLTFLoader().setDRACOLoader(this.draco)
      })
      return (await (await this.loader).loadAsync(url)).scene
    } catch (e) {
      console.warn('Asset load failed', url, e)
    }
  }
  async car(spec: CarSpec, color: string): Promise<CarRig> {
    if (spec.modelUrl?.toLowerCase().endsWith('.fbx')) {
      const { loadImportedCar } = await import('./ImportedCar')
      return await loadImportedCar(spec.modelUrl, spec, color)
    }
    const model = await this.model(spec.modelUrl)
    if (!model) throw new Error('Vehicle model could not load for ' + spec.name)
    const root = new T.Group()
    root.add(model)
    const bounds = new T.Box3().setFromObject(model),
      length = bounds.max.z - bounds.min.z
    if (spec.normalizeModel && length > 0) {
      const scale = spec.chassisSize[2] / length,
        center = bounds.getCenter(new T.Vector3())
      model.scale.multiplyScalar(scale)
      model.position.set(
        -center.x * scale,
        -bounds.min.y * scale - spec.wheelRadius,
        -center.z * scale,
      )
    }
    root.updateMatrixWorld(true)
    const node = (name: string, fallback: number[]) => {
      const n = model.getObjectByName(name)
      if (n) return n
      const o = new T.Object3D()
      o.name = name
      o.position.set(fallback[0], fallback[1], fallback[2])
      root.add(o)
      return o
    }
    const wheels = ['FL', 'FR', 'RL', 'RR'].map((n, i) => {
      const original = node('Wheel_' + n, spec.wheelPositions[i]),
        pivot = new T.Group()
      pivot.position.copy(original.getWorldPosition(new T.Vector3()))
      root.add(pivot)
      pivot.attach(original)
      return pivot
    })
    const brakes: T.MeshStandardMaterial[] = []
    const reflective = new Set<T.MeshStandardMaterial>()
    model.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      o.castShadow = o.receiveShadow = true
      for (const m of [o.material].flat())
        if (m instanceof T.MeshStandardMaterial) {
          if (m.name === 'Paint' || (o.name === 'Chassis' && m.name === '')) {
            m.name = 'Paint'
            m.color.set(color)
            reflective.add(m)
          }
          if (/glass|windscreen|window/i.test(m.name)) reflective.add(m)
          if (o.name.startsWith('BrakeLights') || m.name === 'BrakeLights') {
            m.emissive.set(0xff1422)
            brakes.push(m)
          }
        }
    })
    const eye = node('DriverEye', [-0.34, 0.77, 0.1]),
      exhaust = [
        node('Exhaust_L', [-0.46, 0.09, spec.chassisSize[2] / 2]),
        node('Exhaust_R', [0.46, 0.09, spec.chassisSize[2] / 2]),
      ]
    return {
      root,
      wheels,
      wheelBase: wheels.map((w) => w.position.clone()),
      brakes,
      eye,
      exhaust,
      reflective: [...reflective],
    }
  }
  release(rig: CarRig) {
    disposeTree(rig.root)
  }
  dispose() {
    this.disposed = true
    this.draco?.dispose()
  }
}
