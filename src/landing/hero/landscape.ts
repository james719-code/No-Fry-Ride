import type * as THREE from 'three'
import type { SkyPalette } from '../sunModel'
import {
  addWind,
  buildBananaPlant,
  buildGrassClump,
  buildLeafyTree,
  buildPalmCrown,
  createGroundTexture,
  createLeafTextures,
  createSawaliTexture,
  createShoulderTexture,
  createThatchTexture,
  seeded,
} from './foliage'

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
    cameraPosition: THREE.Vector3,
  ) => void
  /** Draws only this share of the grass and rice, for slower devices. */
  setPlantShare: (share: number) => void
  dispose: () => void
}

const REPEAT_LEN = 90
const ROAD_CENTER_X = -2.05
const ROAD_WIDTH = 8.3
const ROAD_TEX_REPEAT_M = 15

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

  // Tar patches and hairline cracks from years of repairs
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = `rgba(28, 30, 33, ${0.16 + rand() * 0.16})`
    ctx.fillRect(40 + rand() * 380, rand() * 430, 24 + rand() * 60, 18 + rand() * 60)
  }
  ctx.strokeStyle = 'rgba(16, 17, 19, 0.5)'
  for (let i = 0; i < 9; i++) {
    let [x, y] = [40 + rand() * 430, 20 + rand() * 380]
    ctx.beginPath()
    ctx.moveTo(x, y)
    for (let k = 0; k < 7; k++) ctx.lineTo((x += (rand() - 0.5) * 26), (y += rand() * 15))
    ctx.stroke()
  }

  // Continuous white road-edge lines
  ctx.fillStyle = '#ECECE4'
  ctx.fillRect(18, 0, 12, 512)
  ctx.fillRect(482, 0, 12, 512)

  // Dashed yellow centre line (two dashes per 15 m repeat tile)
  ctx.fillStyle = '#E8B828'
  ctx.fillRect(250, 24, 12, 148)
  ctx.fillRect(250, 280, 12, 148)

  // Paint worn thin by tyres and weather
  for (let i = 0; i < 700; i++) {
    const x = [18, 482, 250][i % 3] + rand() * 12
    ctx.fillStyle = `rgba(58, 60, 64, ${0.25 + rand() * 0.5})`
    ctx.fillRect(x, rand() * 512, 1 + rand() * 2.5, 1 + rand() * 4)
  }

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
  const segsY = 26
  const radial = 7
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  const cBase = new Three.Color('#6A5E50')
  const cMid = new Three.Color('#8C8172')
  const cTop = new Three.Color('#7D7262')
  const cTmp = new Three.Color()

  for (let iy = 0; iy <= segsY; iy++) {
    const t = iy / segsY
    const y = t * height
    // Graceful natural tropical arc
    const cx = leanX * Math.pow(t, 1.45)
    // Taper with slight ring swells
    const ringWave = 1 + 0.035 * (iy % 2 ? 1 : -1)
    const r = (0.19 * (1 - t * 0.5) + (t < 0.1 ? (0.1 - t) * 0.8 : 0)) * ringWave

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

/** Steep hipped roof with a short ridge and wide eaves, its underside closed. */
function buildThatchRoof(Three: typeof THREE): THREE.BufferGeometry {
  const [w, d, h, ridge] = [2.25, 2.5, 2.15, 0.85]
  const [a, b, c, e] = [[-w, 0, -d], [w, 0, -d], [w, 0, d], [-w, 0, d]]
  const [r0, r1] = [[0, h, -ridge], [0, h, ridge]]
  const faces: Array<[number[][], number[]]> = [
    [[b, r1, c], [0, 0, 0.68, 1, 1, 0]], [[b, r0, r1], [0, 0, 0.32, 1, 0.68, 1]],
    [[e, r0, a], [0, 0, 0.68, 1, 1, 0]], [[e, r1, r0], [0, 0, 0.32, 1, 0.68, 1]],
    [[c, r1, e], [0, 0, 0.5, 1, 1, 0]], [[a, r0, b], [0, 0, 0.5, 1, 1, 0]],
    [[a, b, c], [0, 0, 1, 0, 1, 1]], [[a, c, e], [0, 0, 1, 1, 0, 1]],
  ]
  const geometry = new Three.BufferGeometry()
  geometry.setAttribute('position', new Three.Float32BufferAttribute(faces.flatMap(([p]) => p.flat()), 3))
  geometry.setAttribute('uv', new Three.Float32BufferAttribute(faces.flatMap(([, uv]) => uv), 2))
  geometry.computeVertexNormals()
  return geometry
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
  const roofGeom = track(buildThatchRoof(Three))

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

    partObj.position.set(0, 3.1, 0)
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

/** Lets the page respond between two pieces of building work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Plants are grouped into patches [length, width], so patches out of view cost nothing. */
const SMALL_PLANTS: [number, number] = [22.5, 42]
const TREES: [number, number] = [45, 1000]
/** Beyond this distance plants use their simpler shape. */
const DISTANT_M = 44

export async function createBicolLandscape(
  Three: typeof THREE,
  options: LandscapeOptions,
): Promise<LandscapeSystem> {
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
      color: '#5C7038',
      roughness: 1,
      metalness: 0.0,
    }),
  )
  const baseGround = new Three.Mesh(baseGroundGeom, baseGroundMat)
  baseGround.renderOrder = 16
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

  // Verges and gravel shoulders; their textures slide with the road
  const sliding: Array<{ texture: THREE.Texture; length: number }> = []
  const slide = (texture: THREE.Texture | undefined, acrossRepeats: number, length: number) => {
    if (!texture) return undefined
    track(texture)
    texture.repeat.set(acrossRepeats, 360 / length)
    sliding.push({ texture, length })
    return texture
  }
  const strip = (x: number, y: number, w: number, material: THREE.Material) => {
    const geometry = track(new Three.PlaneGeometry(w, 360))
    geometry.rotateX(-Math.PI / 2)
    const mesh = new Three.Mesh(geometry, material)
    mesh.renderOrder = 13
    mesh.position.set(x, y, 0)
    mesh.receiveShadow = true
    root.add(mesh)
    return mesh
  }
  const vergeMarks = ['#2F3F1C', '#5F7A34', '#7C7A48', '#46602A', '#8A7C54']
  const nearVergeMat = track(
    new Three.MeshLambertMaterial({ map: slide(createGroundTexture(Three, 12, '#4A5C2A', vergeMarks, 5200), 10, 6) }),
  )
  strip(32, -0.03, 60, nearVergeMat)
  const farVergeMat = track(
    new Three.MeshLambertMaterial({ map: slide(createGroundTexture(Three, 13, '#4A5C2A', vergeMarks, 5200), 0.6, 6) }),
  )
  strip(-7.6, -0.03, 3.4, farVergeMat)
  const shoulderMat = track(
    new Three.MeshLambertMaterial({ map: slide(createShoulderTexture(Three), 1, 15), transparent: true, depthWrite: false }),
  )
  for (const side of [-1, 1]) strip(ROAD_CENTER_X + side * (ROAD_WIDTH / 2 + 0.75), -0.012, 2.3, shoulderMat).renderOrder = -1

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
  waterMesh.renderOrder = 15
  waterMesh.position.set(-74, -0.05, 0)
  root.add(waterMesh)

  // 4. Scrolling periodic Bicol countryside (period = REPEAT_LEN = 90 m across 4 tiles: -180..+180)
  const tileOffsets = [-REPEAT_LEN * 2, -REPEAT_LEN, 0, REPEAT_LEN]
  const dummy = new Three.Object3D()

  // 4a. Low raised mud banks (pilapil) dividing the flooded rice paddies
  const bankBaseGeom = track(new Three.BoxGeometry(1, 0.28, 1))
  const bankMat = track(
    new Three.MeshStandardMaterial({
      color: '#5B6636',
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

  // 4b. Rice plots at different stages, as neighbouring farms really plant them
  const wind = { value: 0 }
  const plantMaterial = (strength: number) => {
    const material = track(new Three.MeshLambertMaterial({ vertexColors: true, side: Three.DoubleSide }))
    addWind(material, wind, strength)
    return material
  }
  interface Spot { x: number; y?: number; z: number; s: number; sy?: number; rot?: number; color?: THREE.Color }
  interface Cell { near: THREE.InstancedMesh; far: THREE.InstancedMesh | null; x: number; z: number; count: number; canThin: boolean }
  const cells: Cell[] = []
  const plain = new Three.Color('#FFFFFF')
  /** Repeats one 90 m stretch of plants along the road, split into patches that are skipped when out of view. */
  const plant = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    spots: Spot[],
    offsets: number[],
    { patch = SMALL_PLANTS, distant, canThin = false, castShadow = false, parent = scrollGroup }: {
      patch?: [number, number]
      distant?: THREE.BufferGeometry
      canThin?: boolean
      castShadow?: boolean
      parent?: THREE.Group
    } = {},
  ) => {
    const groups = new Map<string, { spots: Spot[]; row: number; column: number }>()
    for (const p of spots) {
      const [row, column] = [Math.floor(p.z / patch[0]), Math.floor(-p.x / patch[1])]
      const key = `${row}|${column}`
      const group = groups.get(key) ?? { spots: [], row, column }
      group.spots.push(p)
      groups.set(key, group)
    }
    for (const group of groups.values()) {
      // Front to back, so near leaves hide far ones before those are coloured in
      if (!canThin) group.spots.sort((a, b) => b.x - a.x)
      const middleX = group.spots.reduce((sum, p) => sum + p.x, 0) / group.spots.length
      for (const tz of offsets) {
        const near = new Three.InstancedMesh(geometry, material, group.spots.length)
        group.spots.forEach((p, i) => {
          dummy.position.set(p.x, p.y ?? -0.04, tz + p.z)
          dummy.rotation.set(0, p.rot ?? p.x * 37.7 + p.z * 11.3, 0)
          dummy.scale.set(p.s, p.sy ?? p.s, p.s)
          dummy.updateMatrix()
          near.setMatrixAt(i, dummy.matrix)
          near.setColorAt(i, p.color ?? plain)
        })
        near.computeBoundingSphere()
        let far: THREE.InstancedMesh | null = null
        if (distant) {
          // Same places and colours, simpler shape
          far = new Three.InstancedMesh(distant, material, 0)
          far.instanceMatrix = near.instanceMatrix
          far.instanceColor = near.instanceColor
          far.count = near.count
          far.boundingSphere = near.boundingSphere
          far.visible = false
        }
        for (const mesh of far ? [near, far] : [near]) {
          mesh.receiveShadow = true
          mesh.castShadow = castShadow
          // Nearest first, so what they hide is never coloured in
          mesh.renderOrder = 1 + Math.max(0, Math.min(10, Math.floor(-middleX / 25)))
          parent.add(mesh)
          disposables.push(mesh)
        }
        cells.push({
          near, far, canThin, count: near.count,
          x: middleX,
          z: tz + (group.row + 0.5) * patch[0],
        })
      }
    }
  }
  const mixColor = (a: string, b: string, t: number) => new Three.Color(a).lerp(new Three.Color(b), t)

  type Stage = 'young' | 'lush' | 'ripe'
  const looks: Record<Stage, { a: string; b: string; height: number; size: number; floor?: [string, string[]] }> = {
    young: { a: '#A9BF6A', b: '#C4CF84', height: 0.8, size: 0.7 },
    lush: { a: '#8FAE58', b: '#B5C871', height: 1.35, size: 1.1, floor: ['#5E7E34', ['#7B9A45', '#48662A', '#8BA850']] },
    ripe: { a: '#CDBE6C', b: '#DCCB80', height: 1.4, size: 1.1, floor: ['#8F8A45', ['#B0A255', '#75783A', '#BDAE62']] },
  }
  // [x from, x to, z from, z to, stage]; z runs over one 90 m stretch and may pass its end
  const plots: Array<[number, number, number, number, Stage]> = [
    [-27.4, -9.4, 10.5, 37.5, 'lush'], [-27.4, -9.4, 38.5, 65.5, 'young'], [-27.4, -9.4, 66.5, 99.5, 'lush'],
    [-51.4, -28.6, 10.5, 37.5, 'young'], [-51.4, -28.6, 38.5, 65.5, 'ripe'], [-51.4, -28.6, 66.5, 99.5, 'lush'],
    [-83.4, -52.6, 10.5, 37.5, 'lush'], [-83.4, -52.6, 38.5, 65.5, 'lush'], [-83.4, -52.6, 66.5, 99.5, 'ripe'],
    [-124.4, -84.6, 24.5, 53.5, 'ripe'], [-124.4, -84.6, 54.5, 79.5, 'lush'], [-124.4, -84.6, 80.5, 113.5, 'young'],
  ]
  const floors = new Map<Stage, THREE.Material>()
  for (const stage of ['lush', 'ripe'] as const) {
    const [base, marks] = looks[stage].floor!
    const map = createGroundTexture(Three, stage.length * 7, base, marks, 6500)
    if (map) {
      track(map)
      map.repeat.set(5, 6)
    }
    floors.set(stage, track(new Three.MeshLambertMaterial({ map })))
  }
  const riceGeom = track(
    buildGrassClump(Three, { blades: options.isPhone ? 6 : 9, height: 0.4, width: 0.016, spread: 0.2, seed: 7, root: '#5E6E42', tip: '#F2F5D8' }),
  )
  const riceFarGeom = track(
    buildGrassClump(Three, { blades: options.isPhone ? 6 : 9, height: 0.4, width: 0.016, spread: 0.2, seed: 7, root: '#5E6E42', tip: '#F2F5D8', distant: true }),
  )
  const riceMat = plantMaterial(0.09)
  const riceRand = seeded(7711)
  const riceSpots: Spot[] = []
  for (const [x0, x1, z0, z1, stage] of plots) {
    const look = looks[stage]
    const floor = floors.get(stage)
    if (floor) {
      const geometry = track(new Three.PlaneGeometry(x1 - x0, z1 - z0))
      geometry.rotateX(-Math.PI / 2)
      for (const tz of tileOffsets) {
        const mesh = new Three.Mesh(geometry, floor)
        mesh.renderOrder = 14
        mesh.position.set((x0 + x1) / 2, 0.16, tz + (z0 + z1) / 2)
        scrollGroup.add(mesh)
      }
    }
    // Rows get wider with distance, where single plants can no longer be told apart
    const far = Math.max(0, -x1 - 9) / 30
    const step = (options.isPhone ? 1.1 : 0.62) * (1 + far * 0.75) * (stage === 'young' ? 0.85 : 1)
    const wide = 1 + far * 0.7
    for (let x = x0 + 0.2; x < x1; x += step) {
      for (let z = z0 + 0.2; z < z1; z += step) {
        const patch = 0.5 + 0.5 * Math.sin(x * 0.31 + z * 0.17) * Math.cos(z * 0.23 - x * 0.12)
        riceSpots.push({
          x: x + (riceRand() - 0.5) * step * (stage === 'young' ? 0.25 : 0.9),
          z: z + (riceRand() - 0.5) * step * (stage === 'young' ? 0.25 : 0.9),
          s: look.size * wide * (0.85 + riceRand() * 0.4),
          sy: look.height * (0.85 + riceRand() * 0.3 + patch * 0.1),
          color: mixColor(look.a, look.b, patch * 0.6 + riceRand() * 0.4),
        })
      }
    }
  }
  // Mixed order, so drawing only some of them thins the fields evenly
  for (let i = riceSpots.length - 1; i > 0; i--) {
    const j = Math.floor(riceRand() * (i + 1))
    ;[riceSpots[i], riceSpots[j]] = [riceSpots[j], riceSpots[i]]
  }
  await breathe()
  plant(riceGeom, riceMat, riceSpots, tileOffsets, { distant: riceFarGeom, canThin: true })
  await breathe()

  // 4c. Thick roadside grass, denser and taller away from the gravel
  const grassMat = plantMaterial(0.12)
  const grassRand = seeded(9091)
  const grassGeom = track(
    buildGrassClump(Three, { blades: options.isPhone ? 6 : 8, height: 0.42, width: 0.013, spread: 0.24, seed: 3, root: '#3F4B2B', tip: '#EDEFC8' }),
  )
  const grassFarGeom = track(
    buildGrassClump(Three, { blades: options.isPhone ? 6 : 8, height: 0.42, width: 0.013, spread: 0.24, seed: 3, root: '#3F4B2B', tip: '#EDEFC8', distant: true }),
  )
  const grassSpots: Spot[] = []
  const grassCount = options.isPhone ? 2600 : 10500
  for (let i = 0; i < grassCount; i++) {
    const near = grassRand() < 0.78
    const depth = near ? grassRand() ** 1.25 : grassRand()
    const x = near ? 3.15 + depth * 11 : -6.75 - depth * 2.3
    const z = grassRand() * REPEAT_LEN
    const patch = 0.5 + 0.5 * Math.sin(x * 0.9 + z * 0.41) * Math.cos(z * 0.28 - x * 0.5)
    if (grassRand() > 0.6 + patch * 0.6) continue
    const edge = near ? Math.min(1, (x - 3.0) / 1.6) : Math.min(1, (-6.5 - x) / 0.8)
    const s = (0.55 + grassRand() * 0.65) * (0.45 + edge * 0.55)
    grassSpots.push({
      x, z, s: s * 1.2, sy: s * (0.75 + patch * 0.65),
      color: grassRand() < 0.1 ? mixColor('#C9B878', '#A99A5E', grassRand()) : mixColor('#7E9A4A', '#A9B765', patch * 0.5 + grassRand() * 0.5),
    })
  }
  const nearOffsets = tileOffsets.slice(0, 3)
  plant(grassGeom, grassMat, grassSpots, nearOffsets, { distant: grassFarGeom, canThin: true })
  await breathe()
  // Tangled growth along the mud banks
  const bankSpots: Spot[] = []
  for (let i = 0; i < (options.isPhone ? 350 : 1100); i++) {
    const lengthwise = grassRand() < 0.6
    const x = lengthwise ? [-28, -52, -84][i % 3] + (grassRand() - 0.5) * 1.1 : -9 - grassRand() * 74
    const z = lengthwise ? grassRand() * REPEAT_LEN : [10, 38, 66][i % 3] + (grassRand() - 0.5) * 0.9
    const s = (0.8 + grassRand() * 0.8) * (1 - x / 90)
    bankSpots.push({ x, y: 0.12, z, s, color: mixColor('#6F8840', '#98A35A', grassRand()) })
  }
  plant(grassGeom, grassMat, bankSpots, tileOffsets, { distant: grassFarGeom, canThin: true })
  await breathe()

  // Leafy trees, shrubs and banana plants
  const leaf = createLeafTextures(Three)
  if (leaf.map) track(leaf.map)
  if (leaf.alphaMap) track(leaf.alphaMap)
  const leafMat = track(
    new Three.MeshLambertMaterial({ vertexColors: true, map: leaf.map, alphaMap: leaf.alphaMap, alphaTest: 0.4, side: Three.DoubleSide }),
  )
  addWind(leafMat, wind, 0.006)
  const treeGeoms = [11, 29, 47].map((seed) =>
    track(buildLeafyTree(Three, seed, options.isPhone ? 7 : 11, options.isPhone ? 12 : 18)),
  )
  await breathe()
  const treeRand = seeded(5512)
  const midTrees: Array<Spot[]> = [[], [], []]
  for (const [x, z, h] of [
    [-30, 31, 5.5], [-29.5, 42.5, 4.4], [-52.5, 22, 7], [-54, 73, 8], [-52, 84, 6], [-84, 12, 9], [-85, 40, 8], [-84.5, 62, 10], [-28.5, 88, 4.6],
  ]) midTrees[Math.floor(treeRand() * 3)].push({ x, z, s: h, color: mixColor('#C8D29A', '#EEF0C0', treeRand()) })
  // Low shrubs along both edges of the road
  for (let i = 0; i < (options.isPhone ? 10 : 26); i++) {
    const near = i % 3 === 0
    midTrees[i % 3].push({
      x: near ? 8.5 + treeRand() * 5 : -8.2 - treeRand() * 1.1,
      y: -0.35, z: treeRand() * REPEAT_LEN, s: near ? 0.9 + treeRand() * 0.6 : 1.1 + treeRand() * 1,
      color: mixColor('#B4C486', '#DDE2AC', treeRand()),
    })
  }
  midTrees.forEach((spots, i) => plant(treeGeoms[i], leafMat, spots, tileOffsets, { patch: TREES }))
  const bananaGeom = track(buildBananaPlant(Three, 5))
  const bananaMat = plantMaterial(0.012)
  plant(
    bananaGeom, bananaMat,
    [[-25.6, 33.2, 1], [-26.2, 35, 0.8], [-31.6, 40.5, 1.15], [-8.9, 57, 0.75], [-9.3, 58.4, 0.95], [-51, 75, 1.2], [-52.6, 81.5, 1.1], [-9.1, 19, 0.7]]
      .map(([x, z, s]) => ({ x, z, s, color: mixColor('#D8E0B4', '#FFFFFF', treeRand()) })),
    tileOffsets,
    { patch: TREES },
  )

  // 4d. Varied 3D coconut palms (curved ringed trunks + feathery crowns)
  const palmH = 11.2
  const palmLean = 1.05
  const trunkGeom = track(buildPalmTrunkGeometry(Three, palmH, palmLean))
  const crownGeom = track(buildPalmCrown(Three, palmLean, palmH, 17))
  const trunkMat = track(
    new Three.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
    }),
  )
  const crownFarGeom = track(buildPalmCrown(Three, palmLean, palmH, 17, true))
  const crownMat = plantMaterial(0.004)
  await breathe()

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

  const palmSpots = palmTemplate.map(([x, z, size, rot]): Spot => ({
    x, y: -0.05, z, s: size, sy: size * (0.88 + ((x * 7.3 + z) % 1) * 0.2), rot,
  }))
  plant(trunkGeom, trunkMat, palmSpots, tileOffsets, { patch: TREES, castShadow: true })
  plant(crownGeom, crownMat, palmSpots, tileOffsets, { patch: SMALL_PLANTS, castShadow: true, distant: crownFarGeom })
  await breathe()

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
    new Three.MeshStandardMaterial({ color: '#E9DCC4', roughness: 0.95, map: createSawaliTexture(Three) }),
  )
  const thatchMat = track(
    new Three.MeshStandardMaterial({ color: '#E4DACB', roughness: 1, map: createThatchTexture(Three) }),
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

  // 5. Forest edge behind the fields
  // The back rows only show their tops, so they get fewer, larger sprays of leaves
  const backGeoms = [11, 29, 47].map((seed) => track(buildLeafyTree(Three, seed, options.isPhone ? 7 : 11, options.isPhone ? 7 : 9, 1.3)))
  const forest: Array<Spot[]> = [[], [], [], [], [], []]
  const forestCount = options.isPhone ? 150 : 300
  for (let i = 0; i < forestCount; i++) {
    const row = i % 4
    forest[Math.floor(treeRand() * 3) + (row < 2 ? 0 : 3)].push({
      x: -131 - row * 11 - treeRand() * 11,
      y: -1.2 - treeRand() * 1.5,
      z: -300 + (i / forestCount) * 640 + (treeRand() - 0.5) * 9,
      s: 8.5 + treeRand() * 5 + row * 1.6,
      color: mixColor('#A9B98A', '#E2E6B8', treeRand()).multiplyScalar(1 - row * 0.05),
    })
  }
  forest.forEach((spots, i) =>
    plant(i < 3 ? treeGeoms[i] : backGeoms[i - 3], leafMat, spots, [0], { patch: [110, 1000], parent: root }),
  )

  // 6. Wooded hills fading into the haze between the fields and Mayon
  const hills = [
    { radius: 420, height: 13, tint: '#4B6638', haze: 0.34, seed: 1.7 },
    { radius: 900, height: 34, tint: '#4A6642', haze: 0.56, seed: 5.2 },
    { radius: 2100, height: 74, tint: '#4C684E', haze: 0.74, seed: 9.4 },
  ].map(({ radius, height, tint, haze, seed }) => {
    const positions: number[] = []
    const index: number[] = []
    const steps = 720
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2
      const roll = 0.55 + 0.25 * Math.sin(a * 5 + seed) + 0.2 * Math.sin(a * 11 + seed * 2.3)
      const trees = 0.05 * Math.sin(a * 97 + seed) + 0.05 * Math.sin(a * 171 + seed * 3) + 0.035 * Math.sin(a * 263)
      const top = height * Math.max(0.12, roll + trees)
      positions.push(Math.cos(a) * radius, -6, Math.sin(a) * radius, Math.cos(a) * radius, top, Math.sin(a) * radius)
      if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }
    const geometry = track(new Three.BufferGeometry())
    geometry.setAttribute('position', new Three.Float32BufferAttribute(positions, 3))
    geometry.setIndex(index)
    const material = track(new Three.MeshBasicMaterial({ side: Three.DoubleSide, fog: false }))
    const mesh = new Three.Mesh(geometry, material)
    mesh.renderOrder = 20
    root.add(mesh)
    return { material, tint: new Three.Color(tint), haze }
  })
  const hazeColor = new Three.Color()
  const lightColor = new Three.Color()

  let scrollZ = 0

  return {
    group: root,
    update(dt, speedMps, elapsedSec, palette, sunDirThree, cameraPosition) {
      if (speedMps > 0.001) {
        scrollZ = (scrollZ + speedMps * dt) % REPEAT_LEN
        scrollGroup.position.z = scrollZ
        if (roadTex) {
          roadTex.offset.y = (roadTex.offset.y + (speedMps * dt) / ROAD_TEX_REPEAT_M) % 1
        }
        for (const { texture, length } of sliding) {
          texture.offset.y = (texture.offset.y + (speedMps * dt) / length) % 1
        }
        wind.value += dt
      }

      for (const cell of cells) {
        if (!cell.far) continue
        const away = Math.hypot(cell.x - cameraPosition.x, cell.z + scrollZ - cameraPosition.z)
        cell.far.visible = away > DISTANT_M
        cell.near.visible = !cell.far.visible
      }

      hazeColor.set(palette.fogColor)
      lightColor.set(palette.sunColor).multiplyScalar(Math.min(1, palette.sunIntensity / 3.4))
      for (const { material, tint, haze } of hills) {
        material.color.copy(tint).multiply(lightColor).lerp(hazeColor, haze)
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
    setPlantShare(share) {
      for (const { near, far, canThin, count } of cells) {
        if (!canThin) continue
        near.count = Math.ceil(count * share)
        if (far) far.count = near.count
      }
    },
    dispose() {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
