import type * as THREE from 'three'

/** Plants and painted surfaces for the hero scene, all generated here: no image downloads. */

export function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

type Vec = [number, number, number]

/** Collects coloured triangles with hand-set normals, so leaves catch light softly. */
class Builder {
  positions: number[] = []
  normals: number[] = []
  colors: number[] = []
  uvs: number[] = []

  tri(points: [Vec, Vec, Vec], normals: [Vec, Vec, Vec], colors: [THREE.Color, THREE.Color, THREE.Color], uvs?: number[]) {
    for (let i = 0; i < 3; i++) {
      this.positions.push(...points[i])
      this.normals.push(...normals[i])
      this.colors.push(colors[i].r, colors[i].g, colors[i].b)
    }
    this.uvs.push(...(uvs ?? [0, 0, 0, 0, 0, 0]))
  }

  build(Three: typeof THREE): THREE.BufferGeometry {
    const geometry = new Three.BufferGeometry()
    geometry.setAttribute('position', new Three.Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('normal', new Three.Float32BufferAttribute(this.normals, 3))
    geometry.setAttribute('color', new Three.Float32BufferAttribute(this.colors, 3))
    geometry.setAttribute('uv', new Three.Float32BufferAttribute(this.uvs, 2))
    geometry.normalizeNormals()
    return geometry
  }
}

/** A clump of thin arching blades. Normals point up so a field is lit as one soft surface. */
export function buildGrassClump(
  Three: typeof THREE,
  options: { blades: number; height: number; width: number; spread: number; seed: number; root: string; tip: string; distant?: boolean },
): THREE.BufferGeometry {
  const rand = seeded(options.seed)
  const b = new Builder()
  const root = new Three.Color(options.root)
  const tip = new Three.Color(options.tip)
  const mid = root.clone().lerp(tip, 0.6)
  for (let i = 0; i < options.blades; i++) {
    const a = (i / options.blades) * Math.PI * 2 + rand() * 1.2
    const [ca, sa] = [Math.cos(a), Math.sin(a)]
    const h = options.height * (0.6 + rand() * 0.5)
    const bend = options.spread * (0.35 + rand() * 0.9)
    const start = rand() * options.spread * 0.45
    const w = options.width * (0.7 + rand() * 0.5)
    const [wx, wz] = [-sa * w, ca * w]
    const at = (t: number, side: number, taper: number): Vec => {
      const out = start + bend * t * t
      return [ca * out + wx * side * taper, h * t * (1 - 0.18 * t * t), sa * out + wz * side * taper]
    }
    const n: Vec = [ca * 0.25, 1, sa * 0.25]
    const [p0, p1, p2, p3, p4] = [at(0, -1, 1), at(0, 1, 1), at(0.55, -1, 0.75), at(0.55, 1, 0.75), at(1, 0, 0)]
    if (options.distant) {
      // One triangle per blade: from far away the bend is smaller than a pixel
      b.tri([p0, p1, p4], [n, n, n], [root, root, tip])
      continue
    }
    b.tri([p0, p1, p3], [n, n, n], [root, root, mid])
    b.tri([p0, p3, p2], [n, n, n], [root, mid, mid])
    b.tri([p2, p3, p4], [n, n, n], [mid, mid, tip])
  }
  return b.build(Three)
}

/** Coconut crown: fronds from upright to hanging, each with separate thin leaflets. */
export function buildPalmCrown(Three: typeof THREE, x: number, y: number, seed: number, distant = false): THREE.BufferGeometry {
  const rand = seeded(seed)
  const b = new Builder()
  const fresh = new Three.Color('#7F9A3E')
  const green = new Three.Color('#47692A')
  const deep = new Three.Color('#2F4D22')
  const dry = new Three.Color('#8A6B3C')
  const stem = new Three.Color('#8E9150')
  const nut = new Three.Color('#66752C')
  const fronds = 21
  for (let f = 0; f < fronds; f++) {
    const age = f / (fronds - 1)
    const az = f * 2.39996 + (rand() - 0.5) * 0.3
    const [ca, sa] = [Math.cos(az), Math.sin(az)]
    const length = 3.5 + rand() * 0.9 - (age < 0.15 ? 0.9 : 0)
    const isDry = age > 0.93
    const base = (isDry ? dry : fresh.clone().lerp(green, Math.min(1, age * 2))).clone().lerp(deep, rand() * 0.35)
    const tipColor = base.clone().lerp(isDry ? dry : fresh, 0.35)
    // Walk along the stem, letting it bend down under its own weight.
    let pitch = 1.35 - age * 1.75
    const droop = 1.25 + rand() * 0.7
    const segments = 24
    const step = length / segments
    let r = 0.08
    let h = 0
    const twist = (rand() - 0.5) * 0.5
    let previous: Vec = [x + ca * r, y, sa * r]
    for (let s = 1; s <= segments; s++) {
      const t = s / segments
      pitch -= (droop * (0.35 + t * 1.5)) / segments
      r += Math.cos(pitch) * step
      h += Math.sin(pitch) * step
      const here: Vec = [x + ca * r, y + h, sa * r]
      const sw = 0.035 * (1 - t) + 0.006
      const up: Vec = [-ca * Math.sin(pitch), Math.cos(pitch), -sa * Math.sin(pitch)]
      b.tri(
        [[previous[0] - sa * sw, previous[1], previous[2] + ca * sw], [previous[0] + sa * sw, previous[1], previous[2] - ca * sw], here],
        [up, up, up],
        [stem, stem, stem],
      )
      if (t > 0.1) {
        const reach = (0.25 + 0.75 * Math.sin(Math.min(1, t * 1.12) * Math.PI) ** 0.6) * 0.82
        for (const side of [-1, 1]) {
          const len = reach * (0.85 + rand() * 0.3)
          const forward = 0.55 + t * 0.5
          const fall = 0.42 + age * 0.5 + rand() * 0.25 + twist * side
          // Sideways, forward along the stem, and hanging down.
          const dir: Vec = [
            -sa * side + ca * forward * Math.cos(pitch),
            Math.sin(pitch) * forward - fall,
            ca * side + sa * forward * Math.cos(pitch),
          ]
          const k = len / Math.hypot(...dir)
          const end: Vec = [here[0] + dir[0] * k, here[1] + dir[1] * k - len * 0.12, here[2] + dir[2] * k]
          const m: Vec = [here[0] + dir[0] * k * 0.45, here[1] + dir[1] * k * 0.4, here[2] + dir[2] * k * 0.45]
          const lw = 0.046
          const [ox, oy, oz] = [ca * Math.cos(pitch) * lw, Math.sin(pitch) * lw, sa * Math.cos(pitch) * lw]
          const n: Vec = [up[0] - sa * side * 0.45 + ca * 0.2, up[1] + 0.35, up[2] + ca * side * 0.45 + sa * 0.2]
          const m0: Vec = [m[0] - ox, m[1] - oy, m[2] - oz]
          const m1: Vec = [m[0] + ox, m[1] + oy, m[2] + oz]
          if (distant) {
            b.tri([here, m1, end], [n, n, n], [base, base, tipColor])
            continue
          }
          b.tri([here, m1, m0], [n, n, n], [base, base, base])
          b.tri([m0, m1, end], [n, n, n], [base, base, tipColor])
        }
      }
      previous = here
    }
  }
  const sphere = new Three.IcosahedronGeometry(0.15, 1).toNonIndexed()
  const p = sphere.getAttribute('position')
  for (let c = 0; c < 7; c++) {
    const a = c * 0.9
    const [ox, oy, oz] = [x + Math.cos(a) * 0.26, y - 0.2 - (c % 3) * 0.13, Math.sin(a) * 0.26]
    for (let i = 0; i < p.count; i += 3) {
      const v = [0, 1, 2].map((k): Vec => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)])
      b.tri(v.map((q): Vec => [q[0] + ox, q[1] + oy, q[2] + oz]) as [Vec, Vec, Vec], v as [Vec, Vec, Vec], [nut, nut, nut])
    }
  }
  sphere.dispose()
  return b.build(Three)
}

/** Broadleaf tree, 1 unit tall: a trunk and lobes of leafy cards shaded as rounded masses. */
export function buildLeafyTree(Three: typeof THREE, seed: number, lobes: number, cards: number, cardSize = 1): THREE.BufferGeometry {
  const rand = seeded(seed)
  const b = new Builder()
  const bark = new Three.Color('#6B5D4C')
  const shade = new Three.Color('#7C8A72')
  const light = new Three.Color('#FFFFFF')
  for (let i = 0; i < 6; i++) {
    const [a0, a1] = [(i / 6) * Math.PI * 2, ((i + 1) / 6) * Math.PI * 2]
    const n0: Vec = [Math.cos(a0), 0, Math.sin(a0)]
    const n1: Vec = [Math.cos(a1), 0, Math.sin(a1)]
    const at = (n: Vec, r: number, y: number): Vec => [n[0] * r, y, n[2] * r]
    const [p, q, s, t] = [at(n0, 0.035, 0), at(n1, 0.035, 0), at(n0, 0.018, 0.6), at(n1, 0.018, 0.6)]
    const bk: [THREE.Color, THREE.Color, THREE.Color] = [bark, bark, bark]
    const uv = [0.01, 0.01, 0.02, 0.01, 0.01, 0.02]
    b.tri([p, s, q], [n0, n0, n1], bk, uv)
    b.tri([q, s, t], [n1, n0, n1], bk, uv)
  }
  for (let l = 0; l < lobes; l++) {
    const a = l * 2.39996 + rand() * 0.6
    const level = l / Math.max(1, lobes - 1)
    const out = (0.32 - level * 0.24) * (0.7 + rand() * 0.5)
    const c: Vec = [Math.cos(a) * out, 0.4 + level * 0.4 + rand() * 0.06, Math.sin(a) * out]
    const radius = 0.17 + rand() * 0.08
    const tone = 0.82 + rand() * 0.18
    for (let k = 0; k < cards; k++) {
      const up = 1 - ((k + 0.5) / cards) * 1.75
      const ring = Math.sqrt(Math.max(0, 1 - up * up))
      const ka = k * 2.39996 + rand()
      const n: Vec = [Math.cos(ka) * ring, up, Math.sin(ka) * ring]
      const p: Vec = [c[0] + n[0] * radius, c[1] + n[1] * radius * 0.8, c[2] + n[2] * radius]
      // Card faces roughly outward, tilted at random so no edge lines up.
      const face = new Three.Vector3(n[0] + (rand() - 0.5) * 1.1, n[1] + (rand() - 0.5) * 1.1, n[2] + (rand() - 0.5) * 1.1).normalize()
      const u = new Three.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(face).normalize()
      const v = face.clone().cross(u)
      const size = radius * (0.62 + rand() * 0.3) * cardSize
      const corner = (i: number, j: number): Vec => [
        p[0] + (u.x * i + v.x * j) * size,
        p[1] + (u.y * i + v.y * j) * size,
        p[2] + (u.z * i + v.z * j) * size,
      ]
      const lit = Math.min(1, Math.max(0, (p[1] - 0.32) * 1.3 + n[1] * 0.35 + 0.1)) * tone
      const col = shade.clone().lerp(light, lit)
      const nn: Vec = [n[0] + (p[0] * 1.4), n[1] + 0.35, n[2] + (p[2] * 1.4)]
      const [p0, p1, p2, p3] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]
      b.tri([p0, p1, p2], [nn, nn, nn], [col, col, col], [0.06, 0.06, 1, 0.06, 1, 1])
      b.tri([p0, p2, p3], [nn, nn, nn], [col, col, col], [0.06, 0.06, 1, 1, 0.06, 1])
    }
  }
  return b.build(Three)
}

/** Banana plant, about 3 m: broad arching leaves folded along the middle. */
export function buildBananaPlant(Three: typeof THREE, seed: number): THREE.BufferGeometry {
  const rand = seeded(seed)
  const b = new Builder()
  const light = new Three.Color('#8DAA48')
  const dark = new Three.Color('#4F7A2C')
  const stem = new Three.Color('#8A8B55')
  for (let i = 0; i < 7; i++) {
    const [a0, a1] = [(i / 7) * Math.PI * 2, ((i + 1) / 7) * Math.PI * 2]
    const n: Vec = [Math.cos(a0), 0.1, Math.sin(a0)]
    b.tri([[Math.cos(a0) * 0.13, 0, Math.sin(a0) * 0.13], [0, 1.9, 0], [Math.cos(a1) * 0.13, 0, Math.sin(a1) * 0.13]], [n, n, n], [stem, stem, stem])
  }
  for (let f = 0; f < 9; f++) {
    const az = f * 2.39996 + rand() * 0.4
    const [ca, sa] = [Math.cos(az), Math.sin(az)]
    const length = 1.7 + rand() * 0.6
    let pitch = 1.3 - (f / 8) * 0.9
    let [r, h] = [0.05, 1.5]
    const col = dark.clone().lerp(light, rand())
    const pale = col.clone().lerp(light, 0.5)
    let last: [Vec, Vec, Vec] | null = null
    for (let s = 0; s <= 9; s++) {
      const t = s / 9
      const half = s < 2 ? 0.03 : 0.3 * Math.sin(Math.min(1, 0.12 + t * 0.9) * Math.PI) ** 0.55 * (0.9 + rand() * 0.2)
      const mid: Vec = [ca * r, h, sa * r]
      const edge = (side: number): Vec => [mid[0] - sa * side * half, mid[1] - half * 0.35, mid[2] + ca * side * half]
      const now: [Vec, Vec, Vec] = [edge(-1), mid, edge(1)]
      if (last) {
        const n: Vec = [-ca * Math.sin(pitch) * 0.6, 1, -sa * Math.sin(pitch) * 0.6]
        const nl: Vec = [n[0] + sa * 0.4, n[1], n[2] - ca * 0.4]
        const nr: Vec = [n[0] - sa * 0.4, n[1], n[2] + ca * 0.4]
        b.tri([last[0], last[1], now[1]], [nl, n, n], [col, pale, pale])
        b.tri([last[0], now[1], now[0]], [nl, n, nl], [col, pale, col])
        b.tri([last[1], last[2], now[2]], [n, nr, nr], [pale, col, col])
        b.tri([last[1], now[2], now[1]], [n, nr, n], [pale, col, pale])
      }
      last = now
      pitch -= 0.13 + t * 0.2
      r += Math.cos(pitch) * (length / 9)
      h += Math.sin(pitch) * (length / 9)
    }
  }
  return b.build(Three)
}

function paint(
  Three: typeof THREE,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  isColor = true,
): THREE.CanvasTexture | undefined {
  if (typeof document === 'undefined') return undefined
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined
  draw(ctx)
  const texture = new Three.CanvasTexture(canvas)
  texture.wrapS = Three.RepeatWrapping
  texture.wrapT = Three.RepeatWrapping
  texture.anisotropy = 8
  if (isColor) texture.colorSpace = Three.SRGBColorSpace
  return texture
}

/** A spray of leaves, as a colour picture and a matching cut-out. */
export function createLeafTextures(Three: typeof THREE): { map?: THREE.Texture; alphaMap?: THREE.Texture } {
  const leaves = (isMask: boolean) => (ctx: CanvasRenderingContext2D) => {
    const rand = seeded(314)
    ctx.fillStyle = isMask ? '#000' : '#4A6A2E'
    ctx.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 170; i++) {
      const a = rand() * Math.PI * 2
      const r = Math.sqrt(rand()) * 104
      const size = 9 + rand() * 9
      const tone = rand()
      ctx.save()
      ctx.translate(136 + Math.cos(a) * r, 120 + Math.sin(a) * r)
      ctx.rotate(rand() * Math.PI * 2)
      ctx.fillStyle = isMask ? '#fff' : `rgb(${62 + tone * 66},${92 + tone * 62},${36 + tone * 28})`
      ctx.beginPath()
      ctx.moveTo(-size, 0)
      ctx.quadraticCurveTo(0, -size * 0.62, size, 0)
      ctx.quadraticCurveTo(0, size * 0.62, -size, 0)
      ctx.fill()
      ctx.restore()
    }
    // Solid corner used by the trunk
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 244, 12, 12)
  }
  return { map: paint(Three, 256, 256, leaves(false)), alphaMap: paint(Three, 256, 256, leaves(true), false) }
}

/** Tileable speckled ground: soil or low growth seen from standing height. */
export function createGroundTexture(Three: typeof THREE, seed: number, base: string, marks: string[], strokes: number) {
  return paint(Three, 512, 512, (ctx) => {
    const rand = seeded(seed)
    ctx.fillStyle = base
    ctx.fillRect(0, 0, 512, 512)
    // Draw everything nine times around the edges so the picture repeats without seams.
    const wrap = (x: number, y: number, r: number, draw: (x: number, y: number) => void) => {
      for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) {
        if (x + ox > -r && x + ox < 512 + r && y + oy > -r && y + oy < 512 + r) draw(x + ox, y + oy)
      }
    }
    for (let i = 0; i < 70; i++) {
      const r = 24 + rand() * 60
      const color = marks[Math.floor(rand() * marks.length)]
      wrap(rand() * 512, rand() * 512, r, (x, y) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r)
        g.addColorStop(0, `${color}55`)
        g.addColorStop(1, `${color}00`)
        ctx.fillStyle = g
        ctx.fillRect(x - r, y - r, r * 2, r * 2)
      })
    }
    for (let i = 0; i < strokes; i++) {
      ctx.strokeStyle = `${marks[Math.floor(rand() * marks.length)]}B0`
      ctx.lineWidth = 1 + rand() * 1.4
      const [dx, dy] = [(rand() - 0.5) * 9, (rand() - 0.5) * 16]
      wrap(rand() * 512, rand() * 512, 16, (x, y) => {
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x + dx, y + dy)
        ctx.stroke()
      })
    }
  })
}

/** Gravel shoulder whose outer edges break up into the grass. */
export function createShoulderTexture(Three: typeof THREE) {
  return paint(Three, 128, 1024, (ctx) => {
    const rand = seeded(88)
    for (let i = 0; i < 34000; i++) {
      const u = rand()
      const edge = Math.min(u, 1 - u) * 2
      if (rand() > edge * 2.6 + 0.05) continue
      const tone = 96 + rand() * 62
      ctx.fillStyle = `rgba(${tone + 14},${tone},${tone - 22},${0.55 + rand() * 0.45})`
      const s = 1 + rand() * rand() * 5
      const [x, y] = [u * 128 - s / 2, rand() * 1024]
      ctx.beginPath()
      ctx.ellipse(x, y, s * 0.55, s * 0.75, rand() * 3, 0, Math.PI * 2)
      ctx.fill()
    }
  })
}

/** Dry thatch: overlapping rows of straw. */
export function createThatchTexture(Three: typeof THREE) {
  return paint(Three, 256, 256, (ctx) => {
    const rand = seeded(21)
    ctx.fillStyle = '#6F5A3E'
    ctx.fillRect(0, 0, 256, 256)
    for (let row = 0; row < 8; row++) {
      for (let i = 0; i < 260; i++) {
        const x = rand() * 256
        const tone = rand()
        ctx.strokeStyle = `rgb(${96 + tone * 78},${78 + tone * 66},${52 + tone * 48})`
        ctx.lineWidth = 1 + rand()
        ctx.beginPath()
        ctx.moveTo(x, row * 32 - 6)
        ctx.lineTo(x + (rand() - 0.5) * 8, row * 32 + 22 + rand() * 9)
        ctx.stroke()
      }
      ctx.fillStyle = 'rgba(38,28,18,0.35)'
      ctx.fillRect(0, row * 32 + 28, 256, 3)
    }
  })
}

/** Sawali: woven split-bamboo wall. */
export function createSawaliTexture(Three: typeof THREE) {
  return paint(Three, 256, 256, (ctx) => {
    const rand = seeded(57)
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      const over = (i + j) % 4 < 2
      const tone = (over ? 176 : 142) + rand() * 24
      ctx.fillStyle = `rgb(${tone},${tone * 0.82},${tone * 0.58})`
      ctx.fillRect(i * 16, j * 16, 16, 16)
      ctx.fillStyle = 'rgba(60,42,22,0.4)'
      if (over) ctx.fillRect(i * 16, j * 16, 16, 1.5)
      else ctx.fillRect(i * 16, j * 16, 1.5, 16)
    }
  })
}

/** Lets a material's instances lean with the wind, more towards their tips. */
export function addWind(material: THREE.Material, time: { value: number }, strength: number): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = time
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         #ifdef USE_INSTANCING
           float windPhase = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.22;
           float windLean = sin(uWind * 1.7 + windPhase) + 0.4 * sin(uWind * 4.3 + windPhase * 3.0 + position.x);
           transformed.xz += vec2(1.0, 0.6) * windLean * position.y * ${strength.toFixed(4)};
         #endif`,
      )
  }
  material.customProgramCacheKey = () => `wind-${strength}`
}
