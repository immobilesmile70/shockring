import * as T from 'three'
import { particleLayer } from '../camera/CameraRig'
import type { CarState } from '../core/RaceTypes'
import type { CarEntity } from './CarEntity'

const smoke = 0, spark = 1, boost = 2, spray = 3
const count = 640
const dustColor = [0.36, 0.26, 0.17], smokeColor = [0.43, 0.46, 0.48]
const sparkColor = [3.8, 1.33, 0.28], boostColor = [0.25, 1.0, 3.6]
const sprayColor = [0.32, 0.44, 0.59]

export class Particles {
  private readonly position = new Float32Array(count * 3)
  private readonly velocity = new Float32Array(count * 3)
  private readonly tint = new Float32Array(count * 3)
  private readonly state = new Float32Array(count * 4) // Remaining life, lifetime, scale, particle kind
  private readonly origin = new T.Vector3()
  private readonly direction = new T.Vector3()
  private readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private cursor = 0
  private active = 0

  constructor(scene: T.Scene, private readonly wet = false) {
    const geometry = new T.InstancedBufferGeometry()
    const quad = new T.PlaneGeometry(1, 1, 2, 2)
    geometry.setIndex(quad.index)
    geometry.setAttribute('position', quad.attributes.position)
    geometry.setAttribute('uv', quad.attributes.uv)
    for (const [key, values, width] of [
      ['center', this.position, 3], ['motion', this.velocity, 3],
      ['tint', this.tint, 3], ['state', this.state, 4],
    ] as const) {
      const attribute = new T.InstancedBufferAttribute(values, width)
      attribute.setUsage(T.DynamicDrawUsage)
      geometry.setAttribute(key, attribute)
    }
    geometry.instanceCount = 0
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { elapsed: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 center, motion, tint;
        attribute vec4 state;
        uniform float elapsed;
        varying vec2 shapeUV;
        varying vec3 particleColor;
        varying float age, kind, seed;
        void main() {
          float life = clamp(state.x / max(0.001, state.y), 0.0, 1.0);
          kind = state.w;
          age = life;
          seed = fract(dot(center, vec3(0.21, 0.36, 0.568)));
          shapeUV = uv - 0.5;
          particleColor = tint;
          vec4 view = viewMatrix * vec4(center, 1.0);
          vec2 flow = (viewMatrix * vec4(motion, 0.0)).xy;
          vec2 axis = normalize(flow + vec2(0.0001));
          vec2 side = vec2(-axis.y, axis.x);
          vec2 point = position.xy;
          float size = state.z;
          if (kind == 1.0 || kind == 2.0) {
            float stretch = 1.0 + min(7.0, length(flow) * 0.75) * life;
            view.xy += (axis * point.y * stretch + side * point.x) * size * (0.48 + life * 0.52);
          } else {
            float swell = 1.0 + 2.3 * (1.0 - life);
            float curl = sin(elapsed * 5.0 + seed * 24.0 + point.y * 6.0) * (1.0 - life) * 0.28;
            point.x += curl * (1.0 - abs(point.y));
            point.y += cos(point.x * 6.0 + seed * 15.0) * 0.13 * (1.0 - life);
            view.xy += (point + axis * point.y * 0.27) * size * swell;
          }
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 shapeUV;
        varying vec3 particleColor;
        varying float age, kind, seed;
        void main() {
          float d = length(shapeUV);
          float alpha = 1.0 - smoothstep(0.04, 0.5, d);
          if (kind == 0.0 || kind == 3.0) {
            float swirl = sin(shapeUV.x * 19.0 + seed * 22.0) * sin(shapeUV.y * 17.0 - seed * 15.0);
            alpha *= (0.75 + swirl * 0.25) * (kind == 3.0 ? 0.26 : 0.37);
          } else {
            alpha *= 1.0 - smoothstep(0.11, 0.48, abs(shapeUV.x));
          }
          alpha *= smoothstep(0.0, 0.48, age);
          if (alpha < 0.012) discard;
          gl_FragColor = vec4(particleColor, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
    this.mesh = new T.Mesh(geometry, material)
    this.mesh.name = 'Driving particles'
    this.mesh.layers.set(particleLayer)
    this.mesh.renderOrder = 3
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }

  emit(entity: CarEntity, car: CarState, density: string, dt: number) {
    if (density === 'off' || car.ghost) return
    const detail = density === 'low' ? 0.42 : 1
    if (entity.hit) {
      this.origin.copy(entity.rig.root.position).addScaledVector(entity.hitDirection, 0.94)
      this.origin.y += 0.22
      for (let i = 0; i < (15 + entity.hit * 34) * detail; i++) {
        this.direction.set((Math.random() - 0.5) * 7.5, 0.9 + Math.random() * 5.7, (Math.random() - 0.5) * 7.5)
        this.direction.addScaledVector(entity.hitDirection, -1.4 - 4 * Math.random())
        this.spawn(spark, 0.19 + Math.random() * 0.34, 0.026 + Math.random() * 0.043, sparkColor)
      }
    }
    const tire = car.drifting || (car.offTrack && car.speed > 15)
    if (!car.boosting && !tire && !(this.wet && car.speed > 23)) return
    const kind = car.boosting ? boost : this.wet ? spray : smoke
    const rate = kind === boost ? 48 : tire ? 53 : 32
    const amount = dt * rate * detail
    const n = Math.floor(amount) + Number(Math.random() < amount % 1)
    for (let i = 0; i < n; i++) {
      const side = this.cursor % 2
      const emitter = kind === boost ? entity.rig.exhaust[side] : entity.rig.wheels[2 + side]
      emitter.getWorldPosition(this.origin)
      if (kind !== boost) this.origin.y -= 0.24
      this.direction.set((Math.random() - 0.5) * 2.2 - car.velocity[0] * 0.13,
        kind === boost ? 0.18 : 0.66 + Math.random() * 0.82,
        (Math.random() - 0.5) * 2.2 - car.velocity[2] * 0.13)
      this.spawn(kind, kind === boost ? 0.18 : kind === spray ? 0.48 : 0.73, kind === boost ? 0.24 : 0.42,
        kind === boost ? boostColor : kind === spray ? sprayColor : car.offTrack ? dustColor : smokeColor)
    }
  }

  private spawn(kind: number, life: number, size: number, color: number[]) {
    const i = this.cursor++ % count
    this.active = Math.max(this.active, i + 1)
    this.origin.toArray(this.position, i * 3)
    this.direction.toArray(this.velocity, i * 3)
    this.tint.set(color, i * 3)
    this.state.set([life, life, size, kind], i * 4)
  }

  update(dt: number) {
    if (!this.active) return
    let living = 0
    for (let i = 0; i < this.active; i++) {
      const j = i * 4, k = i * 3
      if (this.state[j] <= 0) continue
      this.state[j] -= dt
      if (this.state[j] <= 0) continue
      living = i + 1
      const kind = this.state[j + 3]
      this.velocity[k + 1] -= dt * (kind === spark ? 10 : kind === spray ? 2.8 : 0)
      this.position[k] += this.velocity[k] * dt
      this.position[k + 1] += this.velocity[k + 1] * dt
      this.position[k + 2] += this.velocity[k + 2] * dt
    }
    this.active = this.mesh.geometry.instanceCount = living
    this.mesh.material.uniforms.elapsed.value += dt
    for (const name of ['center', 'motion', 'tint', 'state'])
      this.mesh.geometry.getAttribute(name).needsUpdate = true
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
