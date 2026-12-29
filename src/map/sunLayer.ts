import type * as maplibregl from 'maplibre-gl'
import type * as THREE from 'three'
import { sunPosition, sunVector } from '@/core/sun'
import type { Sample, SunPosition, Vehicle, VehicleId } from '@/core/types'
import { vehicleOf } from '@/core/vehicles'
import { PH_OFFSET_MS } from '@/hooks/phTime'
import type { BusSystem } from '@/landing/hero/bus'
import { boxShadow } from './shadow'
import type { MapTheme } from './style'

export const SUN_LAYER_ID = 'vehicle-and-sun-3d'

const DEG2RAD = Math.PI / 180
const DAY_MS = 24 * 60 * 60 * 1000
const ARC_SAMPLE_STEP_MIN = 10
const MAX_HOUR_DOTS = 24
const DEFAULT_VEHICLE_TARGET_PX = 64
const DEFAULT_DOME_TARGET_PX = 165
/** Seen from just over the roof, the vehicle and its sun fill much more of the screen. */
const CLOSE_VEHICLE_TARGET_PX = 300
const CLOSE_DOME_TARGET_PX = 250
const MAX_SHADOW_POINTS = 8

// Unit-dome radii tuned against ~165 px dome radius:
// arc diameter ~3.1 px, ray diameter ~4.1 px, hour dot diameter ~5.5 px.
const ARC_TUBE_RADIUS = 0.0095
const HORIZON_TUBE_RADIUS = 0.0042
const RAY_TOP_RADIUS = 0.014
const RAY_BOTTOM_RADIUS = 0.0085
const HOUR_DOT_RADIUS = 0.0165

/**
 * Converts a sun azimuth (degrees clockwise from north) and elevation (degrees above
 * horizon) on a dome of the given radius into local ENU offsets `[east, north, up]`.
 *
 * - azimuth 0 -> north (`[0, +r, 0]` at horizon)
 * - azimuth 90 -> east (`[+r, 0, 0]` at horizon)
 * - azimuth 180 -> south (`[0, -r, 0]` at horizon)
 * - elevation 90 -> zenith (`[0, 0, +r]`)
 */
export function sunOffset(
  sun: SunPosition,
  radius: number,
): [east: number, north: number, up: number] {
  const az = sun.azimuth * DEG2RAD
  const el = sun.elevation * DEG2RAD
  const cosEl = Math.cos(el)
  return [
    radius * cosEl * Math.sin(az),
    radius * cosEl * Math.cos(az),
    radius * Math.sin(el),
  ]
}

/** Scales the vehicle up when zoomed out so it remains roughly `targetPx` long on screen. */
export function computeVehicleScale(
  vehicleLengthM: number,
  metersPerPixel: number,
  targetPx = DEFAULT_VEHICLE_TARGET_PX,
): number {
  if (vehicleLengthM <= 0 || metersPerPixel <= 0) return 1
  return Math.max(1, (targetPx * metersPerPixel) / vehicleLengthM)
}

/** Computes the sun dome radius in metres so it stays comfortably in view at any zoom. */
export function computeDomeRadius(
  metersPerPixel: number,
  targetPx = DEFAULT_DOME_TARGET_PX,
): number {
  if (metersPerPixel <= 0) return 60
  return Math.max(35, targetPx * metersPerPixel)
}

export interface SunLayerController extends maplibregl.CustomLayerInterface {
  setSample(sample: Sample | null): void
  setVehicle(vehicleId: VehicleId): void
  setTheme(theme: MapTheme): void
  /** Switches to the large, detailed vehicle for the roof view. */
  setCloseUp(closeUp: boolean): void
  dispose(): void
}

interface VehicleBuildResult {
  group: THREE.Group
  totalLength: number
}

function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (mesh.geometry) {
      geometries.add(mesh.geometry)
    }
    const mat = mesh.material
    if (Array.isArray(mat)) {
      for (const m of mat) materials.add(m)
    } else if (mat) {
      materials.add(mat)
    }
  })

  for (const g of geometries) g.dispose()
  for (const m of materials) m.dispose()
}

/**
 * Builds a bright, recognizable low-poly vehicle mesh in Three.js Y-up space:
 * `+X` = right, `+Y` = up (wheels touch Y = 0), `-Z` = forward.
 *
 * - car: coral red body, light roof, dark windows
 * - van: white body with teal wraparound band, light roof, dark windows
 * - bus: bright yellow body with red band, light roof + AC pod, dark windows
 * - jeepney: chrome silver body, red roof rack, colourful side stripes, dark windows
 */
/** Sets how large the walker looks on the map: they are shown as if this many metres long. */
const WALKER_SHOWN_M = 3.4

/** Someone walking with an umbrella, facing the way they go (-z). */
function buildWalkerMesh(Three: typeof THREE): VehicleBuildResult {
  const group = new Three.Group()
  const part = (geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number, tilt = 0): void => {
    const mesh = new Three.Mesh(geometry, new Three.MeshLambertMaterial({ color, side: Three.DoubleSide }))
    mesh.position.set(x, y, z)
    mesh.rotation.x = tilt
    group.add(mesh)
  }
  const skin = 0xb97a56
  part(new Three.CapsuleGeometry(0.085, 0.62, 4, 10), 0x22304f, -0.1, 0.42, -0.12, 0.32)
  part(new Three.CapsuleGeometry(0.085, 0.62, 4, 10), 0x22304f, 0.1, 0.42, 0.12, -0.32)
  part(new Three.CapsuleGeometry(0.19, 0.36, 6, 14), 0xec4e3f, 0, 1.05, 0)
  part(new Three.SphereGeometry(0.135, 16, 12), skin, 0, 1.52, 0)
  part(new Three.SphereGeometry(0.145, 16, 10, 0, Math.PI * 2, 0, Math.PI / 1.9), 0x2a1c16, 0, 1.54, 0.02)
  part(new Three.CapsuleGeometry(0.055, 0.46, 4, 8), skin, -0.25, 1.03, 0.06, -0.35)
  part(new Three.CapsuleGeometry(0.055, 0.3, 4, 8), skin, 0.24, 1.14, -0.1, 0.9)
  part(new Three.CylinderGeometry(0.014, 0.014, 0.95, 6), 0x3a3f47, 0.24, 1.6, -0.2)
  part(new Three.SphereGeometry(0.68, 20, 8, 0, Math.PI * 2, 0, Math.PI / 3), 0xf7c52b, 0.16, 1.62, -0.14)
  return { group, totalLength: WALKER_SHOWN_M }
}

function buildVehicleMesh(
  Three: typeof THREE,
  vehicle: Vehicle,
): VehicleBuildResult {
  const group = new Three.Group()
  const { width, length, height, openings, id } = vehicle
  if (id === 'walk') return buildWalkerMesh(Three)

  const bodyColors: Record<VehicleId, number> = {
    car: 0xec4e3f, // Coral red
    van: 0xf7f8fa, // Crisp white
    jeepney: 0xdbe4ee, // Bright chrome silver
    bus: 0xf7c52b, // Bright provincial yellow
    walk: 0xec4e3f,
  }

  const bodyMat = new Three.MeshLambertMaterial({ color: bodyColors[id] })
  const roofMat = new Three.MeshLambertMaterial({ color: 0xfcfbf7 })
  const wheelMat = new Three.MeshLambertMaterial({ color: 0x1e242b })
  const hubMat = new Three.MeshLambertMaterial({ color: 0xd0d7df })
  const windowMat = new Three.MeshLambertMaterial({ color: 0x162635 })
  const headlightMat = new Three.MeshBasicMaterial({ color: 0xfff8cf })
  const taillightMat = new Three.MeshBasicMaterial({ color: 0xd93025 })

  const wheelRadius = id === 'bus' ? 0.44 : 0.3
  const wheelWidth = id === 'bus' ? 0.28 : 0.2
  const clearance = id === 'bus' ? 0.42 : 0.26

  const beltHeight = Math.min(height * 0.48, 0.72)
  const upperHeight = Math.max(0.4, height - beltHeight)

  let frontOverhang = 0
  let rearOverhang = 0
  if (id === 'car') {
    frontOverhang = 0.85
    rearOverhang = 0.55
  } else if (id === 'jeepney') {
    frontOverhang = 1.05
    rearOverhang = 0.1
  } else if (id === 'van') {
    frontOverhang = 0.35
    rearOverhang = 0.15
  } else if (id === 'bus') {
    frontOverhang = 0.25
    rearOverhang = 0.25
  }

  const totalLength = length + frontOverhang + rearOverhang
  const bodyCenterZ = (rearOverhang - frontOverhang) / 2

  // Lower hull / body beltline
  const lowerGeom = new Three.BoxGeometry(width, beltHeight, totalLength)
  const lowerMesh = new Three.Mesh(lowerGeom, bodyMat)
  lowerMesh.position.set(0, clearance + beltHeight / 2, bodyCenterZ)
  group.add(lowerMesh)

  // Upper cabin box matching VEHICLES dimensions
  const cabinWidth = width * 0.96
  const cabinGeom = new Three.BoxGeometry(cabinWidth, upperHeight, length)
  const cabinMesh = new Three.Mesh(cabinGeom, bodyMat)
  cabinMesh.position.set(0, clearance + beltHeight + upperHeight / 2, 0)
  group.add(cabinMesh)

  // Light roof cap
  const roofThickness = id === 'bus' ? 0.13 : 0.09
  const roofLength = id === 'jeepney' ? length + 0.35 : length * 0.96
  const roofCenterZ = id === 'jeepney' ? -0.08 : 0
  const roofGeom = new Three.BoxGeometry(width * 0.94, roofThickness, roofLength)
  const roofMesh = new Three.Mesh(roofGeom, roofMat)
  roofMesh.position.set(0, clearance + height + roofThickness / 2, roofCenterZ)
  group.add(roofMesh)

  // Signature colour bands and details per vehicle class
  if (id === 'van') {
    const tealBandMat = new Three.MeshLambertMaterial({ color: 0x138d9c })
    const bandGeom = new Three.BoxGeometry(width + 0.04, beltHeight * 0.42, totalLength + 0.03)
    const bandMesh = new Three.Mesh(bandGeom, tealBandMat)
    bandMesh.position.set(0, clearance + beltHeight * 0.56, bodyCenterZ)
    group.add(bandMesh)
  } else if (id === 'bus') {
    const redBandMat = new Three.MeshLambertMaterial({ color: 0xd93025 })
    const bandGeom = new Three.BoxGeometry(width + 0.04, beltHeight * 0.44, totalLength + 0.03)
    const bandMesh = new Three.Mesh(bandGeom, redBandMat)
    bandMesh.position.set(0, clearance + beltHeight * 0.62, bodyCenterZ)
    group.add(bandMesh)

    // Light roof AC pod with subtle trim
    const acMat = new Three.MeshLambertMaterial({ color: 0xe4e8ec })
    const acGeom = new Three.BoxGeometry(width * 0.54, 0.24, length * 0.32)
    const acPod = new Three.Mesh(acGeom, acMat)
    acPod.position.set(0, clearance + height + roofThickness + 0.12, -length * 0.06)
    group.add(acPod)
  } else if (id === 'jeepney') {
    // Bright chrome bumper & front grille
    const chromeMat = new Three.MeshLambertMaterial({ color: 0xf0f4f8 })
    const bumperGeom = new Three.BoxGeometry(width * 1.04, 0.22, 0.18)
    const bumper = new Three.Mesh(bumperGeom, chromeMat)
    bumper.position.set(0, clearance + 0.14, -(length / 2 + frontOverhang + 0.06))
    group.add(bumper)

    // Red roof rack (side rails + front/rear crossbars)
    const rackMat = new Three.MeshLambertMaterial({ color: 0xd62828 })
    const rackY = clearance + height + roofThickness + 0.1
    const rackHalfW = width * 0.42
    const rackLen = length * 0.86
    const sideRailGeom = new Three.BoxGeometry(0.08, 0.14, rackLen)
    for (const sign of [-1, 1]) {
      const rail = new Three.Mesh(sideRailGeom, rackMat)
      rail.position.set(sign * rackHalfW, rackY, 0.05)
      group.add(rail)
    }
    const crossBarGeom = new Three.BoxGeometry(rackHalfW * 2 + 0.08, 0.12, 0.08)
    for (const zPos of [-rackLen / 2 + 0.05, 0.05, rackLen / 2 + 0.05]) {
      const bar = new Three.Mesh(crossBarGeom, rackMat)
      bar.position.set(0, rackY, zPos)
      group.add(bar)
    }

    // Colourful side stripes (crimson, gold, tropical blue) along both flanks
    const stripeColors = [0xe63946, 0xf4b41a, 0x1d84b5]
    const stripeH = (beltHeight * 0.62) / stripeColors.length
    const stripeLen = totalLength * 0.92
    const stripeGeom = new Three.BoxGeometry(width + 0.04, stripeH * 0.92, stripeLen)
    const baseY = clearance + beltHeight * 0.24
    for (let s = 0; s < stripeColors.length; s++) {
      const stripeMat = new Three.MeshLambertMaterial({ color: stripeColors[s] })
      const stripe = new Three.Mesh(stripeGeom, stripeMat)
      stripe.position.set(0, baseY + (s + 0.5) * stripeH, bodyCenterZ)
      group.add(stripe)
    }
  } else if (id === 'car') {
    // Subtle dark bumper strip so the coral red body pops cleanly
    const bumperMat = new Three.MeshLambertMaterial({ color: 0x2a313a })
    const bumperGeom = new Three.BoxGeometry(width + 0.02, 0.14, totalLength + 0.04)
    const bumper = new Three.Mesh(bumperGeom, bumperMat)
    bumper.position.set(0, clearance + 0.08, bodyCenterZ)
    group.add(bumper)
  }

  // Dark windows placed from VEHICLES.openings
  const winThickness = 0.05
  const cabinHalfW = cabinWidth / 2
  const cabinHalfL = length / 2

  for (const opening of openings) {
    const span = Math.max(0.08, opening.to - opening.from)
    const winH = Math.max(0.12, opening.top - opening.bottom)
    const midAlong = (opening.from + opening.to) / 2
    const midY = clearance + (opening.bottom + opening.top) / 2

    let geom: THREE.BoxGeometry
    let x = 0
    let z = 0

    if (opening.face === 'left' || opening.face === 'right') {
      geom = new Three.BoxGeometry(winThickness, winH, span)
      x = opening.face === 'left' ? -(cabinHalfW + 0.015) : cabinHalfW + 0.015
      z = -midAlong
    } else {
      geom = new Three.BoxGeometry(span, winH, winThickness)
      x = midAlong
      z = opening.face === 'front' ? -(cabinHalfL + 0.015) : cabinHalfL + 0.015
    }

    const winMesh = new Three.Mesh(geom, windowMat)
    winMesh.position.set(x, midY, z)
    group.add(winMesh)
  }

  // Four wheels with light hubcaps
  const wheelGeom = new Three.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 12)
  wheelGeom.rotateZ(Math.PI / 2)
  const hubGeom = new Three.CylinderGeometry(
    wheelRadius * 0.48,
    wheelRadius * 0.48,
    wheelWidth + 0.02,
    10,
  )
  hubGeom.rotateZ(Math.PI / 2)

  const frontAxleZ = -(length / 2 + frontOverhang * 0.55 - wheelRadius * 1.1)
  const rearAxleZ = length / 2 + rearOverhang * 0.45 - wheelRadius * 1.2
  const axleX = width / 2 - wheelWidth * 0.35

  const wheelPositions: Array<[number, number]> = [
    [-axleX, frontAxleZ],
    [axleX, frontAxleZ],
    [-axleX, rearAxleZ],
    [axleX, rearAxleZ],
  ]

  for (const [wx, wz] of wheelPositions) {
    const wheel = new Three.Mesh(wheelGeom, wheelMat)
    wheel.position.set(wx, wheelRadius, wz)
    group.add(wheel)

    const hub = new Three.Mesh(hubGeom, hubMat)
    hub.position.set(wx, wheelRadius, wz)
    group.add(hub)
  }

  // Headlights (-Z) and taillights (+Z)
  const frontZ = -(length / 2 + frontOverhang) - 0.015
  const rearZ = length / 2 + rearOverhang + 0.015
  const lightGeom = new Three.BoxGeometry(width * 0.22, 0.15, 0.05)
  const lightOffsetX = width * 0.32
  const lightY = clearance + beltHeight * 0.52

  for (const sign of [-1, 1]) {
    const head = new Three.Mesh(lightGeom, headlightMat)
    head.position.set(sign * lightOffsetX, lightY, frontZ)
    group.add(head)

    const tail = new Three.Mesh(lightGeom, taillightMat)
    tail.position.set(sign * lightOffsetX, lightY, rearZ)
    group.add(tail)
  }

  return { group, totalLength }
}

/**
 * Gives a detailed model plain matte paint. Its metal and gloss need a sky to reflect, which the
 * map does not have, and without one they turn grey.
 */
function paintForMap(Three: typeof THREE, root: THREE.Object3D): void {
  const painted = new Map<THREE.Material, THREE.Material>()
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    const shiny = mesh.material as THREE.MeshStandardMaterial
    let matte = painted.get(shiny)
    if (!matte) {
      matte = new Three.MeshLambertMaterial({
        name: shiny.name,
        color: shiny.color,
        map: shiny.map,
        vertexColors: shiny.vertexColors,
        side: shiny.side,
        transparent: shiny.transparent,
        opacity: shiny.opacity,
        depthWrite: shiny.depthWrite,
        emissive: shiny.color,
        emissiveMap: shiny.map,
        emissiveIntensity: 0.3,
      })
      painted.set(shiny, matte)
    }
    mesh.material = matte
  })
}

/** Computes the sun arc points (above horizon) and daytime hour dot positions for the PH day. */
function computeDayArcData(
  timeMs: number,
  lng: number,
  lat: number,
): {
  arcPoints: Array<[number, number, number]>
  hourDots: Array<[number, number, number]>
} {
  const phDayIndex = Math.floor((timeMs + PH_OFFSET_MS) / DAY_MS)
  const phMidnightUtc = phDayIndex * DAY_MS - PH_OFFSET_MS

  const arcPoints: Array<[number, number, number]> = []
  let prevPos: SunPosition | null = null

  for (let min = 0; min <= 24 * 60; min += ARC_SAMPLE_STEP_MIN) {
    const pos = sunPosition(phMidnightUtc + min * 60_000, lng, lat)

    if (prevPos && prevPos.elevation <= 0 && pos.elevation > 0) {
      const frac = -prevPos.elevation / (pos.elevation - prevPos.elevation)
      const crossPos = sunPosition(
        phMidnightUtc + (min - ARC_SAMPLE_STEP_MIN + frac * ARC_SAMPLE_STEP_MIN) * 60_000,
        lng,
        lat,
      )
      const [e, n, u] = sunOffset({ azimuth: crossPos.azimuth, elevation: 0 }, 1)
      arcPoints.push([e, Math.max(0, u), -n])
    } else if (prevPos && prevPos.elevation > 0 && pos.elevation <= 0) {
      const frac = prevPos.elevation / (prevPos.elevation - pos.elevation)
      const crossPos = sunPosition(
        phMidnightUtc + (min - ARC_SAMPLE_STEP_MIN + frac * ARC_SAMPLE_STEP_MIN) * 60_000,
        lng,
        lat,
      )
      const [e, n, u] = sunOffset({ azimuth: crossPos.azimuth, elevation: 0 }, 1)
      arcPoints.push([e, Math.max(0, u), -n])
    }

    if (pos.elevation > 0) {
      const [e, n, u] = sunOffset(pos, 1)
      arcPoints.push([e, u, -n])
    }
    prevPos = pos
  }

  const hourDots: Array<[number, number, number]> = []
  for (let hour = 0; hour < MAX_HOUR_DOTS; hour++) {
    const pos = sunPosition(phMidnightUtc + hour * 3_600_000, lng, lat)
    if (pos.elevation <= 0) continue
    const [e, n, u] = sunOffset(pos, 1)
    hourDots.push([e, u, -n])
  }

  return { arcPoints, hourDots }
}

/**
 * Creates a MapLibre 3D CustomLayer rendered with Three.js sharing MapLibre's WebGL2 context.
 * Draws the bright low-poly vehicle on terrain and the 3D sun dome (tube arc, hour dots,
 * fading sun-to-vehicle ray tube, and bright glowing sun).
 */
export function createSunLayer(
  Three: typeof THREE,
  maplibre: typeof maplibregl,
  initial: { vehicleId: VehicleId; theme: MapTheme; sample?: Sample | null },
): SunLayerController {
  let mapRef: maplibregl.Map | null = null
  let renderer: THREE.WebGLRenderer | null = null
  let scene: THREE.Scene | null = null
  let camera: THREE.Camera | null = null

  let vehicleRoot: THREE.Group | null = null
  let activeVehicleMesh: THREE.Group | null = null
  let activeVehicleLength = vehicleOf(initial.vehicleId).length

  let domeRoot: THREE.Group | null = null
  let sunDiscGroup: THREE.Group | null = null
  let sunRayMesh: THREE.Mesh | null = null
  let sunRayMat: THREE.ShaderMaterial | null = null
  let arcMesh: THREE.Mesh | null = null
  let arcMat: THREE.MeshBasicMaterial | null = null
  let hourDotMeshes: THREE.Mesh[] = []
  let hourDotMat: THREE.MeshBasicMaterial | null = null
  let horizonRingMat: THREE.MeshBasicMaterial | null = null
  let sunLight: THREE.DirectionalLight | null = null

  let currentSample: Sample | null = initial.sample ?? null
  let currentVehicleId: VehicleId = initial.vehicleId
  let currentTheme: MapTheme = initial.theme
  let cachedArcKey = ''
  let disposed = false
  let closeUp = false
  /** 0 is the normal size and 1 the close-up size; it glides between them. */
  let closeness = 0

  let shadowMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null
  let detailedBus: BusSystem | null = null
  let busRequested = false

  // Pre-allocated math objects so render() performs zero heap allocations per frame
  const modelMatrix = new Three.Matrix4()
  const mvpMatrix = new Three.Matrix4()
  const upAxis = new Three.Vector3(0, 1, 0)
  const sunDirVec = new Three.Vector3()
  const rayQuat = new Three.Quaternion()

  /** The Blender bus from the home page is only worth loading when the map is close enough to see it. */
  function syncDetailedBus(): void {
    const wanted = closeUp && currentVehicleId === 'bus'
    if (wanted && !busRequested) {
      busRequested = true
      import('@/landing/hero/bus')
        .then(({ loadProvincialBus }) => loadProvincialBus(Three))
        .then((bus) => {
          if (disposed || !vehicleRoot) {
            bus.dispose()
            return
          }
          paintForMap(Three, bus.group)
          detailedBus = bus
          vehicleRoot.add(bus.group)
          syncDetailedBus()
          mapRef?.triggerRepaint()
        })
        .catch(() => {
          // The simple bus stays; it shows the same thing.
        })
    }
    if (detailedBus) detailedBus.group.visible = wanted
    if (activeVehicleMesh) activeVehicleMesh.visible = !(wanted && detailedBus)
  }

  function updateShadow(sample: Sample, sun: SunPosition): void {
    if (!shadowMesh) return
    const vehicle = vehicleOf(currentVehicleId)
    const outline =
      closeUp && (sample.lit ?? sample.openSky ?? 1) > 0
        ? boxShadow(
            {
              width: vehicle.width,
              front: (currentVehicleId === 'walk' ? vehicle.length : activeVehicleLength) / 2,
              back: (currentVehicleId === 'walk' ? vehicle.length : activeVehicleLength) / 2,
              height: vehicle.height + 0.5,
            },
            sunVector(sun, sample.heading),
          )
        : []
    shadowMesh.visible = outline.length >= 3
    if (!shadowMesh.visible) return
    const position = shadowMesh.geometry.getAttribute('position') as THREE.BufferAttribute
    outline.forEach(([right, forward], i) => position.setXYZ(i, right, 0.03, -forward))
    position.needsUpdate = true
    shadowMesh.geometry.setDrawRange(0, (outline.length - 2) * 3)
  }

  function rebuildVehicle(): void {
    if (!vehicleRoot) return
    if (activeVehicleMesh) {
      vehicleRoot.remove(activeVehicleMesh)
      disposeObjectTree(activeVehicleMesh)
      activeVehicleMesh = null
    }
    const built = buildVehicleMesh(Three, vehicleOf(currentVehicleId))
    activeVehicleMesh = built.group
    activeVehicleLength = built.totalLength
    vehicleRoot.add(activeVehicleMesh)
    syncDetailedBus()
  }

  function applyThemeColors(): void {
    const isDark = currentTheme === 'dark'
    if (arcMat) {
      arcMat.color.setHex(isDark ? 0xffbf47 : 0xe88b14)
    }
    if (hourDotMat) {
      hourDotMat.color.setHex(isDark ? 0xffe08a : 0xb85e06)
    }
    if (horizonRingMat) {
      horizonRingMat.color.setHex(isDark ? 0x67a3b3 : 0x3b6e78)
    }
    if (sunRayMat) {
      sunRayMat.uniforms.uColorSun.value.setHex(isDark ? 0xffe484 : 0xffd257)
      sunRayMat.uniforms.uColorVehicle.value.setHex(isDark ? 0xf59e0b : 0xe5860d)
    }
  }

  function updateArcIfNeeded(sample: Sample): void {
    if (!domeRoot || !arcMat) return
    const phDay = Math.floor((sample.timeMs + PH_OFFSET_MS) / DAY_MS)
    const key = `${phDay}:${sample.lng.toFixed(1)}:${sample.lat.toFixed(1)}`
    if (key === cachedArcKey) return
    cachedArcKey = key

    const { arcPoints, hourDots } = computeDayArcData(sample.timeMs, sample.lng, sample.lat)

    // Replace the day-path tube mesh cleanly (runs only when day or coarse location changes)
    if (arcMesh) {
      domeRoot.remove(arcMesh)
      arcMesh.geometry.dispose()
      arcMesh = null
    }

    if (arcPoints.length >= 2) {
      const curvePoints = arcPoints.map(([x, y, z]) => new Three.Vector3(x, y, z))
      const curve = new Three.CatmullRomCurve3(curvePoints)
      const tubeGeom = new Three.TubeGeometry(curve, 64, ARC_TUBE_RADIUS, 6, false)
      arcMesh = new Three.Mesh(tubeGeom, arcMat)
      domeRoot.add(arcMesh)
    }

    // Position the pre-allocated pool of hour dots along the arc
    for (let i = 0; i < hourDotMeshes.length; i++) {
      const dot = hourDotMeshes[i]
      if (i < hourDots.length) {
        const [x, y, z] = hourDots[i]
        dot.position.set(x, y, z)
        dot.visible = true
      } else {
        dot.visible = false
      }
    }
  }

  function cleanup(): void {
    if (disposed) return
    disposed = true
    detailedBus?.dispose()
    detailedBus = null
    busRequested = false
    shadowMesh = null

    if (scene) {
      disposeObjectTree(scene)
      scene.clear()
      scene = null
    }
    if (renderer) {
      renderer.dispose()
      renderer = null
    }

    camera = null
    vehicleRoot = null
    activeVehicleMesh = null
    domeRoot = null
    sunDiscGroup = null
    sunRayMesh = null
    sunRayMat = null
    arcMesh = null
    arcMat = null
    hourDotMeshes = []
    hourDotMat = null
    horizonRingMat = null
    sunLight = null
    mapRef = null
    cachedArcKey = ''
  }

  const layer: SunLayerController = {
    id: SUN_LAYER_ID,
    type: 'custom',
    renderingMode: '3d',

    onAdd(map: maplibregl.Map, gl: WebGL2RenderingContext): void {
      disposed = false
      mapRef = map

      scene = new Three.Scene()
      camera = new Three.Camera()
      camera.matrixAutoUpdate = false

      // Bright hemisphere + directional light so vehicle colours stay vivid in both themes
      const hemi = new Three.HemisphereLight(0xffffff, 0x8ea0ad, 1.05)
      scene.add(hemi)

      sunLight = new Three.DirectionalLight(0xfff6dc, 0.9)
      sunLight.position.set(1, 2, 1)
      scene.add(sunLight)

      // Vehicle group (positioned at origin, rotated to heading, scaled with zoom)
      vehicleRoot = new Three.Group()
      scene.add(vehicleRoot)

      // Shadow on the road. Drawn first, before the vehicle, and never cut up by bumpy terrain.
      const shadowGeom = new Three.BufferGeometry()
      shadowGeom.setAttribute(
        'position',
        new Three.BufferAttribute(new Float32Array(MAX_SHADOW_POINTS * 3), 3),
      )
      const fan: number[] = []
      for (let i = 1; i < MAX_SHADOW_POINTS - 1; i++) fan.push(0, i, i + 1)
      shadowGeom.setIndex(fan)
      shadowMesh = new Three.Mesh(
        shadowGeom,
        new Three.MeshBasicMaterial({
          color: 0x0f1a38,
          opacity: 0.36,
          side: Three.DoubleSide,
          depthTest: false,
          depthWrite: false,
          // Blended by hand: marking it transparent would draw it after, and over, the vehicle
          blending: Three.CustomBlending,
          blendSrc: Three.SrcAlphaFactor,
          blendDst: Three.OneMinusSrcAlphaFactor,
          // Leave the canvas itself solid, or the page behind would shine through the shadow
          blendSrcAlpha: Three.ZeroFactor,
          blendDstAlpha: Three.OneFactor,
        }),
      )
      shadowMesh.renderOrder = -1
      shadowMesh.frustumCulled = false
      shadowMesh.visible = false
      vehicleRoot.add(shadowMesh)
      rebuildVehicle()

      // Unit-radius sun dome group (scaled each frame by domeRadius)
      domeRoot = new Three.Group()
      scene.add(domeRoot)

      // Subtle horizon ring tube at Y = 0
      const ringGeom = new Three.TorusGeometry(1, HORIZON_TUBE_RADIUS, 6, 72)
      ringGeom.rotateX(Math.PI / 2)
      horizonRingMat = new Three.MeshBasicMaterial({
        color: 0x3b6e78,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
      domeRoot.add(new Three.Mesh(ringGeom, horizonRingMat))

      // Material for day-path tube (~3 px wide)
      arcMat = new Three.MeshBasicMaterial({
        color: 0xe88b14,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })

      // Pool of 24 small hour dots sharing 1 geometry and 1 material
      const dotGeom = new Three.SphereGeometry(HOUR_DOT_RADIUS, 10, 8)
      hourDotMat = new Three.MeshBasicMaterial({
        color: 0xb85e06,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
      hourDotMeshes = []
      for (let i = 0; i < MAX_HOUR_DOTS; i++) {
        const dot = new Three.Mesh(dotGeom, hourDotMat)
        dot.visible = false
        domeRoot.add(dot)
        hourDotMeshes.push(dot)
      }

      // Fading sun-to-vehicle ray tube (~4 px wide), aligned along +Y from 0 (vehicle) to 1 (sun)
      const rayGeom = new Three.CylinderGeometry(
        RAY_TOP_RADIUS,
        RAY_BOTTOM_RADIUS,
        1,
        8,
        1,
        true,
      )
      rayGeom.translate(0, 0.5, 0)
      sunRayMat = new Three.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: Three.DoubleSide,
        uniforms: {
          uColorSun: { value: new Three.Color(0xffd257) },
          uColorVehicle: { value: new Three.Color(0xe5860d) },
        },
        vertexShader: `
          varying float vT;
          void main() {
            vT = clamp(position.y, 0.0, 1.0);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uColorSun;
          uniform vec3 uColorVehicle;
          varying float vT;
          void main() {
            vec3 col = mix(uColorVehicle, uColorSun, vT);
            float alpha = mix(0.06, 0.92, pow(vT, 0.85));
            gl_FragColor = vec4(col, alpha);
          }
        `,
      })
      sunRayMesh = new Three.Mesh(rayGeom, sunRayMat)
      sunRayMesh.visible = false
      domeRoot.add(sunRayMesh)

      // Bright glowing sun (luminous core + warm inner halo + soft outer glow)
      sunDiscGroup = new Three.Group()
      const coreGeom = new Three.SphereGeometry(0.056, 22, 16)
      const coreMat = new Three.MeshBasicMaterial({ color: 0xfff7cc })
      sunDiscGroup.add(new Three.Mesh(coreGeom, coreMat))

      const innerHaloGeom = new Three.SphereGeometry(0.088, 22, 16)
      const innerHaloMat = new Three.MeshBasicMaterial({
        color: 0xffbe2e,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
      sunDiscGroup.add(new Three.Mesh(innerHaloGeom, innerHaloMat))

      const outerGlowGeom = new Three.SphereGeometry(0.135, 22, 16)
      const outerGlowMat = new Three.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      })
      sunDiscGroup.add(new Three.Mesh(outerGlowGeom, outerGlowMat))
      domeRoot.add(sunDiscGroup)

      applyThemeColors()

      renderer = new Three.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl,
        antialias: true,
      })
      renderer.autoClear = false
    },

    render(_gl: WebGL2RenderingContext, options: maplibregl.CustomRenderMethodInput): void {
      if (
        disposed ||
        !mapRef ||
        !renderer ||
        !scene ||
        !camera ||
        !vehicleRoot ||
        !domeRoot ||
        !sunDiscGroup ||
        !sunRayMesh ||
        !arcMat ||
        !hourDotMat ||
        !currentSample
      ) {
        return
      }

      const { lng, lat, heading, timeMs } = currentSample

      let elevationM = 0
      try {
        if (mapRef.getTerrain()) {
          elevationM = mapRef.queryTerrainElevation([lng, lat]) ?? 0
        }
      } catch {
        elevationM = 0
      }

      const origin = maplibre.MercatorCoordinate.fromLngLat([lng, lat], elevationM)
      const meterScale = origin.meterInMercatorCoordinateUnits()
      const zoom = mapRef.getZoom()
      const metersPerPixel = 1 / (meterScale * 512 * Math.pow(2, zoom))

      // Vehicle heading & zoom-adaptive scale (~64 px long on screen)
      const { clientWidth, clientHeight } = mapRef.getContainer()
      const goal = closeUp ? 1 : 0
      if (closeness !== goal) {
        closeness += (goal - closeness) * 0.12
        if (Math.abs(goal - closeness) < 0.01) closeness = goal
        else mapRef.triggerRepaint()
      }
      const vehiclePx =
        DEFAULT_VEHICLE_TARGET_PX +
        (Math.min(CLOSE_VEHICLE_TARGET_PX, clientWidth * 0.52, clientHeight * 0.42) - DEFAULT_VEHICLE_TARGET_PX) * closeness
      const vScale = computeVehicleScale(activeVehicleLength, metersPerPixel, vehiclePx)
      vehicleRoot.scale.setScalar(vScale)
      vehicleRoot.rotation.set(0, -heading * DEG2RAD, 0)

      // Sun dome radius & day arc
      const domePx = Math.min(
        DEFAULT_DOME_TARGET_PX + (CLOSE_DOME_TARGET_PX - DEFAULT_DOME_TARGET_PX) * closeness,
        clientWidth * 0.36,
        clientHeight * (0.42 - 0.12 * closeness),
      )
      const domeRadius = computeDomeRadius(metersPerPixel, domePx)
      domeRoot.scale.setScalar(domeRadius)
      updateArcIfNeeded(currentSample)

      // Sun position on unit dome
      const sun = sunPosition(timeMs, lng, lat)
      const isAboveHorizon = sun.elevation > 0
      updateShadow(currentSample, sun)

      if (isAboveHorizon) {
        const [east, north, up] = sunOffset(sun, 1)
        const sx = east
        const sy = up
        const sz = -north

        sunDiscGroup.visible = true
        sunDiscGroup.position.set(sx, sy, sz)

        // Orient the pre-allocated fading ray tube from (0,0,0) to (sx, sy, sz)
        sunDirVec.set(sx, sy, sz).normalize()
        rayQuat.setFromUnitVectors(upAxis, sunDirVec)
        sunRayMesh.quaternion.copy(rayQuat)
        sunRayMesh.visible = (currentSample.lit ?? currentSample.openSky ?? 1) > 0

        arcMat.opacity = 0.88
        hourDotMat.opacity = 0.9
        if (sunLight) {
          sunLight.intensity = 1.0
          sunLight.position.set(sx * 10, sy * 10, sz * 10)
        }
      } else {
        sunDiscGroup.visible = false
        sunRayMesh.visible = false
        arcMat.opacity = 0.22
        hourDotMat.opacity = 0.22
        if (sunLight) {
          sunLight.intensity = 0.45
          sunLight.position.set(0, 10, 0)
        }
      }

      // Map Three.js local metres (+X East, +Y Up, +Z South) into MapLibre Mercator (+X East, +Y South, +Z Up).
      modelMatrix.set(
        meterScale,
        0,
        0,
        origin.x,
        0,
        0,
        meterScale,
        origin.y,
        0,
        meterScale,
        0,
        origin.z,
        0,
        0,
        0,
        1,
      )

      mvpMatrix
        .fromArray(options.defaultProjectionData.mainMatrix as unknown as number[])
        .multiply(modelMatrix)

      camera.projectionMatrix.copy(mvpMatrix)
      camera.matrixWorldInverse.identity()

      renderer.resetState()
      renderer.render(scene, camera)
    },

    onRemove(): void {
      cleanup()
    },

    setSample(sample: Sample | null): void {
      currentSample = sample
      mapRef?.triggerRepaint()
    },

    setVehicle(vehicleId: VehicleId): void {
      if (currentVehicleId === vehicleId) return
      currentVehicleId = vehicleId
      rebuildVehicle()
      mapRef?.triggerRepaint()
    },

    setTheme(theme: MapTheme): void {
      if (currentTheme === theme) return
      currentTheme = theme
      applyThemeColors()
      mapRef?.triggerRepaint()
    },

    setCloseUp(next: boolean): void {
      if (closeUp === next) return
      closeUp = next
      syncDetailedBus()
      mapRef?.triggerRepaint()
    },

    dispose(): void {
      cleanup()
    },
  }

  return layer
}
