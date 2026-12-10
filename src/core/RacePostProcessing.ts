import {
  HalfFloatType,
  DepthTexture,
  Color,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type DirectionalLight,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

const vertexShader = /* glsl */ `
  varying vec2 screenUV;
  void main() {
    screenUV = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

export class RacePostProcessing {
  private readonly sceneColor = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType, depthTexture: new DepthTexture(1, 1),
  })
  private readonly highlights = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  private readonly bloomHorizontal = this.highlights.clone()
  private readonly bloomSoft = this.highlights.clone()
  private readonly bright = new ShaderMaterial({
    vertexShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      sceneColor: { value: this.sceneColor.texture },
      texel: { value: new Vector2() },
    },
    fragmentShader: /* glsl */ `
      varying vec2 screenUV;
      uniform sampler2D sceneColor;
      uniform vec2 texel;
      void main() {
        vec3 color = (
          texture2D(sceneColor, screenUV + texel * vec2(-1.0, -1.0)).rgb +
          texture2D(sceneColor, screenUV + texel * vec2( 1.0, -1.0)).rgb +
          texture2D(sceneColor, screenUV + texel * vec2(-1.0,  1.0)).rgb +
          texture2D(sceneColor, screenUV + texel * vec2( 1.0,  1.0)).rgb
        ) * 0.25;
        float peak = max(max(color.r, color.g), color.b);
        gl_FragColor = vec4(color * smoothstep(0.68, 1.85, peak), 1.0);
      }
    `,
  })
  private readonly blur = new ShaderMaterial({
    vertexShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      source: { value: this.highlights.texture },
      stride: { value: new Vector2() },
    },
    fragmentShader: /* glsl */ `
      varying vec2 screenUV;
      uniform sampler2D source;
      uniform vec2 stride;
      void main() {
        vec3 color = texture2D(source, screenUV).rgb * 0.227027;
        color += (texture2D(source, screenUV + stride * 1.384615).rgb
                + texture2D(source, screenUV - stride * 1.384615).rgb) * 0.316216;
        color += (texture2D(source, screenUV + stride * 3.230769).rgb
                + texture2D(source, screenUV - stride * 3.230769).rgb) * 0.070270;
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  })
  private readonly composite = new ShaderMaterial({
    vertexShader,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      sceneColor: { value: this.sceneColor.texture },
      highlights: { value: this.highlights.texture },
      softBloom: { value: this.bloomSoft.texture },
      sceneDepth: { value: this.sceneColor.depthTexture },
      clipRange: { value: new Vector2() },
      projectionScale: { value: new Vector2() },
      shadowTint: { value: new Vector3() },
      highlightTint: { value: new Vector3() },
      saturation: { value: 1 },
      aspect: { value: 1 },
      wet: { value: 0 },
      sunScreen: { value: new Vector2(0.5, 0.5) },
      sunTint: { value: new Color() },
      sunlight: { value: 0 },
    },
    fragmentShader: /* glsl */ `
      varying vec2 screenUV;
      uniform sampler2D sceneColor, highlights, softBloom;
      uniform sampler2D sceneDepth;
      uniform vec2 clipRange, projectionScale;
      uniform vec3 shadowTint, highlightTint;
      uniform float saturation;
      uniform float aspect, wet, sunlight;
      uniform vec2 sunScreen;
      uniform vec3 sunTint;
      float glareSpot(vec2 point, vec2 origin, float size) {
        return exp(-dot(point - origin, point - origin) / (size * size));
      }
      vec3 viewPosition(vec2 uv) {
        float depth = texture2D(sceneDepth, uv).r;
        float z = clipRange.x * clipRange.y / mix(clipRange.y, clipRange.x, depth);
        return vec3((uv * 2.0 - 1.0) * z / projectionScale, -z);
      }
      float ambientVisibility(vec2 uv) {
        vec3 p = viewPosition(uv);
        vec3 normal = cross(dFdx(p), dFdy(p));
        normal *= inversesqrt(max(dot(normal, normal), 1e-12));
        if (-p.z > 85.0) return 1.0;
        // Count nearby surfaces above the local tangent plane within one metre.
        vec2 footprint = projectionScale * 0.5 / max(-p.z, 1.0);
        float occlusion = 0.0;
        for (int i = 0; i < 12; i++) {
          float t = float(i) + 0.5;
          float angle = t * 2.399963;
          vec2 tap = uv + vec2(cos(angle), sin(angle)) * footprint * (t / 12.0);
          if (any(lessThan(tap, vec2(0.0))) || any(greaterThan(tap, vec2(1.0)))) continue;
          vec3 delta = viewPosition(tap) - p;
          float dist = length(delta);
          float horizon = max(dot(normal, delta) - 0.018, 0.0) / max(dist, 0.018);
          occlusion += horizon * (1.0 - smoothstep(0.12, 1.0, dist));
        }
        return 1.0 - min(0.46, occlusion * 0.17) * (1.0 - smoothstep(55.0, 85.0, -p.z));
      }
      void main() {
        vec3 glow = mix(texture2D(highlights, screenUV).rgb, texture2D(softBloom, screenUV).rgb, 0.83);
        vec3 color = texture2D(sceneColor, screenUV).rgb * ambientVisibility(screenUV);
        color += glow * mix(0.21, 0.42, wet);
        float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
        color = mix(vec3(luma), color, saturation);
        color *= mix(shadowTint, highlightTint, smoothstep(0.055, 0.95, luma));
        vec2 corner = (screenUV - 0.5) * vec2(clamp(aspect, 1.0, 2.0) * 0.69, 1.0);
        color *= 1.0 - 0.14 * smoothstep(0.27, 0.77, length(corner));
        if (sunlight > 0.0) {
          vec3 source = texture2D(sceneColor, sunScreen).rgb;
          float visibleSun = smoothstep(1.0, 2.25, max(max(source.r, source.g), source.b));
          vec2 lens = vec2(aspect, 1.0);
          vec2 at = (screenUV - 0.5) * lens;
          vec2 sun = (sunScreen - 0.5) * lens;
          vec2 delta = at - sun;
          float glare = glareSpot(at, sun, 0.125) * 0.15 + glareSpot(at, sun, 0.047) * 0.33;
          glare += exp(-abs(delta.y) * 142.0 - abs(delta.x) * 13.0) * 0.16;
          glare += glareSpot(at, -sun * 0.45, 0.031) * 0.10;
          glare += glareSpot(at, -sun * 0.74, 0.067) * 0.038;
          color += sunTint * glare * visibleSun * sunlight;
        }
        gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  private readonly quad = new FullScreenQuad(this.bright)
  private readonly size = new Vector2()
  private readonly sunDirection = new Vector3()
  private readonly scratch = new Vector3()

  constructor(private readonly renderer: WebGLRenderer, trackId: string) {
    // Linear-light shadow and highlight gains keep reflective highlights in HDR.
    const grades: Record<string, [number[], number[], number]> = {
      'sunset-coast': [[0.89, 0.96, 1.06], [1.14, 1.035, 0.91], 1.07],
      'canyon-switchbacks': [[0.96, 0.94, 0.99], [1.10, 1.02, 0.92], 1.04],
      'metro-harbor': [[0.89, 0.96, 1.05], [1.04, 1.035, 1.01], 0.96],
      'cedar-ridge': [[0.88, 0.99, 0.96], [1.09, 1.045, 0.92], 1.03],
      'tokyo-rain': [[0.84, 0.94, 1.14], [1.07, 0.99, 1.065], 1.09],
    }
    const [shadows, highlights, saturation] = grades[trackId] ?? [[1, 1, 1], [1, 1, 1], 1]
    const uniforms = this.composite.uniforms
    uniforms.shadowTint.value.fromArray(shadows)
    uniforms.highlightTint.value.fromArray(highlights)
    uniforms.saturation.value = saturation
    const gl = renderer.getContext() as WebGL2RenderingContext
    if (gl.getContextAttributes()?.antialias) {
      const samples: Int32Array = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
      this.sceneColor.samples = samples.includes(2) ? 2 : samples.includes(4) ? 4 : 0
    }
  }

  render(scene: Scene, camera: PerspectiveCamera, wet = false, sun?: DirectionalLight) {
    const { renderer, sceneColor, highlights, bloomHorizontal, bloomSoft, quad } = this
    const { x: width, y: height } = renderer.getDrawingBufferSize(this.size)
    if (sceneColor.width !== width || sceneColor.height !== height) {
      sceneColor.setSize(width, height)
      highlights.setSize(Math.max(1, Math.ceil(width / 4)), Math.max(1, Math.ceil(height / 4)))
      bloomHorizontal.setSize(highlights.width, highlights.height)
      bloomSoft.setSize(highlights.width, highlights.height)
      this.bright.uniforms.texel.value.set(1 / width, 1 / height)
      this.composite.uniforms.aspect.value = width / height
    }
    renderer.setRenderTarget(sceneColor)
    renderer.render(scene, camera)
    const uniforms = this.composite.uniforms
    uniforms.clipRange.value.set(camera.near, camera.far)
    uniforms.projectionScale.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5])
    uniforms.sunlight.value = 0
    if (sun && !wet) {
      sun.getWorldPosition(this.sunDirection)
      this.sunDirection.sub(sun.target.getWorldPosition(this.scratch)).normalize()
      if (this.sunDirection.dot(camera.getWorldDirection(this.scratch)) > 0) {
        this.scratch.setFromMatrixPosition(camera.matrixWorld).addScaledVector(this.sunDirection, 500).project(camera)
        if (Math.abs(this.scratch.x) < 1 && Math.abs(this.scratch.y) < 1) {
          uniforms.sunScreen.value.set(this.scratch.x * 0.5 + 0.5, this.scratch.y * 0.5 + 0.5)
          uniforms.sunTint.value.copy(sun.color)
          uniforms.sunlight.value = Math.min(1, (1 - Math.max(Math.abs(this.scratch.x), Math.abs(this.scratch.y))) * 5)
        }
      }
    }
    renderer.setRenderTarget(highlights)
    quad.material = this.bright
    quad.render(renderer)
    quad.material = this.blur
    this.blur.uniforms.source.value = highlights.texture
    this.blur.uniforms.stride.value.set(1 / highlights.width, 0)
    renderer.setRenderTarget(bloomHorizontal)
    quad.render(renderer)
    this.blur.uniforms.source.value = bloomHorizontal.texture
    this.blur.uniforms.stride.value.set(0, 1 / highlights.height)
    renderer.setRenderTarget(bloomSoft)
    quad.render(renderer)
    renderer.setRenderTarget(null)
    uniforms.wet.value = Number(wet)
    quad.material = this.composite
    quad.render(renderer)
  }

  dispose() {
    this.sceneColor.dispose()
    this.highlights.dispose()
    this.bloomHorizontal.dispose()
    this.bloomSoft.dispose()
    this.bright.dispose()
    this.blur.dispose()
    this.composite.dispose()
    this.quad.dispose()
  }
}
