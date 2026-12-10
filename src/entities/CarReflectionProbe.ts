import {
  CubeCamera,
  HalfFloatType,
  LinearFilter,
  PMREMGenerator,
  type Object3D,
  type Scene,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
  WebGLCubeRenderTarget,
} from 'three'
import type { CarRig } from '../assets/CarRig'

export class CarReflectionProbe {
  private readonly target = new WebGLCubeRenderTarget(96, {
    type: HalfFloatType, minFilter: LinearFilter, generateMipmaps: false,
  })
  private readonly camera = new CubeCamera(0.12, 160, this.target)
  private readonly pmrem: PMREMGenerator
  private readonly original: (Texture | null)[]
  private filtered?: WebGLRenderTarget
  private untilCapture = 0.12

  constructor(renderer: WebGLRenderer, private readonly rig: CarRig) {
    this.pmrem = new PMREMGenerator(renderer)
    this.original = rig.reflective.map((material) => material.envMap)
  }

  update(renderer: WebGLRenderer, scene: Scene, dt: number, mirror?: Object3D) {
    this.untilCapture -= dt
    if (this.untilCapture > 0 || !this.rig.root.visible) return
    this.untilCapture = 0.72
    this.camera.position.copy(this.rig.root.position)
    this.camera.position.y += 0.54
    const shadowAuto = renderer.shadowMap.autoUpdate
    const mirrorVisible = mirror?.visible
    this.rig.root.visible = false
    if (mirror) mirror.visible = false
    renderer.shadowMap.autoUpdate = false
    try {
      this.camera.update(renderer, scene)
    } finally {
      this.rig.root.visible = true
      if (mirror) mirror.visible = Boolean(mirrorVisible)
      renderer.shadowMap.autoUpdate = shadowAuto
    }
    const firstCapture = !this.filtered
    this.filtered = this.pmrem.fromCubemap(this.target.texture, this.filtered)
    if (!firstCapture) return
    for (const material of this.rig.reflective) {
      material.envMap = this.filtered.texture
      material.needsUpdate = true
    }
  }

  dispose() {
    this.rig.reflective.forEach((material, i) => {
      material.envMap = this.original[i]
      material.needsUpdate = true
    })
    this.filtered?.dispose()
    this.pmrem.dispose()
    this.target.dispose()
  }
}
