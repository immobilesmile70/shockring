import {
  BufferGeometry,
  Float32BufferAttribute,
  LineSegments,
  ShaderMaterial,
} from 'three'

export const rainLayer = 1

export function createRain() {
  const count = 1400
  const positions = new Float32Array(count * 6)
  const ends = new Float32Array(count * 2)
  let seed = 410
  for (let i = 0; i < count; i++) {
    for (let axis = 0; axis < 3; axis++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      positions[i * 6 + axis] = positions[i * 6 + 3 + axis] = seed / 0x100000000
    }
    ends[i * 2 + 1] = 1
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('tip', new Float32BufferAttribute(ends, 1))
  const material = new ShaderMaterial({
    uniforms: { rainTime: { value: 0 } },
    depthWrite: false,
    transparent: true,
    vertexShader: /* glsl */ `
      uniform float rainTime;
      attribute float tip;
      varying float alpha;
      void main() {
        vec3 box = vec3(33.0, 19.0, 37.0);
        vec3 velocity = vec3(1.5, -17.0 - position.x * 6.0, 1.1);
        vec3 p = (fract(position + (rainTime * velocity - cameraPosition) / box) - 0.5) * box + cameraPosition;
        p += tip * velocity * 0.024;
        float distanceToEye = length(p - cameraPosition);
        alpha = (0.10 + position.z * 0.22) * (1.0 - tip * 0.86);
        alpha *= smoothstep(1.5, 4.0, distanceToEye) * (1.0 - smoothstep(16.0, 23.0, distanceToEye));
        alpha *= smoothstep(1.94, 2.72, p.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float alpha;
      void main() {
        gl_FragColor = vec4(0.56, 0.70, 0.87, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const rain = new LineSegments(geometry, material)
  rain.frustumCulled = false
  rain.layers.set(rainLayer)
  rain.renderOrder = 2
  rain.onBeforeRender = () => { material.uniforms.rainTime.value = performance.now() * 0.001 }
  return rain
}
