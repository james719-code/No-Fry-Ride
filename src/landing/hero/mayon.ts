import { asset } from '@/lib/asset'
import type * as THREE from 'three'
import type { SkyPalette } from '../sunModel'

export interface MayonSystem {
  group: THREE.Group
  update: (
    palette: SkyPalette,
    sunDirThree: [number, number, number],
    timeSec: number,
  ) => void
  dispose: () => void
}

const GRID_SIZE = 192
const TERRAIN_SPAN_M = 26000
/** Vertical exaggeration capped <= 1.3x as required by brief. */
const VERTICAL_EXAGGERATION = 1.24

const SUMMIT_CLOUD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const SUMMIT_CLOUD_FRAG = /* glsl */ `
  uniform vec3 uCloudLight;
  uniform vec3 uCloudShadow;
  uniform vec3 uFogColor;
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.05 + vec2(3.1, 1.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 centered = (vUv - 0.5) * vec2(2.0, 2.8);
    float dist = length(centered);
    float baseMask = smoothstep(1.0, 0.15, dist);
    float wisp = fbm(vUv * vec2(4.8, 3.0) + vec2(uTime * 0.015, 0.0));
    float alpha = smoothstep(0.24, 0.74, baseMask * (0.62 + 0.75 * wisp)) * 0.72;
    if (alpha < 0.01) discard;

    float shade = smoothstep(0.16, 0.82, vUv.y * 0.72 + wisp * 0.38);
    vec3 col = mix(uCloudShadow, uCloudLight, shade);
    col = mix(col, uFogColor, 0.10);

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

function buildMayonGeometry(
  Three: typeof THREE,
  heights: Uint16Array,
): { geometry: THREE.BufferGeometry; peakX: number; peakY: number; peakZ: number } {
  const geom = new Three.PlaneGeometry(
    TERRAIN_SPAN_M,
    TERRAIN_SPAN_M,
    GRID_SIZE - 1,
    GRID_SIZE - 1,
  )
  geom.rotateX(-Math.PI / 2)

  const pos = geom.getAttribute('position')
  const count = pos.count
  let maxH = 0
  let peakX = 0
  let peakY = 0
  let peakZ = 0

  // Row 0 in mayon.bin is north (-Z in PlaneGeometry after -PI/2 X rotation).
  // Smooth circular radial feathering so outer edges tuck seamlessly below ground (no floating square corners!)
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const idx = r * GRID_SIZE + c
      const rawH = heights[idx] ?? 0
      const nx = (c / (GRID_SIZE - 1)) * 2 - 1
      const nz = (r / (GRID_SIZE - 1)) * 2 - 1
      const radial = Math.hypot(nx, nz)
      const edgeFade =
        radial > 0.62 ? Math.max(0, 1 - (radial - 0.62) / 0.34) : 1
      const smoothFade = edgeFade * edgeFade * (3 - 2 * edgeFade)

      const y = rawH * VERTICAL_EXAGGERATION * smoothFade - 32
      pos.setY(idx, y)
      if (rawH > maxH) {
        maxH = rawH
        peakX = pos.getX(idx)
        peakY = y
        peakZ = pos.getZ(idx)
      }
    }
  }

  geom.computeVertexNormals()

  // Vertex colouring by elevation & slope: lush forest green low slopes -> brown-grey volcanic ash gullies near summit
  const norm = geom.getAttribute('normal')
  const colors = new Float32Array(count * 3)

  const cForestLow = new Three.Color('#225224')
  const cForestMid = new Three.Color('#3B6D30')
  const cVolcanicShrub = new Three.Color('#5A643C')
  const cAshWarm = new Three.Color('#97877A')
  const cAshGully = new Three.Color('#514742')
  const cTemp = new Three.Color()

  for (let i = 0; i < count; i++) {
    const rawH = heights[i] ?? 0
    const ny = norm.getY(i)
    const slope = Math.min(1, Math.max(0, 1 - ny))

    const elevT = Math.min(1, Math.max(0, rawH / Math.max(1, maxH)))
    if (elevT < 0.26) {
      cTemp.lerpColors(cForestLow, cForestMid, elevT / 0.26)
    } else if (elevT < 0.48) {
      cTemp.lerpColors(cForestMid, cVolcanicShrub, (elevT - 0.26) / 0.22)
    } else {
      const ashT = Math.min(1, (elevT - 0.48) / 0.34)
      const smoothAsh = ashT * ashT * (3 - 2 * ashT)
      cTemp.lerpColors(cVolcanicShrub, cAshWarm, smoothAsh)
    }

    // Steep slopes & high radial ravines expose darker brown-grey ash & lava channels
    const highMask = Math.min(1, Math.max(0, (elevT - 0.34) * 2.2))
    const slopeMask = Math.min(1, Math.max(0, (slope - 0.05) * 3.8))
    const gullyStrength = slopeMask * 0.65 * highMask
    cTemp.lerp(cAshGully, Math.min(0.82, gullyStrength))

    colors[i * 3] = cTemp.r
    colors[i * 3 + 1] = cTemp.g
    colors[i * 3 + 2] = cTemp.b
  }

  geom.setAttribute('color', new Three.BufferAttribute(colors, 3))
  return { geometry: geom, peakX, peakY, peakZ }
}

/**
 * Loads `public/landing/mayon.bin` and builds the volcano mesh with custom aerial-perspective
 * height haze and a soft wispy summit cloud.
 */
export async function loadMayonSystem(
  Three: typeof THREE,
  signal?: AbortSignal,
): Promise<MayonSystem | null> {
  const res = await fetch(asset('/landing/mayon.bin'), { signal })
  if (!res.ok) return null
  const buf = await res.arrayBuffer()
  if (buf.byteLength < GRID_SIZE * GRID_SIZE * 2) return null

  const heights = new Uint16Array(buf, 0, GRID_SIZE * GRID_SIZE)
  const { geometry, peakX, peakY, peakZ } = buildMayonGeometry(Three, heights)

  const group = new Three.Group()

  // Custom high-detail volcanic ash gullies, forest texture & aerial-perspective height haze
  const hazeUniforms = {
    uHazeColor: { value: new Three.Color('#D6E8F2') },
    uSunGlow: { value: new Three.Color('#FFE8A8') },
    uSunDir: { value: new Three.Vector3(0.8, 0.5, 0.1).normalize() },
    uHazeStrength: { value: 0.44 },
    uPeakWorld: { value: new Three.Vector3(-14800, 2750, 9200) },
  }

  const mat = new Three.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    fog: false,
  })

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHazeColor = hazeUniforms.uHazeColor
    shader.uniforms.uSunGlow = hazeUniforms.uSunGlow
    shader.uniforms.uSunDir = hazeUniforms.uSunDir
    shader.uniforms.uHazeStrength = hazeUniforms.uHazeStrength
    shader.uniforms.uPeakWorld = hazeUniforms.uPeakWorld

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vMayonWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vMayonWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uHazeColor;
         uniform vec3 uSunGlow;
         uniform vec3 uSunDir;
         uniform float uHazeStrength;
         uniform vec3 uPeakWorld;
         varying vec3 vMayonWorldPos;

         float mayonHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
         }
         float mayonNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(mayonHash(i), mayonHash(i + vec2(1.0, 0.0)), f.x),
             mix(mayonHash(i + vec2(0.0, 1.0)), mayonHash(i + vec2(1.0, 1.0)), f.x),
             f.y
           );
         }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec2 dPeak = vMayonWorldPos.xz - uPeakWorld.xz;
         float angle = atan(dPeak.y, dPeak.x);
         float radDist = length(dPeak);
         float elevNorm = clamp(vMayonWorldPos.y / max(uPeakWorld.y, 1.0), 0.0, 1.0);
         // Ravines wander downhill and split; built from layered noise, stretched along the slope
         vec2 around = vec2(cos(angle), sin(angle));
         float wander = mayonNoise(dPeak * 0.0011) * 0.9;
         float ravines = 0.0;
         ravines += 0.52 * mayonNoise(around * 13.0 + vec2(wander, radDist * 0.00035));
         ravines += 0.30 * mayonNoise(around * 31.0 + vec2(radDist * 0.0007, wander * 2.0));
         ravines += 0.18 * mayonNoise(around * 66.0 + vec2(wander * 3.0, radDist * 0.0013));
         float rock = mayonNoise(dPeak * 0.012) * 0.6 + mayonNoise(dPeak * 0.031) * 0.4;
         // The bare zone starts at a ragged line: green climbs the ridges, ash runs down the ravines
         float ashZone = smoothstep(0.42, 0.80, elevNorm + (0.5 - ravines) * 0.42);
         vec3 ash = mix(vec3(0.105, 0.098, 0.10), vec3(0.27, 0.245, 0.225), smoothstep(0.28, 0.72, ravines * 0.75 + rock * 0.25));
         vec3 scrub = mix(vec3(0.075, 0.115, 0.045), vec3(0.15, 0.19, 0.075), ravines);
         diffuseColor.rgb = mix(mix(diffuseColor.rgb, scrub, 0.6), ash, ashZone * 0.92);
         // Subtle organic forest canopy dapple on lower slopes
         float canopyTex = mayonNoise(vMayonWorldPos.xz * 0.0045);
         diffuseColor.rgb *= mix(0.84, 1.14, canopyTex * (1.0 - ashZone * 0.7));`,
      )
      .replace(
        '#include <dithering_fragment>',
        `
         vec3 toFrag = vMayonWorldPos - cameraPosition;
         float distM = length(toFrag);
         vec3 viewDirM = toFrag / max(distM, 1.0);
         float distFactor = 1.0 - exp(-distM * 0.000055);
         float lowMist = exp(-max(0.0, vMayonWorldPos.y) * 0.00095);
         float haze = clamp(distFactor * (0.40 + 0.78 * lowMist) * uHazeStrength * 1.4, 0.0, 0.82);
         float sunScatter = pow(max(dot(viewDirM, normalize(uSunDir)), 0.0), 6.0);
         vec3 aerialCol = mix(uHazeColor, uSunGlow, sunScatter * 0.35);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, aerialCol, haze);
         #include <dithering_fragment>`,
      )
  }

  const volcanoMesh = new Three.Mesh(geometry, mat)
  volcanoMesh.renderOrder = 25
  volcanoMesh.receiveShadow = false
  volcanoMesh.castShadow = false
  group.add(volcanoMesh)

  // Thin soft cloud drifting gently near Mayon's summit
  const cloudUniforms = {
    uCloudLight: { value: new Three.Color('#FFFDF5') },
    uCloudShadow: { value: new Three.Color('#7EA5CC') },
    uFogColor: { value: new Three.Color('#B8DCF2') },
    uTime: { value: 0 },
  }
  const cloudMat = new Three.ShaderMaterial({
    vertexShader: SUMMIT_CLOUD_VERT,
    fragmentShader: SUMMIT_CLOUD_FRAG,
    uniforms: cloudUniforms,
    transparent: true,
    depthWrite: false,
    side: Three.DoubleSide,
    fog: false,
  })

  const cloudGeom1 = new Three.PlaneGeometry(5200, 960)
  const cloud1 = new Three.Mesh(cloudGeom1, cloudMat)
  cloud1.position.set(peakX + 420, peakY - 220, peakZ + 620)
  cloud1.rotation.y = Math.PI * 0.30
  group.add(cloud1)

  const cloudGeom2 = new Three.PlaneGeometry(3400, 700)
  const cloud2 = new Three.Mesh(cloudGeom2, cloudMat)
  cloud2.position.set(peakX - 520, peakY - 360, peakZ + 900)
  cloud2.rotation.y = Math.PI * 0.26
  group.add(cloud2)

  // Position Mayon ~17.5 km away so the entire volcano feels huge and hazy,
  // with the summit cleanly below the top nav bar and well clear of both headline and bus!
  group.position.set(-14800, 0, 9200)
  group.rotation.y = 0.42
  // Sync peak world coords for radial gully shader
  group.updateMatrixWorld(true)
  hazeUniforms.uPeakWorld.value.set(peakX, peakY, peakZ).applyMatrix4(group.matrixWorld)

  return {
    group,
    update(palette, sunDirThree, timeSec) {
      hazeUniforms.uHazeColor.value.set(palette.fogColor)
      hazeUniforms.uSunGlow.value.set(palette.sunGlow)
      hazeUniforms.uSunDir.value
        .set(sunDirThree[0], Math.max(0.03, sunDirThree[1]), sunDirThree[2])
        .normalize()

      cloudUniforms.uCloudLight.value.set(palette.cloudLight)
      cloudUniforms.uCloudShadow.value.set(palette.cloudShadow)
      cloudUniforms.uFogColor.value.set(palette.fogColor)
      cloudUniforms.uTime.value = timeSec
    },
    dispose() {
      geometry.dispose()
      mat.dispose()
      cloudGeom1.dispose()
      cloudGeom2.dispose()
      cloudMat.dispose()
    },
  }
}
