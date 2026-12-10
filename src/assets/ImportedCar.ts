import {
  Box3, Group, LoadingManager, Matrix4, Mesh, MeshPhysicalMaterial, Texture, TextureLoader,
  Vector3, Vector4, type MeshPhongMaterial,
} from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import type { CarSpec } from '../config/cars'
import type { CarRig } from './CarRig'
import { disposeTree } from './mesh'

type Wheel = readonly [tire: string, caliper: string, ...rollingParts: string[]]
interface Model {
  wheels: readonly [Wheel, Wheel, Wheel, Wheel]
  paint: string[]
  glass: string[]
  lenses?: string[]
  brakes: string[]
  lamps: string[]
  textures: Record<string, string>
  normals?: Record<string, string>
  backwards?: boolean
  steered?: boolean
}

const goodyear = {
  'goodyear_tire.tga': 'goodyear_tire.png',
  'goodyear_sidewall.tga': 'goodyear_sidewall.png',
  'grill.png': 'grill.png',
}
const tireNormals = { tyre: 'goodyear_tire_NM.png', sidewal: 'goodyear_sidewall_NM.png' }
const models: Record<string, Model> = {
  r8: {
    backwards: true,
    wheels: [['object008', 'object006'], ['object031', 'object032'], ['object035', 'object036'], ['object034', 'object033']],
    paint: ['Material.008'], glass: ['Material.001', 'Material.009'], lenses: ['Material.013', 'Material.027'],
    brakes: ['Material.028', 'Material.011'], lamps: ['bnfgndgfndfgm'],
    textures: { 'grill.png': 'GRILL.png', 'r8 interior.png': 'int.png' },
    normals: { grill: 'Grill_NM.png' },
  },
  corvette: {
    wheels: [
      ['Front_Left_Wheel', 'Front_Left_Brake_Caliper'], ['Front_Right_Wheel', 'Front_Right_Brake_Caliper'],
      ['Rear_Left_Wheel', 'Rear_Left_Brake_Caliper'], ['Rear_Right_Wheel', 'Rear_Right_Brake_Caliper'],
    ],
    paint: ['Body Color'], glass: ['Windshield', 'Other Glasses than Windshield', 'Dark Engine View Glass'],
    brakes: ['Taillights', 'Brake Lights'], lamps: ['Headlights', 'Day Lights', 'License Plate Lights'],
    textures: {
      'thread.png': 'Tire_Tread.png', 'sidewall.png': 'Tire_Sidewall.png', 'rims1.png': 'Rims.png',
      'grill1.png': 'Grille1.png', 'engine.png': 'Engine_Decals.png',
      'decal_emblem.png': 'Emblem.png', 'decal_badge.png': 'Emblem.png', 'carbon.png': 'Carbon_Fiber.png',
    },
  },
  gtr: {
    backwards: true, steered: true,
    wheels: [['wheel', 'cal'], ['wheel001', 'cal001'], ['wheel003', 'cal003'], ['wheel002', 'cal002']],
    paint: ['Material.003'], glass: ['Material.004'], lenses: ['Material.006'],
    brakes: ['Material.012', 'Material.017'], lamps: ['Material.016', 'Material.020'],
    textures: { ...goodyear, 'carbontexture.jpg': 'CarbonTexture.jpg' },
    normals: tireNormals,
  },
  mustang: {
    backwards: true, steered: true,
    wheels: [['wheel003', 'cal'], ['wheel000', 'cal001'], ['wheel002', 'cal003'], ['wheel001', 'cal002']],
    paint: ['Material.015', 'Material.018', 'BRED'], glass: ['Windows'], lenses: ['Glass'],
    brakes: ['RED'], lamps: ['LED', 'xenon', 'Light'],
    textures: goodyear,
    normals: { ...tireNormals, grill: 'grill_NM.png' },
  },
  italia: {
    backwards: true,
    wheels: [
      ['object037', 'object039', 'object038', 'object027'], ['object028', 'object030', 'object029', 'object026'],
      ['object034', 'object036', 'object035', 'object024'], ['object031', 'object033', 'object032', 'object025'],
    ],
    paint: ['Material.005'], glass: ['Material.002', 'Material.013'], lenses: ['Material.008'],
    brakes: ['Material.003', 'Material.001', 'Material.016'], lamps: ['emit', 'xenon'],
    textures: { 'grill.jpg': 'grill.jpg', 'carbon textures 2.png': 'Carbon Textures 2.png' },
    normals: { mesh: 'grill_nm.jpg', carbon: 'Carbon Textures 2 Normals.png' },
  },
  chiron: {
    backwards: true,
    wheels: [['Wheel', 'Wheel003'], ['Wheel001', 'Wheel002'], ['Wheel007', 'Wheel004'], ['Wheel006', 'Wheel005']],
    paint: ['Material.011'], glass: ['Material.013'], lenses: ['Material.004'],
    brakes: ['Material.020', 'Material.021'], lamps: ['LED', 'xenon'],
    textures: { 'gril.png': 'gril.png', 'carbontexture.jpg': 'CarbonTexture.jpg', 'universal wheel.png': 'Universal Wheel.png' },
    normals: { grils: 'grilnm.png', 'Material.028': 'Universal Wheel_NM.png' },
  },
}

class ModelTextures extends TextureLoader {
  constructor(private readonly files: Record<string, string>) { super() }

  override load(url: string): Texture<HTMLImageElement> {
    if (url.startsWith('blob:') || url.startsWith('data:')) return super.load(url)
    const name = url.split(/[\\/]/).at(-1)?.toLowerCase() ?? ''
    const file = this.files[name]
    if (file) return super.load('textures/' + encodeURIComponent(file))
    const missing = new Texture<HTMLImageElement>()
    missing.userData.missing = true
    return missing
  }
}

export async function loadImportedCar(path: string, spec: CarSpec, color: string): Promise<CarRig> {
  const folder = path.split('/').at(-2) ?? ''
  const setup = models[folder]
  if (!setup) throw new Error('No wheel and material mapping for ' + path)
  const url = import.meta.env.BASE_URL + path.replace(/^\/+/, '')
  const manager = new LoadingManager()
  manager.addHandler(/\.(png|jpe?g|tga)$/i, new ModelTextures(setup.textures))
  const model = await new FBXLoader(manager).loadAsync(url)
  const root = new Group()
  root.add(model)
  try {
    const axis = new Vector3(0, 1, 0)
    const wheelParts = setup.wheels.map((names, index) => names.map((name) => {
      const part = model.getObjectByName(name)
      if (!part) throw new Error('Missing vehicle part ' + name)
      if (index < 2 && setup.steered) part.rotateOnWorldAxis(axis, Math.PI / 10)
      return part
    }))
    if (setup.backwards) model.rotation.y = Math.PI
    const bounds = new Box3().setFromObject(model, true)
    const size = bounds.getSize(new Vector3()), center = bounds.getCenter(new Vector3())
    if (!Number.isFinite(size.z) || size.z <= 0) throw new Error('Invalid vehicle bounds')
    const scale = spec.normalizeModel ? spec.chassisSize[2] / size.z : 1
    model.scale.multiplyScalar(scale)
    model.position.set(-center.x * scale, -bounds.min.y * scale - spec.wheelRadius, -center.z * scale)
    root.updateMatrixWorld(true)

    const brakes: MeshPhysicalMaterial[] = [], reflective: MeshPhysicalMaterial[] = []
    const dent = { value: new Vector4(0, 0, 0, 0) }
    const carSpace = { value: new Matrix4() }
    const materials = new Map<MeshPhongMaterial, MeshPhysicalMaterial>()
    const normalLoader = new TextureLoader().setPath(url.slice(0, url.lastIndexOf('/') + 1) + 'textures/')
    function convert(original: MeshPhongMaterial) {
      const cached = materials.get(original)
      if (cached) return cached
      const name = original.name
      const paint = setup.paint.includes(name), glass = setup.glass.includes(name)
      const lens = setup.lenses?.includes(name) ?? false
      const brake = setup.brakes.includes(name), lamp = setup.lamps.includes(name)
      const rubber = /tyre|tire|sidewal/i.test(name) || (folder === 'chiron' && name === 'Material.028')
      const rim = /rim|chrome|aluminium/i.test(name)
      const map = original.map?.userData.missing ? null : original.map
      const normal = setup.normals?.[name]
      const normalMap = normal ? normalLoader.load(encodeURIComponent(normal)) : null
      if (normalMap && map) {
        normalMap.wrapS = map.wrapS
        normalMap.wrapT = map.wrapT
        normalMap.repeat.copy(map.repeat)
        normalMap.offset.copy(map.offset)
      }
      const finish = new MeshPhysicalMaterial({
        name: paint ? 'Paint' : brake ? 'BrakeLights' : name,
        color: paint ? color : brake ? 0xb62025 : glass ? 0x26343f : lens ? 0xaec6d2 :
          lamp ? 0xddeaf1 : rubber ? (map ? 0xa9a9a9 : 0x181b1d) :
          rim ? 0x858c91 : original.color,
        map,
        normalMap,
        metalness: paint || rim ? 0.59 : glass ? 0.32 : 0.08,
        roughness: paint ? 0.23 : glass || lens ? 0.16 : rim ? 0.28 : 0.74,
        clearcoat: paint || glass || lens ? 0.92 : 0,
        clearcoatRoughness: 0.14,
        transparent: lens,
        opacity: lens ? 0.24 : 1,
        depthWrite: !lens,
        side: original.side,
      })
      finish.visible = !/^Invisible/.test(name)
      if (brake || lamp) {
        finish.emissive.set(brake ? 0xff1825 : 0xcfe7ff)
        finish.emissiveIntensity = brake ? 0.65 : 0.5
      }
      if (brake) brakes.push(finish)
      if (paint || glass) reflective.push(finish)
      if (paint) {
        finish.onBeforeCompile = (shader) => {
          shader.uniforms.impactDent = dent
          shader.uniforms.carSpace = carSpace
          shader.vertexShader = 'uniform vec4 impactDent;\nuniform mat4 carSpace;\n' +
            shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
              #include <begin_vertex>
              if (impactDent.w > 0.001) {
                mat4 meshToCar = carSpace * modelMatrix;
                vec2 side = impactDent.xz;
                vec2 contact = side * vec2(${(spec.chassisSize[0] / 2).toFixed(3)}, ${(spec.chassisSize[2] * 0.47).toFixed(3)});
                vec3 delta = (meshToCar * vec4(position, 1.0)).xyz - vec3(contact.x, impactDent.y, contact.y);
                vec3 spread = delta * vec3(1.95, 4.0, 1.2);
                vec3 offset = vec3(-side.x, 0.0, -side.y) * exp(-dot(spread, spread)) * impactDent.w;
                transformed += inverse(mat3(meshToCar)) * offset;
              }
            `)
        }
        finish.customProgramCacheKey = () => 'imported-vehicle-dent-' + spec.id
      }
      materials.set(original, finish)
      return finish
    }
    model.traverse((object) => {
      if (!(object instanceof Mesh)) return
      const converted = [object.material].flat().map(convert)
      object.material = Array.isArray(object.material) ? converted : converted[0]
      object.castShadow = !converted.some((material) => material.transparent)
      object.receiveShadow = true
      if (converted.some((material) => material.name === 'Paint'))
        object.onBeforeRender = () => { carSpace.value.copy(root.matrixWorld).invert() }
    })
    for (const material of materials.keys()) {
      if (material.map?.userData.missing) material.map.dispose()
      material.dispose()
    }

    const hubs: Group[] = []
    const wheels = wheelParts.map(([tire, caliper, ...parts]) => {
      const hub = new Group(), spinning = new Group()
      hub.position.copy(tire.getWorldPosition(new Vector3()))
      root.add(hub)
      hub.add(spinning)
      hub.attach(caliper)
      spinning.attach(tire)
      for (const part of parts) spinning.attach(part)
      hubs.push(hub)
      return spinning
    })
    const attachment = (x: number, y: number, z: number) => {
      const point = new Group()
      point.position.set(x, y, z)
      root.add(point)
      return point
    }
    const rear = spec.chassisSize[2] / 2 - 0.07
    return {
      root, wheels, wheelSteering: hubs, wheelBase: hubs.map((hub) => hub.position.clone()),
      brakes, reflective, dent, eye: attachment(-0.34, size.y * scale * 0.63, -0.3),
      exhaust: [attachment(-0.48, 0.08, rear), attachment(0.48, 0.08, rear)],
    }
  } catch (error) {
    disposeTree(root)
    throw error
  }
}
