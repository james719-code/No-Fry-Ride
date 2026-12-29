import type * as THREE from 'three'
import type { SkyPalette } from '../sunModel'

export interface LandscapeOptions {
  isPhone: boolean
}

export interface LandscapeSystem {
  group: THREE.Group
  update: (
    dt: number,
    speedMps: number,
    elapsedSec: number,
    palette: SkyPalette,
    sunDirThree: [number, number, number],
  ) => void
  dispose: () => void
}

const REPEAT_LEN = 90
const ROAD_CENTER_X = -2.05
const ROAD_WIDTH = 8.3
const ROAD_TEX_REPEAT_M = 15

function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Procedural provincial asphalt road texture: textured tarmac, white edge lines, dashed yellow centre line. */
function createRoadTexture(Three: typeof THREE): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  // Warm sun-baked provincial asphalt base
  ctx.fillStyle = '#383B40'
  ctx.fillRect(0, 0, 512, 512)

  // Subtle asphalt aggregate speckle & darker wheel-track polish
  const rand = seeded(4242)
  for (let i = 0; i < 4200; i++) {
    const x = rand() * 512
    const y = rand() * 512
    const shade = 44 + Math.floor(rand() * 28)
    ctx.fillStyle = `rgb(${shade},${shade + 1},${shade + 3})`
    ctx.fillRect(x, y, 2, 2)
  }

  // Subtle worn wheel tracks in both lanes
  ctx.fillStyle = 'rgba(22, 24, 28, 0.22)'
  ctx.fillRect(96, 0, 48, 512)
  ctx.fillRect(178, 0, 48, 512)
  ctx.fillRect(288, 0, 48, 512)
  ctx.fillRect(370, 0, 48, 512)

  // Crisp continuous white road-edge lines
  ctx.fillStyle = '#ECECE4'
  ctx.fillRect(18, 0, 12, 512)
  ctx.fillRect(482, 0, 12, 512)

  // Dashed yellow centre line (two dashes per 15 m repeat tile)
  ctx.fillStyle = '#E8B828'
  ctx.fillRect(250, 24, 12, 148)
  ctx.fillRect(250, 280, 12, 148)

  const tex = new Three.CanvasTexture(canvas)
  tex.wrapS = Three.RepeatWrapping
  tex.wrapT = Three.RepeatWrapping
  tex.colorSpace = Three.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** Builds a curved, ringed 3D coconut palm trunk geometry (base at y=0, tip at (leanX, height, 0)). */
function buildPalmTrunkGeometry(
  Three: typeof THREE,
  height: number,
  leanX: number,
): THREE.BufferGeometry {
  const segsY = 12
  const radial = 7
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  const cBase = new Three.Color('#5A493A')
  const cMid = new Three.Color('#7B6652')
  const cTop = new Three.Color('#6C5D49')
  const cTmp = new Three.Color()

  for (let iy = 0; iy <= segsY; iy++) {
    const t = iy / segsY
    const y = t * height
    // Graceful natural tropical arc
    const cx = leanX * Math.pow(t, 1.45)
    // Taper with slight ring swells
    const ringWave = 1 + 0.055 * Math.sin(iy * Math.PI * 1.9)
    const r = (0.24 * (1 - t * 0.56) + (t < 0.1 ? (0.1 - t) * 0.8 : 0)) * ringWave

    if (t < 0.5) cTmp.lerpColors(cBase, cMid, t * 2)
    else cTmp.lerpColors(cMid, cTop, (t - 0.5) * 2)
    const ringShade = 0.88 + 0.12 * (iy % 2)

    for (let ir = 0; ir <= radial; ir++) {
      const a = (ir / radial) * Math.PI * 2
      positions.push(cx + Math.cos(a) * r, y, Math.sin(a) * r)
      colors.push(cTmp.r * ringShade, cTmp.g * ringShade, cTmp.b * ringShade)
    }
  }

  const stride = radial + 1
  for (let iy = 0; iy < segsY; iy++) {
    for (let ir = 0; ir < radial; ir++) {
      const a = iy * stride + ir
      const b = a + 1
      const c = (iy + 1) * stride + ir
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }

  const geom = new Three.BufferGeometry()
  geom.setAttribute('position', new Three.Float32BufferAttribute(positions, 3))
  geom.setAttribute('color', new Three.Float32BufferAttribute(colors, 3))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

/**
 * Builds a lush 3D coconut palm crown (10 arched fronds with angled paired 3D leaflets
 * and a cluster of green coconuts — true 3D geometry, never flat cards).
 */
function buildPalmCrownGeometry(
  Three: typeof THREE,
  crownX: number,
  crownY: number,
): THREE.BufferGeometry {
  const positions: number[] = []
  const colors: number[] = []

  const cCenter = new Three.Color('#A6C94A')
  const cMid = new Three.Color('#6FAE3C')
  const cTip = new Three.Color('#4F9033')
  const cNut = new Three.Color('#5A7B26')
  const cTmp = new Three.Color()

  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    col: THREE.Color,
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz)
    colors.push(col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b)
  }

  const frondCount = 10
  for (let f = 0; f < frondCount; f++) {
    const az = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.14
    const cosA = Math.cos(az)
    const sinA = Math.sin(az)
    const sideX = -sinA
    const sideZ = cosA

    const isUpper = f % 2 === 0
    const frondLen = isUpper ? 3.2 : 3.55
    const lift = isUpper ? 1.15 : 0.62
    const droop = isUpper ? 1.65 : 2.25

    const segs = 9
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs
      const t1 = (s + 1) / segs

      const r0 = t0 * frondLen
      const r1 = t1 * frondLen
      const y0 = crownY + lift * Math.sin(t0 * Math.PI * 0.72) - droop * t0 * t0
      const y1 = crownY + lift * Math.sin(t1 * Math.PI * 0.72) - droop * t1 * t1

      const px0 = crownX + cosA * r0
      const pz0 = sinA * r0
      const px1 = crownX + cosA * r1
      const pz1 = sinA * r1

      // Rachis width & angled drooping leaflets on both sides
      const w0 = 0.06 + Math.sin(t0 * Math.PI) * 0.56
      const w1 = 0.04 + Math.sin(t1 * Math.PI) * 0.56
      const leafDrop0 = 0.08 + w0 * 0.45
      const leafDrop1 = 0.08 + w1 * 0.45

      cTmp.copy(t0 < 0.45 ? cCenter : cMid).lerp(t0 < 0.45 ? cMid : cTip, (t0 % 0.5) * 1.9)

      for (const side of [-1, 1]) {
        const lx0 = px0 + sideX * side * w0
        const lz0 = pz0 + sideZ * side * w0
        const ly0 = y0 - leafDrop0

        const lx1 = px1 + sideX * side * w1
        const lz1 = pz1 + sideZ * side * w1
        const ly1 = y1 - leafDrop1

        // Slight V-cut leaflet gap for feathery silhouette
        const midX = (px0 + px1) * 0.5 + sideX * side * (w0 + w1) * 0.55
        const midZ = (pz0 + pz1) * 0.5 + sideZ * side * (w0 + w1) * 0.55
        const midY = (y0 + y1) * 0.5 - (leafDrop0 + leafDrop1) * 0.58

        if (side > 0) {
          pushTri(px0, y0, pz0, lx0, ly0, lz0, midX, midY, midZ, cTmp)
          pushTri(px0, y0, pz0, midX, midY, midZ, px1, y1, pz1, cTmp)
          pushTri(px1, y1, pz1, midX, midY, midZ, lx1, ly1, lz1, cTmp)
        } else {
          pushTri(px0, y0, pz0, midX, midY, midZ, lx0, ly0, lz0, cTmp)
          pushTri(px0, y0, pz0, px1, y1, pz1, midX, midY, midZ, cTmp)
          pushTri(px1, y1, pz1, lx1, ly1, lz1, midX, midY, midZ, cTmp)
        }
      }
    }
  }

  // Cluster of 4 coconuts right beneath the crown
  const nutGeom = new Three.IcosahedronGeometry(0.14, 0)
  const nutNonIdx = nutGeom.toNonIndexed()
  const nutPos = nutNonIdx.getAttribute('position')
  for (let n = 0; n < 4; n++) {
    const a = (n / 4) * Math.PI * 2 + 0.4
    const nx = crownX + Math.cos(a) * 0.2
    const ny = crownY - 0.16
    const nz = Math.sin(a) * 0.2
    for (let i = 0; i < nutPos.count; i += 3) {
      pushTri(
        nutPos.getX(i) + nx,
        nutPos.getY(i) + ny,
        nutPos.getZ(i) + nz,
        nutPos.getX(i + 1) + nx,
        nutPos.getY(i + 1) + ny,
        nutPos.getZ(i + 1) + nz,
        nutPos.getX(i + 2) + nx,
        nutPos.getY(i + 2) + ny,
        nutPos.getZ(i + 2) + nz,
        cNut,
      )
    }
  }
  nutGeom.dispose()
  nutNonIdx.dispose()

  const geom = new Three.BufferGeometry()
  geom.setAttribute('position', new Three.Float32BufferAttribute(positions, 3))
  geom.setAttribute('color', new Three.Float32BufferAttribute(colors, 3))
  geom.computeVertexNormals()
  return geom
}

/** Builds a delicate 3D clump of 6 slender arching rice blades for lush instancing. */
function buildRiceTuftGeometry(Three: typeof THREE): THREE.BufferGeometry {
  const positions: number[] = []
  const bladeCount = 6
  for (let i = 0; i < bladeCount; i++) {
    const a = (i / bladeCount) * Math.PI * 2 + 0.3
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const sx = -sa * 0.026
    const sz = ca * 0.026
    const h = 0.28 + (i % 3) * 0.06
    const bend = 0.14 + (i % 2) * 0.06

    const x0 = ca * 0.025
    const z0 = sa * 0.025
    const xm = x0 + ca * bend * 0.5
    const zm = z0 + sa * bend * 0.5
    const ym = h * 0.62
    const xt = x0 + ca * bend
    const zt = z0 + sa * bend
    const yt = h

    positions.push(
      x0 - sx, 0, z0 - sz,
      x0 + sx, 0, z0 + sz,
      xm + sx * 0.55, ym, zm + sz * 0.55,

      x0 - sx, 0, z0 - sz,
      xm + sx * 0.55, ym, zm + sz * 0.55,
      xm - sx * 0.55, ym, zm - sz * 0.55,

      xm - sx * 0.55, ym, zm - sz * 0.55,
      xm + sx * 0.55, ym, zm + sz * 0.55,
      xt, yt, zt,
    )
  }

  const geom = new Three.BufferGeometry()
  geom.setAttribute('position', new Three.Float32BufferAttribute(positions, 3))
  geom.computeVertexNormals()
  return geom
}

/** Adds instanced Bicol bahay kubo (nipa huts on stilts with sawali walls & thatched roofs). */
function addInstancedNipaHuts(
  Three: typeof THREE,
  parent: THREE.Group,
  placements: Array<{ x: number; z: number; rotY: number; scale: number }>,
  bambooMat: THREE.Material,
  wallMat: THREE.Material,
  thatchMat: THREE.Material,
  darkMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): void {
  if (placements.length === 0) return
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const n = placements.length
  const stiltGeom = track(new Three.CylinderGeometry(0.08, 0.09, 1.35, 6))
  const floorGeom = track(new Three.BoxGeometry(3.3, 0.16, 3.7))
  const wallsGeom = track(new Three.BoxGeometry(3.0, 2.05, 3.3))
  const winVoidGeom = track(new Three.BoxGeometry(0.08, 0.82, 1.15))
  const awningGeom = track(new Three.BoxGeometry(0.95, 0.07, 1.25))
  const roofGeom = track(new Three.ConeGeometry(3.25, 2.25, 4))
  roofGeom.rotateY(Math.PI / 4)
  roofGeom.scale(1.06, 1, 1.18)

  const stiltInst = new Three.InstancedMesh(stiltGeom, bambooMat, n * 4)
  const floorInst = new Three.InstancedMesh(floorGeom, bambooMat, n)
  const wallsInst = new Three.InstancedMesh(wallsGeom, wallMat, n)
  const winInst = new Three.InstancedMesh(winVoidGeom, darkMat, n)
  const awningInst = new Three.InstancedMesh(awningGeom, thatchMat, n)
  const roofInst = new Three.InstancedMesh(roofGeom, thatchMat, n)

  stiltInst.castShadow = true
  wallsInst.castShadow = true
  wallsInst.receiveShadow = true
  roofInst.castShadow = true
  roofInst.receiveShadow = true

  const hutObj = new Three.Object3D()
  const partObj = new Three.Object3D()
  const combined = new Three.Matrix4()
  const stiltOffsets: Array<[number, number]> = [
    [-1.4, -1.6],
    [1.4, -1.6],
    [-1.4, 1.6],
    [1.4, 1.6],
  ]

  let sIdx = 0
  for (let i = 0; i < n; i++) {
    const p = placements[i]
    hutObj.position.set(p.x, 0, p.z)
    hutObj.rotation.set(0, p.rotY, 0)
    hutObj.scale.setScalar(p.scale)
    hutObj.updateMatrix()

    for (const [sx, sz] of stiltOffsets) {
      partObj.position.set(sx, 0.65, sz)
      partObj.rotation.set(0, 0, 0)
      partObj.scale.set(1, 1, 1)
      partObj.updateMatrix()
      combined.multiplyMatrices(hutObj.matrix, partObj.matrix)
      stiltInst.setMatrixAt(sIdx++, combined)
    }

    partObj.position.set(0, 1.28, 0)
    partObj.rotation.set(0, 0, 0)
    partObj.updateMatrix()
    combined.multiplyMatrices(hutObj.matrix, partObj.matrix)
    floorInst.setMatrixAt(i, combined)

    partObj.position.set(0, 2.35, 0)
    partObj.updateMatrix()
    combined.multiplyMatrices(hutObj.matrix, partObj.matrix)
    wallsInst.setMatrixAt(i, combined)

    partObj.position.set(1.5, 2.42, 0.1)
    partObj.updateMatrix()
    combined.multiplyMatrices(hutObj.matrix, partObj.matrix)
    winInst.setMatrixAt(i, combined)

    partObj.position.set(1.9, 2.75, 0.1)
    partObj.rotation.set(0, 0, -0.58)
    partObj.updateMatrix()
    combined.multiplyMatrices(hutObj.matrix, partObj.matrix)
    awningInst.setMatrixAt(i, combined)

    partObj.position.set(0, 4.25, 0)
    partObj.rotation.set(0, 0, 0)
    partObj.updateMatrix()
    combined.multiplyMatrices(hutObj.matrix, partObj.matrix)
    roofInst.setMatrixAt(i, combined)
  }

  for (const inst of [stiltInst, floorInst, wallsInst, winInst, awningInst, roofInst]) {
    inst.instanceMatrix.needsUpdate = true
    parent.add(inst)
  }
}

const WATER_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const WATER_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMidSky;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform float uTime;
  uniform float uScrollZ;
  varying vec3 vWorldPos;

  void main() {
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 V = toCam / max(dist, 0.001);

    // Subtle wind-driven micro-ripples in flooded paddy water
    vec2 wp = vec2(vWorldPos.x, vWorldPos.z - uScrollZ);
    float r1 = sin(wp.x * 1.6 + uTime * 1.4 + wp.y * 0.8) * 0.022;
    float r2 = cos(wp.x * 2.5 - uTime * 1.9 + wp.y * 2.1) * 0.015;
    vec3 N = normalize(vec3(r1 + r2, 1.0, r2 - r1 * 0.7));

    vec3 R = reflect(-V, N);
    float reflElev = clamp(R.y, 0.0, 1.0);
    // Rich sky reflection: blend warm horizon into saturated mid-sky & zenith so water reads blue/peach, never glaring white
    vec3 skyRefl = mix(uHorizon, uMidSky, smoothstep(0.0, 0.22, reflElev));
    skyRefl = mix(skyRefl, uZenith, smoothstep(0.16, 0.62, reflElev));

    // Shallow emerald-olive rice paddy bed visible when looking steeply downward
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.4);
    vec3 waterBase = vec3(0.11, 0.23, 0.12);
    vec3 col = mix(waterBase, skyRefl * 0.86, clamp(0.28 + fresnel * 0.62, 0.0, 0.88));

    // Warm sun specular glint across the water surface
    vec3 sunD = normalize(uSunDir);
    float spec = pow(max(dot(R, sunD), 0.0), 56.0);
    col += uSunColor * spec * 0.65;

    // Soft distance aerial fog blend
    float fogFactor = 1.0 - exp(-pow(dist * 0.0022, 1.4));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.88));

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function createBicolLandscape(
  Three: typeof THREE,
  options: LandscapeOptions,
): LandscapeSystem {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const root = new Three.Group()
  const scrollGroup = new Three.Group()
  root.add(scrollGroup)

  // 1. Expansive tropical valley ground plane extending smoothly to Mayon's foothills (no horizon gap!)
  const baseGroundGeom = track(new Three.PlaneGeometry(42000, 42000))
  baseGroundGeom.rotateX(-Math.PI / 2)
  const baseGroundMat = track(
    new Three.MeshStandardMaterial({
      color: '#5B9138',
      roughness: 0.96,
      metalness: 0.0,
    }),
  )
  const baseGround = new Three.Mesh(baseGroundGeom, baseGroundMat)
  baseGround.position.set(-8000, -0.14, 2000)
  baseGround.receiveShadow = true
  root.add(baseGround)

  // 2. Two-lane provincial asphalt highway (bus sits in the right-hand lane at x = 0!)
  const roadTex = createRoadTexture(Three)
  if (roadTex) {
    disposables.push(roadTex)
    roadTex.repeat.set(1, 360 / ROAD_TEX_REPEAT_M)
  }
  const roadGeom = track(new Three.PlaneGeometry(ROAD_WIDTH, 360))
  roadGeom.rotateX(-Math.PI / 2)
  const roadMat = track(
    new Three.MeshStandardMaterial({
      color: '#FFFFFF',
      map: roadTex ?? undefined,
      roughness: 0.86,
      metalness: 0.03,
    }),
  )
  const roadMesh = new Three.Mesh(roadGeom, roadMat)
  roadMesh.position.set(ROAD_CENTER_X, 0.0, 0)
  roadMesh.receiveShadow = true
  root.add(roadMesh)

  // Dirt/gravel road shoulders flanking the asphalt
  const shoulderMat = track(
    new Three.MeshStandardMaterial({
      color: '#8D7C62',
      roughness: 0.96,
      metalness: 0.0,
    }),
  )
  const shoulderGeom = track(new Three.PlaneGeometry(2.1, 360))
  shoulderGeom.rotateX(-Math.PI / 2)
  for (const sx of [ROAD_CENTER_X - ROAD_WIDTH / 2 - 1.0, ROAD_CENTER_X + ROAD_WIDTH / 2 + 1.0]) {
    const sh = new Three.Mesh(shoulderGeom, shoulderMat)
    sh.position.set(sx, -0.015, 0)
    sh.receiveShadow = true
    root.add(sh)
  }

  // 3. Reflective flooded rice-paddy water plane behind the highway
  const waterUniforms = {
    uZenith: { value: new Three.Color('#1462C4') },
    uMidSky: { value: new Three.Color('#4DA6EE') },
    uHorizon: { value: new Three.Color('#F6E6C6') },
    uSunColor: { value: new Three.Color('#FFF0C2') },
    uSunDir: { value: new Three.Vector3(0.8, 0.5, 0.1).normalize() },
    uFogColor: { value: new Three.Color('#D6E8F2') },
    uTime: { value: 0 },
    uScrollZ: { value: 0 },
  }
  const waterMat = track(
    new Three.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: waterUniforms,
      fog: false,
    }),
  )
  const waterGeom = track(new Three.PlaneGeometry(132, 360))
  waterGeom.rotateX(-Math.PI / 2)
  const waterMesh = new Three.Mesh(waterGeom, waterMat)
  waterMesh.position.set(-74, -0.05, 0)
  root.add(waterMesh)

  // 4. Scrolling periodic Bicol countryside (period = REPEAT_LEN = 90 m across 4 tiles: -180..+180)
  const tileOffsets = [-REPEAT_LEN * 2, -REPEAT_LEN, 0, REPEAT_LEN]
  const dummy = new Three.Object3D()
  const tmpColor = new Three.Color()

  // 4a. Low raised mud banks (pilapil) dividing the flooded rice paddies
  const bankBaseGeom = track(new Three.BoxGeometry(1, 0.28, 1))
  const bankMat = track(
    new Three.MeshStandardMaterial({
      color: '#5F6E35',
      roughness: 0.94,
      metalness: 0.0,
    }),
  )
  const bankSpecs: Array<[number, number, number, number]> = [] // [x, z, sx, sz]
  for (const tz of tileOffsets) {
    // Longitudinal banks parallel to road
    for (const bx of [-8.8, -28, -52, -84, -125]) {
      bankSpecs.push([bx, tz + REPEAT_LEN / 2, 1.05, REPEAT_LEN + 0.4])
    }
    // Cross-banks creating authentic rectangular paddy plots
    for (const bz of [10, 38, 66]) {
      bankSpecs.push([-48, tz + bz, 82, 0.85])
    }
    for (const bz of [24, 54, 80]) {
      bankSpecs.push([-104, tz + bz, 44, 0.95])
    }
  }
  const bankInst = new Three.InstancedMesh(bankBaseGeom, bankMat, bankSpecs.length)
  bankInst.receiveShadow = true
  bankSpecs.forEach(([x, z, sx, sz], i) => {
    dummy.position.set(x, 0.02, z)
    dummy.rotation.set(0, 0, 0)
    dummy.scale.set(sx, 1, sz)
    dummy.updateMatrix()
    bankInst.setMatrixAt(i, dummy.matrix)
  })
  bankInst.instanceMatrix.needsUpdate = true
  scrollGroup.add(bankInst)

  // 4b. Instanced rice tufts arranged inside paddy plots (fewer on phone)
  const riceGeom = track(buildRiceTuftGeometry(Three))
  const riceMat = track(
    new Three.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.72,
      metalness: 0.0,
      side: Three.DoubleSide,
    }),
  )
  const riceRand = seeded(7711)
  const riceBasePlots: Array<{ x: number; z: number; s: number; ry: number; shade: number }> = []
  const riceStepX = options.isPhone ? 2.1 : 1.35
  const riceStepZ = options.isPhone ? 2.1 : 1.35
  for (let x = -10.5; x >= -76; x -= riceStepX) {
    if (Math.abs(x + 28) < 1.1 || Math.abs(x + 52) < 1.1) continue
    for (let z = 1.5; z < REPEAT_LEN - 1.5; z += riceStepZ) {
      if (Math.abs(z - 10) < 1.1 || Math.abs(z - 38) < 1.1 || Math.abs(z - 66) < 1.1) continue
      // Leave calm reflective water basins in a couple of plots so sky reflections gleam!
      if (x < -29 && x > -51 && z > 39 && z < 65 && riceRand() < 0.72) continue
      if (x < -11 && x > -27 && z > 11 && z < 36 && riceRand() < 0.35) continue
      const jitterX = (riceRand() - 0.5) * 0.45
      const jitterZ = (riceRand() - 0.5) * 0.45
      riceBasePlots.push({
        x: x + jitterX,
        z: z + jitterZ,
        s: 0.85 + riceRand() * 0.45,
        ry: riceRand() * Math.PI * 2,
        shade: riceRand(),
      })
    }
  }

  const riceCount = riceBasePlots.length * tileOffsets.length
  const riceInst = new Three.InstancedMesh(riceGeom, riceMat, riceCount)
  const cRiceA = new Three.Color('#5AA630')
  const cRiceB = new Three.Color('#77BF3E')
  const cRiceC = new Three.Color('#478A29')
  let rIdx = 0
  for (const tz of tileOffsets) {
    for (const p of riceBasePlots) {
      dummy.position.set(p.x, -0.05, tz + p.z)
      dummy.rotation.set(0, p.ry, 0)
      dummy.scale.set(p.s, p.s * 1.1, p.s)
      dummy.updateMatrix()
      riceInst.setMatrixAt(rIdx, dummy.matrix)
      if (p.shade < 0.5) tmpColor.lerpColors(cRiceA, cRiceB, p.shade * 2)
      else tmpColor.lerpColors(cRiceA, cRiceC, (p.shade - 0.5) * 2)
      riceInst.setColorAt(rIdx, tmpColor)
      rIdx++
    }
  }
  riceInst.instanceMatrix.needsUpdate = true
  if (riceInst.instanceColor) riceInst.instanceColor.needsUpdate = true
  scrollGroup.add(riceInst)

  // 4c. Roadside grass tufts along both shoulders & near mud banks
  const grassRand = seeded(9091)
  const grassBase: Array<{ x: number; z: number; s: number; ry: number; shade: number }> = []
  const grassCountPerTile = options.isPhone ? 80 : 180
  for (let i = 0; i < grassCountPerTile; i++) {
    const farSide = grassRand() < 0.72
    const x = farSide
      ? -7.1 - grassRand() * 2.5
      : 3.3 + grassRand() * 2.8
    const z = grassRand() * REPEAT_LEN
    grassBase.push({
      x,
      z,
      s: 0.65 + grassRand() * 0.6,
      ry: grassRand() * Math.PI * 2,
      shade: grassRand(),
    })
  }
  const grassInst = new Three.InstancedMesh(
    riceGeom,
    riceMat,
    grassBase.length * tileOffsets.length,
  )
  const cGrassA = new Three.Color('#4D822A')
  const cGrassB = new Three.Color('#6A9432')
  let gIdx = 0
  for (const tz of tileOffsets) {
    for (const g of grassBase) {
      dummy.position.set(g.x, -0.02, tz + g.z)
      dummy.rotation.set(0, g.ry, 0)
      dummy.scale.set(g.s * 1.15, g.s * 0.85, g.s * 1.15)
      dummy.updateMatrix()
      grassInst.setMatrixAt(gIdx, dummy.matrix)
      tmpColor.lerpColors(cGrassA, cGrassB, g.shade)
      grassInst.setColorAt(gIdx, tmpColor)
      gIdx++
    }
  }
  grassInst.instanceMatrix.needsUpdate = true
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true
  scrollGroup.add(grassInst)

  // 4d. Varied 3D coconut palms (curved ringed trunks + 10-frond drooping crowns)
  const palmH = 11.2
  const palmLean = 1.05
  const trunkGeom = track(buildPalmTrunkGeometry(Three, palmH, palmLean))
  const crownGeom = track(buildPalmCrownGeometry(Three, palmLean, palmH))
  const trunkMat = track(
    new Three.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
    }),
  )
  const crownMat = track(
    new Three.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.68,
      metalness: 0.0,
      side: Three.DoubleSide,
    }),
  )

  // Curated palm clusters per 90 m tile: lush tropical framing while keeping clear sightlines to Mayon
  const allPalmTemplate: Array<[number, number, number, number]> = [
    // [x, zInTile, scale, rotY]
    [-13.5, 4, 0.58, 0.3],
    [-16.2, 10, 0.5, 2.1],
    [-31.0, 14, 1.02, 1.1],
    [-34.5, 19, 0.84, 4.2],
    [-14.8, 41, 0.6, 5.1],
    [-29.2, 46, 0.96, 0.8],
    [-53.5, 28, 1.12, 2.7],
    [-56.0, 35, 0.90, 5.5],
    [-13.6, 64, 0.54, 1.6],
    [-29.2, 69, 1.06, 3.8],
    [-52.0, 64, 1.02, 0.4],
    [-82.0, 48, 1.18, 2.2],
    [-85.0, 76, 1.12, 4.9],
    [-17.0, 84, 0.62, 3.1],
  ]
  const palmTemplate = options.isPhone
    ? allPalmTemplate.filter((_, idx) => idx % 2 === 0)
    : allPalmTemplate

  const totalPalms = palmTemplate.length * tileOffsets.length
  const trunkInst = new Three.InstancedMesh(trunkGeom, trunkMat, totalPalms)
  const crownInst = new Three.InstancedMesh(crownGeom, crownMat, totalPalms)
  trunkInst.castShadow = true
  trunkInst.receiveShadow = true
  crownInst.castShadow = true
  crownInst.receiveShadow = true

  let pIdx = 0
  for (const tz of tileOffsets) {
    for (const [px, pz, ps, rotY] of palmTemplate) {
      dummy.position.set(px, -0.05, tz + pz)
      dummy.rotation.set(0, rotY, 0)
      dummy.scale.set(ps, ps, ps)
      dummy.updateMatrix()
      trunkInst.setMatrixAt(pIdx, dummy.matrix)
      crownInst.setMatrixAt(pIdx, dummy.matrix)
      pIdx++
    }
  }
  trunkInst.instanceMatrix.needsUpdate = true
  crownInst.instanceMatrix.needsUpdate = true
  scrollGroup.add(trunkInst)
  scrollGroup.add(crownInst)

  // 4e. Roadside electric poles with crossarms & sagging catenary wires (realistic provincial height below Mayon)
  const poleSpacing = 30 // divides REPEAT_LEN=90 evenly (3 spans per tile)
  const poleX = -7.6
  const poleH = 5.7
  const poleMat = track(
    new Three.MeshStandardMaterial({
      color: '#88837B',
      roughness: 0.9,
      metalness: 0.05,
    }),
  )
  const wireMat = track(
    new Three.MeshStandardMaterial({
      color: '#252B34',
      roughness: 0.7,
      metalness: 0.3,
    }),
  )

  const poleCount = (REPEAT_LEN / poleSpacing) * tileOffsets.length
  const poleCylGeom = track(new Three.CylinderGeometry(0.085, 0.125, poleH, 7))
  const crossArmGeom = track(new Three.BoxGeometry(1.25, 0.085, 0.085))
  const poleInst = new Three.InstancedMesh(poleCylGeom, poleMat, poleCount)
  const armInst = new Three.InstancedMesh(crossArmGeom, poleMat, poleCount)
  poleInst.castShadow = true

  let poleIdx = 0
  for (const tz of tileOffsets) {
    for (let z = 0; z < REPEAT_LEN; z += poleSpacing) {
      dummy.position.set(poleX, poleH / 2, tz + z)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      poleInst.setMatrixAt(poleIdx, dummy.matrix)

      dummy.position.set(poleX, poleH - 0.42, tz + z)
      dummy.updateMatrix()
      armInst.setMatrixAt(poleIdx, dummy.matrix)
      poleIdx++
    }
  }
  poleInst.instanceMatrix.needsUpdate = true
  armInst.instanceMatrix.needsUpdate = true
  scrollGroup.add(poleInst)
  scrollGroup.add(armInst)

  // Sagging catenary power wires (2 slim parallel lines spanning cleanly below Mayon's cone)
  for (const xOff of [-0.46, 0.46]) {
    const wirePts: THREE.Vector3[] = []
    const zStart = tileOffsets[0]
    const zEnd = tileOffsets[tileOffsets.length - 1] + REPEAT_LEN
    const stepsPerSpan = 8
    for (let zSpan = zStart; zSpan < zEnd; zSpan += poleSpacing) {
      for (let s = 0; s < stepsPerSpan; s++) {
        const u = s / stepsPerSpan
        const z = zSpan + u * poleSpacing
        const sag = 4 * u * (1 - u) * 0.65
        wirePts.push(new Three.Vector3(poleX + xOff, poleH - 0.40 - sag, z))
      }
    }
    wirePts.push(new Three.Vector3(poleX + xOff, poleH - 0.40, zEnd))
    const curve = new Three.CatmullRomCurve3(wirePts)
    const wireGeom = track(new Three.TubeGeometry(curve, wirePts.length * 2, 0.011, 4, false))
    const wireMesh = new Three.Mesh(wireGeom, wireMat)
    scrollGroup.add(wireMesh)
  }

  // 4f. Two charming bahay kubo (nipa huts) per 90 m stretch on dry paddy berms
  const bambooMat = track(
    new Three.MeshStandardMaterial({ color: '#8C6B43', roughness: 0.88 }),
  )
  const sawaliMat = track(
    new Three.MeshStandardMaterial({ color: '#C9A874', roughness: 0.9 }),
  )
  const thatchMat = track(
    new Three.MeshStandardMaterial({ color: '#7D603B', roughness: 0.95 }),
  )
  const hutDarkMat = track(
    new Three.MeshStandardMaterial({ color: '#241D17', roughness: 0.95 }),
  )

  const hutPlacements: Array<{ x: number; z: number; rotY: number; scale: number }> = []
  for (const tz of tileOffsets) {
    hutPlacements.push({ x: -28.2, z: tz + 36, rotY: 0.22, scale: 1.0 })
    if (!options.isPhone) {
      hutPlacements.push({ x: -54.5, z: tz + 78, rotY: -0.35, scale: 0.92 })
    }
  }
  addInstancedNipaHuts(
    Three,
    scrollGroup,
    hutPlacements,
    bambooMat,
    sawaliMat,
    thatchMat,
    hutDarkMat,
    disposables,
  )

  // 5. Layered organic tropical tree line (indexed smooth-shaded foliage crowns — zero faceted triangles!)
  const canopyGeom = track(new Three.SphereGeometry(1, 12, 8))
  const cPos = canopyGeom.getAttribute('position')
  const cVertColors = new Float32Array(cPos.count * 3)
  const cTopShade = new Three.Color('#BBD69A')
  const cBotShade = new Three.Color('#476640')
  const cMix = new Three.Color()
  for (let i = 0; i < cPos.count; i++) {
    const vx = cPos.getX(i)
    const vy = cPos.getY(i)
    const vz = cPos.getZ(i)
    // Seamless 3D positional noise (identical on UV seam vertices so normals stay silky smooth!)
    const bump =
      1.0 +
      0.16 * Math.sin(vx * 4.4 + vy * 3.1) * Math.cos(vz * 4.2 - vy * 2.5) +
      0.08 * Math.cos(vx * 7.8 - vz * 7.1)
    cPos.setXYZ(i, vx * bump, vy * (vy > 0 ? bump : 0.68), vz * bump)
    const hT = Math.min(1, Math.max(0, (vy + 0.65) / 1.55))
    cMix.lerpColors(cBotShade, cTopShade, hT)
    cVertColors[i * 3] = cMix.r
    cVertColors[i * 3 + 1] = cMix.g
    cVertColors[i * 3 + 2] = cMix.b
  }
  canopyGeom.setAttribute('color', new Three.BufferAttribute(cVertColors, 3))
  canopyGeom.computeVertexNormals()

  const canopyMat = track(
    new Three.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
    }),
  )
  const tlRand = seeded(5512)
  const canopyCount = options.isPhone ? 140 : 280
  const canopyInst = new Three.InstancedMesh(canopyGeom, canopyMat, canopyCount)
  const cCanopyA = new Three.Color('#4C8A3C')
  const cCanopyB = new Three.Color('#6BA548')
  const cCanopyC = new Three.Color('#3C7A38')
  for (let i = 0; i < canopyCount; i++) {
    const u = i / (canopyCount - 1)
    const z = -290 + u * 620 + (tlRand() - 0.5) * 12
    const rowDepth = i % 4
    const x = -132 - rowDepth * 12 - tlRand() * 14
    const sx = 3.2 + tlRand() * 4.4
    const sy = 2.6 + tlRand() * 3.8 + (rowDepth >= 2 ? 1.5 : 0)
    const sz = 3.4 + tlRand() * 4.8
    dummy.position.set(x, sy * 0.52 - 0.5, z)
    dummy.rotation.set(0, tlRand() * Math.PI * 2, 0)
    dummy.scale.set(sx, sy, sz)
    dummy.updateMatrix()
    canopyInst.setMatrixAt(i, dummy.matrix)

    const pick = tlRand()
    if (pick < 0.36) tmpColor.copy(cCanopyA)
    else if (pick < 0.72) tmpColor.copy(cCanopyB)
    else tmpColor.copy(cCanopyC)
    canopyInst.setColorAt(i, tmpColor)
  }
  canopyInst.instanceMatrix.needsUpdate = true
  if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true
  root.add(canopyInst)

  let scrollZ = 0

  return {
    group: root,
    update(dt, speedMps, elapsedSec, palette, sunDirThree) {
      if (speedMps > 0.001) {
        scrollZ = (scrollZ + speedMps * dt) % REPEAT_LEN
        scrollGroup.position.z = scrollZ
        if (roadTex) {
          roadTex.offset.y = (roadTex.offset.y + (speedMps * dt) / ROAD_TEX_REPEAT_M) % 1
        }
      }

      waterUniforms.uZenith.value.set(palette.zenith)
      waterUniforms.uMidSky.value.set(palette.midSky)
      waterUniforms.uHorizon.value.set(palette.horizon)
      waterUniforms.uSunColor.value.set(palette.sunColor)
      waterUniforms.uFogColor.value.set(palette.fogColor)
      waterUniforms.uSunDir.value
        .set(sunDirThree[0], Math.max(0.03, sunDirThree[1]), sunDirThree[2])
        .normalize()
      waterUniforms.uTime.value = elapsedSec
      waterUniforms.uScrollZ.value = scrollZ
    },
    dispose() {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
