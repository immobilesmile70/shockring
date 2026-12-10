import {
  BackSide,
  Color,
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  Float32BufferAttribute,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RGBAFormat,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three'
import type { TrackSpec } from '../config/tracks'

const palettes = {
  'sunset-coast': {
    zenith: 0x527c9e, cloud: 0xf8dac3, sun: 0xffcd8a,
    direction: new Vector3(-0.57, 0.17, -0.96).normalize(),
    sand: 0xba9366, accent: 0x696e44, water: 0x357b83,
  },
  'canyon-switchbacks': {
    zenith: 0x6f9eba, cloud: 0xf8debe, sun: 0xffdfab,
    direction: new Vector3(-0.75, 0.48, -0.63).normalize(),
    sand: 0x9d6448, accent: 0x85513d, water: 0,
  },
  'metro-harbor': {
    zenith: 0x56798a, cloud: 0xd0dce1, sun: 0xffe2b3,
    direction: new Vector3(-0.72, 0.39, -0.5).normalize(),
    sand: 0x777c76, accent: 0x535d60, water: 0x325763,
  },
  'cedar-ridge': {
    zenith: 0x597f87, cloud: 0xd7e0cf, sun: 0xffdbad,
    direction: new Vector3(-0.78, 0.49, -0.62).normalize(),
    sand: 0x766a44, accent: 0x303d2c, water: 0,
    skyStrength: 1.14, sunStrength: 2.45, disk: 0.75,
  },
  'tokyo-rain': {
    zenith: 0x141d30, cloud: 0x49566f, sun: 0x97b6f3,
    direction: new Vector3(-0.48, 0.75, -0.6).normalize(),
    sand: 0x555964, accent: 0x242c39, water: 0,
    skyStrength: 1.10, sunStrength: 0.46, disk: 0.03,
  },
}

export function trackAtmosphere(track: TrackSpec) {
  return { skyStrength: 1.6, sunStrength: 2.65, disk: 1,
    ...(palettes[track.id as keyof typeof palettes] ?? palettes['sunset-coast']),
  }
}

export function createTrackEnvironment(track: TrackSpec) {
  const theme = trackAtmosphere(track)
  const width = 256, height = 128
  const data = new Uint16Array(width * height * 4)
  const horizon = new Color(track.fog), zenith = new Color(theme.zenith)
  const ground = new Color(track.ground).multiplyScalar(0.45), sun = new Color(theme.sun)
  const color = new Color()
  const night = track.id === 'tokyo-rain'
  const toHalf = DataUtils.toHalfFloat
  for (let row = 0; row < height; row++) {
    const phi = Math.PI * ((row + 0.5) / height - 0.5)
    const y = Math.sin(phi), radius = Math.cos(phi)
    for (let col = 0; col < width; col++) {
      const angle = (col / width - 0.5) * 2 * Math.PI
      const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius
      const glow = Math.max(0, x * theme.direction.x + y * theme.direction.y + z * theme.direction.z)
      color.copy(horizon).lerp(y > 0 ? zenith : ground, Math.min(1, Math.abs(y) * 1.25))
      const sunlight = (0.38 * glow ** 12 + 5.6 * glow ** 180) * theme.disk
      color.r += sun.r * sunlight
      color.g += sun.g * sunlight
      color.b += sun.b * sunlight
      // Street-level luminance also gives the paint something to reflect with the wet pass off.
      if (night) {
        const bands = Math.pow(0.5 + 0.5 * Math.sin(angle * 9 + 0.8), 12)
        const city = bands * Math.exp(-Math.abs(y - 0.08) * 18)
        color.r += city * 0.52
        color.g += city * 0.73
        color.b += city * 0.94
      }
      const i = (row * width + col) * 4
      data[i] = toHalf(color.r)
      data[i + 1] = toHalf(color.g)
      data[i + 2] = toHalf(color.b)
      data[i + 3] = toHalf(1)
    }
  }
  const texture = new DataTexture(data, width, height, RGBAFormat, HalfFloatType)
  texture.mapping = EquirectangularReflectionMapping
  texture.minFilter = texture.magFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}

export function addAtmosphere(track: TrackSpec, group: Group) {
  const theme = trackAtmosphere(track)
  const sky = new Mesh(
    new SphereGeometry(1, 32, 16),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: {
        zenith: { value: new Color(theme.zenith) },
        horizon: { value: new Color(track.fog) },
        cloud: { value: new Color(theme.cloud) },
        sunlight: { value: new Color(theme.sun) },
        sunDirection: { value: theme.direction },
        sunDisk: { value: theme.disk },
      },
      vertexShader: /* glsl */ `
        varying vec3 skyDirection;
        void main() {
          skyDirection = position;
          vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = clip.xyww;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 skyDirection;
        uniform vec3 zenith, horizon, cloud, sunlight, sunDirection;
        uniform float sunDisk;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          vec3 dir = normalize(skyDirection);
          float height = max(dir.y, 0.0);
          vec3 color = mix(horizon, zenith, pow(smoothstep(0.0, 0.68, height), 0.68));
          float towardSun = max(dot(dir, sunDirection), 0.0);
          color += sunlight * pow(towardSun, 10.0) * (0.025 + sunDisk * 0.115);
          vec2 p = dir.xz / (height + 0.24) * vec2(2.1, 4.5);
          float wisps = noise(p) * 0.56 + noise(p * 2.1) * 0.29 + noise(p * 4.4) * 0.15;
          float veil = smoothstep(0.48, 0.78, wisps) * smoothstep(0.01, 0.14, height);
          color = mix(color, cloud, veil * 0.64);
          color += sunlight * sunDisk * (0.6 * pow(towardSun, 680.0) + 2.5 * smoothstep(0.9985, 0.99925, towardSun));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  )
  sky.frustumCulled = false
  sky.renderOrder = -100
  group.add(sky)

  const coast = track.id === 'sunset-coast'
  const harbor = track.id === 'metro-harbor'
  const tokyo = track.id === 'tokyo-rain'
  const shore = coast ? -42 : 180
  const left = coast ? shore : -540
  const right = harbor ? shore : 680
  const terrain = new PlaneGeometry(right - left, 1160, 132, 144)
  terrain.rotateX(-Math.PI / 2)
  terrain.translate((left + right) / 2, 0, 0)
  const vertices = terrain.getAttribute('position')
  const base = new Color(track.ground), sand = new Color(theme.sand), accent = new Color(theme.accent)
  const color = new Color(), colors: number[] = []
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), z = vertices.getZ(i)
    const variation = Math.sin(x * 0.052 + z * 0.034) * Math.cos(z * 0.063 - x * 0.031)
    const tuft = Math.sin(x * 0.27) * Math.sin(z * 0.23)
    const beach = coast ? Math.max(0, 1 - (x - shore) / (27 + 5 * variation)) : 0
    const apron = harbor ? Math.max(0, 1 - (shore - x) / 25) : 0
    const grade = harbor ? 0.06 : 0.2 + variation * 0.48 + tuft * 0.16
    vertices.setY(i, tokyo ? 1.92 : -1.52 + grade - beach * 0.5)
    color.copy(base).lerp(accent, 0.22 + variation * 0.16 + tuft * 0.1)
      .lerp(sand, Math.max(beach * 0.96, apron))
    colors.push(color.r, color.g, color.b)
  }
  terrain.setAttribute('color', new Float32BufferAttribute(colors, 3))
  terrain.computeVertexNormals()
  const ground = new Mesh(terrain, new MeshStandardMaterial({ vertexColors: true, roughness: 1 }))
  ground.receiveShadow = true
  group.add(ground)

  if (!theme.water) return
  const surface = new PlaneGeometry(720, 1250)
  surface.rotateX(-Math.PI / 2)
  const water = new Mesh(surface, new ShaderMaterial({
    fog: true,
    uniforms: {
      fogColor: { value: new Color() }, fogNear: { value: 1 }, fogFar: { value: 500 },
      tint: { value: new Color(theme.water) },
      sunlight: { value: new Color(theme.sun) },
      sunDirection: { value: theme.direction },
      shore: { value: shore },
      foamStrength: { value: coast ? 0.34 : 0.09 },
      time: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 worldPosition;
      #include <fog_pars_vertex>
      void main() {
        worldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 worldPosition;
      uniform vec3 tint, sunlight, sunDirection;
      uniform float shore, time, foamStrength;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = worldPosition.xz;
        float swell = sin(p.x * 0.39 + p.y * 0.13 + time * 0.68);
        float ripples = sin(p.y * 0.74 - p.x * 0.21 - time * 0.91);
        vec3 normal = normalize(vec3(0.047 * swell + 0.013 * ripples, 1.0, 0.044 * ripples));
        vec3 view = normalize(cameraPosition - worldPosition);
        float glint = pow(max(dot(normal, normalize(view + sunDirection)), 0.0), 108.0);
        float fresnel = pow(1.0 - max(dot(normal, view), 0.0), 4.0);
        float coastline = abs(p.x - shore);
        float foam = (1.0 - smoothstep(0.0, 5.5, coastline))
          * smoothstep(0.68, 0.95, sin(coastline * 1.8 - time * 1.2 + sin(p.y * 0.19) * 0.9));
        vec3 color = tint * (0.88 + ripples * 0.08 + swell * 0.045)
          + sunlight * (0.17 * fresnel + 1.4 * glint) + vec3(foam * foamStrength);
        gl_FragColor = vec4(color, 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }))
  water.position.set(shore + (coast ? -358 : 360), coast ? -1.73 : -1.84, 0)
  water.onBeforeRender = () => { water.material.uniforms.time.value = performance.now() * 0.001 }
  group.add(water)
}
