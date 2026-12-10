import {
  type BufferGeometry,
  type ShaderMaterial,
  type Texture,
  Vector2,
} from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'

const puddleShader = {
  name: 'WetRoadReflection',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    roadNormal: { value: null },
    rainTime: { value: 0 },
    texel: { value: new Vector2() },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 projection;
    varying vec3 worldPosition;
    varying vec2 roadUV;
    void main() {
      vec4 local = vec4(position, 1.0);
      projection = textureMatrix * local;
      worldPosition = (modelMatrix * local).xyz;
      roadUV = uv;
      gl_Position = projectionMatrix * modelViewMatrix * local;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, roadNormal;
    uniform float rainTime;
    uniform vec2 texel;
    varying vec4 projection;
    varying vec3 worldPosition;
    varying vec2 roadUV;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(129.59, 291.71))) * 43758.5453);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                 mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
    }
    void main() {
      vec2 sceneUV = projection.xy / projection.w;
      vec2 p = worldPosition.xz;
      float pool = smoothstep(0.27, 0.70, noise(p * 0.29) * 0.75 + noise(p * 0.82) * 0.25);
      vec2 grain = texture2D(roadNormal, roadUV).rg * 2.0 - 1.0;
      vec2 tile = p * 1.45;
      float seed = hash(floor(tile));
      vec2 drop = fract(tile) - vec2(seed, fract(seed * 3.13)) * 0.5 - 0.25;
      float radius = length(drop);
      float phase = fract(rainTime * 1.7 + seed * 9.6);
      float ring = sin((radius - phase * 0.53) * 74.0)
        * (1.0 - smoothstep(0.0, 0.07, abs(radius - phase * 0.53))) * (1.0 - phase);
      vec2 distortion = grain * mix(0.013, 0.003, pool) + drop * ring * 0.006;
      vec2 blur = texel * mix(1.8, 0.55, pool);
      vec2 uv = clamp(sceneUV + distortion, blur, 1.0 - blur);
      vec3 reflected = texture2D(tDiffuse, uv).rgb * 0.44;
      reflected += (texture2D(tDiffuse, uv + vec2(blur.x, 0.0)).rgb
        + texture2D(tDiffuse, uv - vec2(blur.x, 0.0)).rgb
        + texture2D(tDiffuse, uv + vec2(0.0, blur.y)).rgb
        + texture2D(tDiffuse, uv - vec2(0.0, blur.y)).rgb) * 0.14;
      float angle = max(normalize(cameraPosition - worldPosition).y, 0.0);
      float fresnel = pow(1.0 - angle, 3.0);
      float alpha = mix(0.10, 0.48, pool) + fresnel * mix(0.22, 0.43, pool);
      gl_FragColor = vec4(reflected, alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
}

export function createWetRoadReflection(geometry: BufferGeometry, level: number, normals: Texture) {
  const road = geometry.clone()
  road.clearGroups()
  road.translate(0, -level, 0)
  road.rotateX(Math.PI / 2)

  const mirror = new Reflector(road, {
    clipBias: 0.0008,
    multisample: 0,
    textureWidth: 1,
    textureHeight: 1,
    shader: puddleShader,
  })
  mirror.rotation.x = -Math.PI / 2
  mirror.position.y = level + 0.008
  mirror.visible = false
  mirror.renderOrder = 1
  const material = mirror.material as ShaderMaterial
  material.transparent = true
  material.depthWrite = false
  material.uniforms.roadNormal.value = normals
  const size = new Vector2()
  const capture = mirror.onBeforeRender
  mirror.onBeforeRender = (renderer, scene, camera, geometry, renderMaterial, group) => {
    renderer.getDrawingBufferSize(size)
    const scale = Math.min(0.5, 760 / Math.max(size.x, size.y))
    const width = Math.max(1, Math.round(size.x * scale))
    const height = Math.max(1, Math.round(size.y * scale))
    const target = mirror.getRenderTarget()
    if (target.width !== width || target.height !== height) target.setSize(width, height)
    material.uniforms.rainTime.value = performance.now() * 0.001
    material.uniforms.texel.value.set(1 / width, 1 / height)
    capture.call(mirror, renderer, scene, camera, geometry, renderMaterial, group)
  }
  return mirror
}
