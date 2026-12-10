import * as T from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { AssetRegistry } from '../assets/AssetRegistry'
import {
  bakeStatic,
  box,
  disposeTree,
  material,
  textTexture,
} from '../assets/mesh'
import type { CarRig } from '../assets/CarRig'
import type { CarSpec } from '../config/cars'

const platformShader = {
  name: 'ShowroomTurntable',
  uniforms: {
    color: { value: new T.Color() },
    tDiffuse: { value: null },
    textureMatrix: { value: new T.Matrix4() },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 reflectionUV;
    varying vec3 surfacePosition;
    varying vec2 deckPosition;
    void main() {
      vec4 local = vec4(position, 1.0);
      reflectionUV = textureMatrix * local;
      surfacePosition = (modelMatrix * local).xyz;
      deckPosition = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * local;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec4 reflectionUV;
    varying vec3 surfacePosition;
    varying vec2 deckPosition;
    void main() {
      vec2 uv = reflectionUV.xy / reflectionUV.w;
      vec2 blur = vec2(0.0024, 0.0045);
      vec3 reflected = texture2D(tDiffuse, uv).rgb * 0.40;
      reflected += (
        texture2D(tDiffuse, uv + vec2(blur.x, 0.0)).rgb +
        texture2D(tDiffuse, uv - vec2(blur.x, 0.0)).rgb +
        texture2D(tDiffuse, uv + vec2(0.0, blur.y)).rgb +
        texture2D(tDiffuse, uv - vec2(0.0, blur.y)).rgb
      ) * 0.15;
      float viewAngle = normalize(cameraPosition - surfacePosition).y;
      float sheen = pow(1.0 - max(viewAngle, 0.0), 2.0);
      float edge = 1.0 - smoothstep(3.36, 3.53, length(deckPosition));
      float grain = 0.94 + sin(length(deckPosition) * 780.0) * 0.047;
      vec3 base = vec3(0.065, 0.087, 0.101) * grain;
      gl_FragColor = vec4(mix(base, reflected, (0.35 + sheen * 0.41) * edge), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
}

export class GarageScene {
  readonly scene = new T.Scene()
  readonly camera = new T.PerspectiveCamera(36, 1, 0.1, 95)
  private rig?: CarRig
  private shownCar?: string
  private readonly platform = new T.Group()
  private reflector?: Reflector
  private angle = 0.58
  private lastTouch = 0
  private seq = 0
  private drag: number | null = null
  private elevation = 0.2
  private lastFrame = -Infinity
  private environment: T.WebGLRenderTarget
  readonly sun = new T.DirectionalLight(0xf7ffe9, 3)
  constructor(
    private mount: HTMLElement,
    renderer: T.WebGLRenderer,
    private registry: AssetRegistry,
  ) {
    this.scene.background = new T.Color(0x222e35)
    this.scene.fog = new T.FogExp2(0x223038, 0.022)
    const pmrem = new T.PMREMGenerator(renderer),
      room = new RoomEnvironment()
    this.environment = pmrem.fromScene(room, 0.035)
    this.scene.environment = this.environment.texture
    this.scene.environmentIntensity = 0.76
    room.dispose()
    pmrem.dispose()
    const hemi = new T.HemisphereLight(0xe5efff, 0x4e5759, 0.88)
    this.sun.intensity = 2.15
    this.sun.position.set(-4, 8, -3)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
    Object.assign(this.sun.shadow.camera, {
      left: -4.8,
      right: 4.8,
      top: 4.8,
      bottom: -4.8,
      near: 0.5,
      far: 20,
    })
    this.sun.shadow.normalBias = 0.015
    this.scene.add(hemi, this.sun)
    const rim = new T.DirectionalLight(0xc0e4ff, 2.5)
    rim.position.set(4, 4, 3)
    this.scene.add(rim)
    const set = new T.Group(),
      wall = material(0x26353c, 0.27, 0.81),
      floor = material(0x202a30, 0.11, 0.85),
      edge = material(0x141d22, 0.54, 0.49),
      concrete = material(0x2d3d44, 0.28, 0.49)
    box(set, floor, 0, -0.22, 0, 65, 0.2, 65)
    const studioRing = (
      radius: number,
      height: number,
      y: number,
      mat: T.Material,
    ) => {
      const o = new T.Mesh(
        new T.CylinderGeometry(radius, radius, height, 96),
        mat,
      )
      o.position.y = y
      o.receiveShadow = true
      set.add(o)
    }
    studioRing(3.6, 0.13, -0.057, edge)
    studioRing(3.54, 0.032, 0.019, concrete)
    if (renderer.extensions.has('EXT_color_buffer_float')) {
      this.reflector = new Reflector(new T.CircleGeometry(3.53, 112), {
        textureWidth: 512, textureHeight: 384, clipBias: 0.001, multisample: 0,
        shader: platformShader,
      })
      this.reflector.rotation.x = -Math.PI / 2
      this.reflector.position.y = 0.037
      this.scene.add(this.reflector)
    }
    function ring(radius: number, thickness: number, y: number, color: number) {
      const o = new T.Mesh(
        new T.RingGeometry(radius - thickness, radius, 128),
        new T.MeshBasicMaterial({ color, side: T.DoubleSide }),
      )
      o.rotation.x = -Math.PI / 2
      o.position.y = y
      set.add(o)
    }
    ring(3.52, 0.025, 0.039, 0xd2ec87)
    ring(3.39, 0.008, 0.039, 0x586d71)
    const lamp = new T.MeshBasicMaterial({ color: 0xd3dfd9 }),
      trim = material(0x1d292f, 0.56, 0.42)
    const paint = material(0xb1c772, 0.12, 0.64)
    const cabinet = material(0x465c5f, 0.36, 0.55)
    const tire = material(0x1a2125, 0.05, 0.93)
    const accentLamp = new T.MeshBasicMaterial({ color: 0xaeea8f })
    for (let side = 0; side < 4; side++) {
      const wallGroup = new T.Group()
      wallGroup.rotation.y = (side * Math.PI) / 2
      for (let i = -5; i <= 5; i++) {
        box(wallGroup, wall, i * 2.25, 2.25, 9.4, 2.23, 5.5, 0.15)
        box(wallGroup, trim, i * 2.25 + 1.07, 2.25, 9.26, 0.09, 5.5, 0.2)
        for (let k = 0; k < 3; k++)
          box(
            wallGroup,
            trim,
            i * 2.25,
            0.55 + k * 0.125,
            9.28,
            2.14,
            0.034,
            0.08,
          )
      }
      box(wallGroup, lamp, 0, 2.17, 9.18, 24, 0.062, 0.08)
      box(wallGroup, trim, 0, 2.3, 9.24, 24, 0.09, 0.13)
      for (let i = -3; i <= 3; i++) {
        box(wallGroup, trim, i * 3, 4.63, 6, 0.14, 0.2, 6.5)
        box(wallGroup, lamp, i * 3, 4.51, 6, 0.08, 0.035, 4)
      }
      for (let i = -4; i <= 4; i++) {
        const strip = box(
          wallGroup,
          lamp,
          i * 3.45,
          2.85,
          9.15,
          0.065,
          1.55,
          0.045,
        )
        strip.rotation.z = -0.48
      }
      if (side % 2 === 0) {
        box(wallGroup, edge, 0, 1.86, 9.11, 5.4, 3.75, 0.24)
        for (let slat = 0; slat < 14; slat++)
          box(wallGroup, cabinet, 0, 0.23 + slat * 0.245, 8.955, 4.77, 0.18, 0.10)
        for (const x of [-2.54, 2.54])
          box(wallGroup, accentLamp, x, 1.86, 8.93, 0.040, 3.55, 0.045)
      }
      for (const x of [-5.0, 5.0]) {
        box(wallGroup, cabinet, x, 0.57, 8.25, 2.1, 1.05, 0.72)
        box(wallGroup, trim, x, 1.12, 8.18, 2.24, 0.13, 0.92)
        for (let drawer = 0; drawer < 4; drawer++) {
          box(wallGroup, edge, x, 0.26 + drawer * 0.18, 7.865, 1.87, 0.12, 0.04)
          box(wallGroup, lamp, x, 0.294 + drawer * 0.18, 7.826, 0.58, 0.016, 0.035)
        }
      }
      for (let stack = 0; stack < 4; stack++) {
        const rubber = new T.Mesh(new T.TorusGeometry(0.37, 0.14, 9, 24), tire)
        rubber.rotation.x = Math.PI / 2
        rubber.position.set(side % 2 ? 2.18 : -7.05, 0.03 + stack * 0.253, 8.0)
        wallGroup.add(rubber)
      }
      for (const x of [-3.2, 3.2]) {
        box(wallGroup, paint, x, -0.116, 6.5, 0.042, 0.004, 3.6)
        for (let segment = 0; segment < 6; segment++) {
          const stripe = box(wallGroup, paint, x + segment * 0.44, -0.113, 7.2, 0.36, 0.004, 0.055)
          stripe.rotation.y = -0.75
        }
      }
      bakeStatic(wallGroup)
      wallGroup.traverse((o) => (o.castShadow = false))
      this.scene.add(wallGroup)
    }
    for (let i = 0; i < 48; i++) {
      const a = (i * Math.PI) / 24,
        o = box(
          this.platform,
          trim,
          Math.cos(a) * 3.29,
          0.039,
          Math.sin(a) * 3.29,
          i % 4 === 0 ? 0.102 : 0.05,
          0.003,
          0.011,
        )
      o.rotation.y = -a
    }
    bakeStatic(set)
    bakeStatic(this.platform)
    set.traverse((o) => (o.castShadow = false))
    this.platform.traverse((o) => (o.castShadow = false))
    this.scene.add(set, this.platform)
    const shadowMap = textTexture(
      (c) => {
        const grad = c.createRadialGradient(128, 128, 27, 128, 128, 127)
        grad.addColorStop(0, 'rgba(0,0,0,.93)')
        grad.addColorStop(0.65, 'rgba(0,0,0,.65)')
        grad.addColorStop(1, 'rgba(0,0,0,0)')
        c.fillStyle = grad
        c.fillRect(0, 0, 256, 256)
      },
      256,
      256,
    )
    const shadow = new T.Mesh(
      new T.PlaneGeometry(3.4, 5.6),
      new T.MeshBasicMaterial({
        map: shadowMap,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = 0.044
    this.scene.add(shadow)
    mount.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      this.drag = e.clientX
      this.lastTouch = performance.now()
      mount.setPointerCapture(e.pointerId)
    })
    mount.addEventListener('pointermove', (e) => {
      if (this.drag === null) return
      this.angle += (e.clientX - this.drag) * 0.009
      this.elevation = T.MathUtils.clamp(
        this.elevation + e.movementY * 0.002,
        0.12,
        0.65,
      )
      this.drag = e.clientX
    })
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
      mount.addEventListener(event, () => {
        this.drag = null
        this.lastTouch = performance.now()
      })
  }
  async select(spec: CarSpec, color: string) {
    const seq = ++this.seq
    if (this.shownCar === spec.id && this.rig) {
      for (const material of this.rig.reflective)
        if (material.name === 'Paint') material.color.set(color)
      return
    }
    const rig = await this.registry.car(spec, color)
    if (seq !== this.seq) {
      this.registry.release(rig)
      return
    }
    if (this.rig) this.registry.release(this.rig)
    this.rig = rig
    this.shownCar = spec.id
    rig.root.position.y = spec.wheelRadius + 0.039
    this.platform.add(rig.root)
  }
  draw(renderer: T.WebGLRenderer, dt: number) {
    const w = this.mount.clientWidth,
      h = this.mount.clientHeight
    if (!w || !h) return
    const now = performance.now(),
      interval = document.querySelector('dialog[open]')
        ? 500
        : this.drag === null
          ? 1000 / 30
          : 0
    if (now - this.lastFrame < interval) return
    dt = Math.min(0.2, (now - this.lastFrame) / 1000)
    this.lastFrame = now
    const ratio = renderer.getPixelRatio()
    if (
      renderer.domElement.width !== Math.floor(w * ratio) ||
      renderer.domElement.height !== Math.floor(h * ratio)
    )
      renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    if (
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      this.drag === null &&
      performance.now() - this.lastTouch > 8000
    )
      this.platform.rotation.y += dt * 0.125
    const aspect = this.camera.aspect
    const dist = 8.2
    // Widen the vertical field of view on portrait screens while the camera stays inside the bay.
    this.camera.fov = Math.max(36, T.MathUtils.radToDeg(2 * Math.atan(0.39 / aspect)))
    if (this.reflector) {
      const target = this.reflector.getRenderTarget()
      const width = Math.max(1, Math.min(700, Math.round(w * ratio * 0.60)))
      const height = Math.max(1, Math.round(width / aspect))
      if (target.width !== width || target.height !== height) target.setSize(width, height)
    }
    this.camera.position.set(
      -Math.cos(this.angle) * dist,
      0.8 + dist * this.elevation,
      -Math.sin(this.angle) * dist,
    )
    this.camera.lookAt(0, aspect < 1 ? 0.17 : 0.64, 0)
    this.camera.updateProjectionMatrix()
    renderer.render(this.scene, this.camera)
  }
  dispose() {
    ++this.seq
    if (this.reflector) {
      this.reflector.dispose()
      this.reflector.geometry.dispose()
      this.reflector.removeFromParent()
    }
    disposeTree(this.scene)
    this.environment.dispose()
  }
}
