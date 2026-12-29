import type * as THREE from 'three'
import {
  buildSeatedPersonGeometry,
  buildVehicleInterior,
  findBusDoorOpening,
  readCabinPalette,
} from '@/cabin/geometry'
import { VEHICLES } from '@/core/vehicles'
import {
  EXPOSURE_STEP_COLORS,
  type BusDemoState,
  type ExposureStep,
} from '../sunModel'

export const CABIN_FLOOR_Y = 0.88
export const WHEEL_RADIUS = 0.48
const BODY_BOTTOM_Y = 0.34
const SILL_Y = CABIN_FLOOR_Y + 0.75 // 1.63 m (matches VEHICLES.bus window bottom 0.75)
const ROOF_Y = CABIN_FLOOR_Y + VEHICLES.bus.height // 2.88 m
const ROOF_CROWN_Y = ROOF_Y + 0.16 // 3.04 m
const FRONT_AXLE_Z = -3.35
const REAR_AXLE_Z = 2.85

export interface BusSystem {
  group: THREE.Group
  updateExposure: (state: BusDemoState) => void
  updateMotion: (dt: number, speedMps: number, elapsedSec: number) => void
  dispose: () => void
}

function readExposureColorsFromCss(): Record<ExposureStep, string> {
  const result: Record<ExposureStep, string> = { ...EXPOSURE_STEP_COLORS }
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return result
  }
  const styles = getComputedStyle(document.documentElement)
  const steps: ExposureStep[] = [1, 2, 3, 4, 5]
  for (const step of steps) {
    const val = styles.getPropertyValue(`--exposure-${step}`).trim()
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(val)) {
      result[step] = val
    }
  }
  return result
}

function createDestinationTexture(Three: typeof THREE): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.fillStyle = '#141920'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  // Subtle recessed inner bezel
  ctx.strokeStyle = '#2B333E'
  ctx.lineWidth = 4
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16)

  // Crisp illuminated destination lettering ("CARAMOAN") — no company names or logos
  ctx.fillStyle = '#FFD36B'
  ctx.font = '800 54px "Bricolage Grotesque Variable", "Geist Variable", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('CARAMOAN', canvas.width / 2, canvas.height / 2 + 2)

  const tex = new Three.CanvasTexture(canvas)
  tex.colorSpace = Three.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * Builds a side lower-skirt shape (in Z-Y plane, extruded along X) with semicircular
 * wheel-arch cutouts and optional front boarding doorway cutout.
 */
function buildLowerSkirtGeometry(
  Three: typeof THREE,
  isRightSide: boolean,
  doorMinZ: number,
  doorMaxZ: number,
): THREE.BufferGeometry {
  const halfLen = VEHICLES.bus.length / 2 // 5.7
  const archR = 0.56
  const archY = WHEEL_RADIUS // 0.48
  const wallT = 0.085

  const shape = new Three.Shape()
  // Walk clockwise in (z, y) coordinates from front-bottom (-5.7, 0.34) to rear-bottom (+5.7, 0.34)
  shape.moveTo(-halfLen, BODY_BOTTOM_Y)

  // Front boarding door notch on right side
  if (isRightSide) {
    shape.lineTo(doorMinZ, BODY_BOTTOM_Y)
    shape.lineTo(doorMinZ, SILL_Y)
    shape.lineTo(doorMaxZ, SILL_Y)
    shape.lineTo(doorMaxZ, BODY_BOTTOM_Y)
  }

  // Front wheel arch cutout
  const fStart = FRONT_AXLE_Z - archR
  const fEnd = FRONT_AXLE_Z + archR
  shape.lineTo(fStart, BODY_BOTTOM_Y)
  shape.absarc(FRONT_AXLE_Z, archY, archR, Math.PI, 0, true)
  shape.lineTo(fEnd, BODY_BOTTOM_Y)

  // Rear wheel arch cutout
  const rStart = REAR_AXLE_Z - archR
  const rEnd = REAR_AXLE_Z + archR
  shape.lineTo(rStart, BODY_BOTTOM_Y)
  shape.absarc(REAR_AXLE_Z, archY, archR, Math.PI, 0, true)
  shape.lineTo(rEnd, BODY_BOTTOM_Y)

  shape.lineTo(halfLen, BODY_BOTTOM_Y)
  shape.lineTo(halfLen, SILL_Y)
  shape.lineTo(-halfLen, SILL_Y)
  shape.closePath()

  const geom = new Three.ExtrudeGeometry(shape, {
    depth: wallT,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 16,
  })
  // ExtrudeGeometry builds in XY plane (here X=z, Y=y) extruded along +Z.
  // Rotate +90 deg around Y so local X->-Z? Wait: rotating -PI/2 around Y maps (x, y, z) -> (-z, y, x)!
  // Let's map shapeX -> worldZ, shapeY -> worldY, extrudeZ -> worldX:
  // Rotate around Y by -PI/2: newX = -oldZ, newY = oldY, newZ = oldX!
  geom.rotateY(-Math.PI / 2)
  geom.translate(wallT / 2, 0, 0)
  geom.computeVertexNormals()
  return geom
}

/**
 * Builds an upper wall panel with exact rectangular window cutouts matching VEHICLES.bus.openings.
 */
function buildWindowedUpperWall(
  Three: typeof THREE,
  face: 'left' | 'right',
  wallThickness: number,
  yBottom: number,
  yTop: number,
): THREE.BufferGeometry {
  const halfLen = VEHICLES.bus.length / 2
  const shape = new Three.Shape()
  shape.moveTo(-halfLen, yBottom)
  shape.lineTo(halfLen, yBottom)
  shape.lineTo(halfLen, yTop)
  shape.lineTo(-halfLen, yTop)
  shape.closePath()

  const openings = VEHICLES.bus.openings.filter((o) => o.face === face)
  for (const o of openings) {
    // Convert vehicle y to Three.js z = -y
    const zMin = Math.max(-halfLen + 0.06, -o.to)
    const zMax = Math.min(halfLen - 0.06, -o.from)
    const oBot = Math.max(yBottom + 0.02, CABIN_FLOOR_Y + o.bottom)
    const oTop = Math.min(yTop - 0.04, CABIN_FLOOR_Y + o.top)
    if (zMax - zMin <= 0.04 || oTop - oBot <= 0.04) continue

    const hole = new Three.Path()
    hole.moveTo(zMin, oBot)
    hole.lineTo(zMax, oBot)
    hole.lineTo(zMax, oTop)
    hole.lineTo(zMin, oTop)
    hole.closePath()
    shape.holes.push(hole)
  }

  const geom = new Three.ExtrudeGeometry(shape, {
    depth: wallThickness,
    bevelEnabled: false,
    curveSegments: 4,
  })
  geom.rotateY(-Math.PI / 2)
  geom.translate(wallThickness / 2, 0, 0)
  geom.computeVertexNormals()
  return geom
}

/** Builds a detailed rotating bus wheel (contoured rubber tire, steel dish rim, hub, lug ring). */
function createWheelGroup(
  Three: typeof THREE,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  hubMat: THREE.Material,
  isDualRear: boolean,
  sideSign: -1 | 1,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const wheel = new Three.Group()
  const width = isDualRear ? 0.34 : 0.27

  // Tire tread cylinder + rounded sidewall tori
  const tireGeom = new Three.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, width, 24)
  tireGeom.rotateZ(Math.PI / 2)
  disposables.push(tireGeom)
  const tireMesh = new Three.Mesh(tireGeom, tireMat)
  tireMesh.castShadow = true
  tireMesh.receiveShadow = true
  wheel.add(tireMesh)

  const sidewallGeom = new Three.TorusGeometry(WHEEL_RADIUS - 0.07, 0.072, 10, 24)
  sidewallGeom.rotateY(Math.PI / 2)
  disposables.push(sidewallGeom)
  const outerWall = new Three.Mesh(sidewallGeom, tireMat)
  outerWall.position.x = sideSign * (width / 2 - 0.05)
  wheel.add(outerWall)

  // Steel rim barrel
  const rimGeom = new Three.CylinderGeometry(0.27, 0.27, width + 0.02, 18)
  rimGeom.rotateZ(Math.PI / 2)
  disposables.push(rimGeom)
  const rimMesh = new Three.Mesh(rimGeom, rimMat)
  wheel.add(rimMesh)

  // Central hub cap + visible lug markers so wheel rotation reads clearly
  const hubGeom = new Three.CylinderGeometry(0.11, 0.13, width + 0.07, 12)
  hubGeom.rotateZ(Math.PI / 2)
  disposables.push(hubGeom)
  const hubMesh = new Three.Mesh(hubGeom, hubMat)
  wheel.add(hubMesh)

  const lugGeom = new Three.CylinderGeometry(0.018, 0.018, 0.05, 6)
  lugGeom.rotateZ(Math.PI / 2)
  disposables.push(lugGeom)
  const lugInst = new Three.InstancedMesh(lugGeom, hubMat, 6)
  const lugDummy = new Three.Object3D()
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2
    lugDummy.position.set(
      sideSign * (width / 2 + 0.01),
      Math.cos(angle) * 0.18,
      Math.sin(angle) * 0.18,
    )
    lugDummy.updateMatrix()
    lugInst.setMatrixAt(i, lugDummy.matrix)
  }
  lugInst.instanceMatrix.needsUpdate = true
  wheel.add(lugInst)

  return wheel
}

export function createProvincialBus(Three: typeof THREE): BusSystem {
  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const root = new Three.Group()
  const bodyGroup = new Three.Group() // Heaves gently on suspension
  root.add(bodyGroup)

  const vehicle = VEHICLES.bus
  const hx = vehicle.width / 2 // 1.2
  const hy = vehicle.length / 2 // 5.7
  const door = findBusDoorOpening(vehicle)
  const doorMinZ = door ? -door.to : -5.4
  const doorMaxZ = door ? -door.from : -4.45

  // Shared PBR materials
  const bodyWhiteMat = track(
    new Three.MeshStandardMaterial({
      color: '#F3F1EA',
      roughness: 0.34,
      metalness: 0.12,
    }),
  )
  const bodyGreyMat = track(
    new Three.MeshStandardMaterial({
      color: '#AAB5C2',
      roughness: 0.42,
      metalness: 0.16,
    }),
  )
  const stripeRedMat = track(
    new Three.MeshStandardMaterial({
      color: '#C8252C',
      roughness: 0.32,
      metalness: 0.14,
    }),
  )
  const darkTrimMat = track(
    new Three.MeshStandardMaterial({
      color: '#1E232B',
      roughness: 0.62,
      metalness: 0.22,
    }),
  )
  const bumperMat = track(
    new Three.MeshStandardMaterial({
      color: '#2B313B',
      roughness: 0.56,
      metalness: 0.25,
    }),
  )
  const cutEdgeMat = track(
    new Three.MeshStandardMaterial({
      color: '#3A424E',
      roughness: 0.48,
      metalness: 0.35,
    }),
  )
  const glassMat = track(
    new Three.MeshPhysicalMaterial({
      color: '#C7E0F2',
      transparent: true,
      opacity: 0.22,
      roughness: 0.08,
      metalness: 0.05,
      reflectivity: 0.9,
      side: Three.DoubleSide,
      depthWrite: false,
    }),
  )
  const sideGlassMat = track(
    new Three.MeshPhysicalMaterial({
      color: '#B8D8EE',
      transparent: true,
      opacity: 0.14,
      roughness: 0.1,
      metalness: 0.05,
      side: Three.DoubleSide,
      depthWrite: false,
    }),
  )
  const headlightMat = track(
    new Three.MeshStandardMaterial({
      color: '#FFF9E2',
      emissive: '#FFE8A6',
      emissiveIntensity: 0.85,
      roughness: 0.15,
      metalness: 0.1,
    }),
  )
  const amberLightMat = track(
    new Three.MeshStandardMaterial({
      color: '#F49B1A',
      emissive: '#E57C0A',
      emissiveIntensity: 0.45,
      roughness: 0.25,
    }),
  )
  const tailLightMat = track(
    new Three.MeshStandardMaterial({
      color: '#C62026',
      emissive: '#8A1216',
      emissiveIntensity: 0.4,
      roughness: 0.28,
    }),
  )
  const tireMat = track(
    new Three.MeshStandardMaterial({
      color: '#1C1F24',
      roughness: 0.88,
      metalness: 0.05,
    }),
  )
  const rimMat = track(
    new Three.MeshStandardMaterial({
      color: '#BAC2CC',
      roughness: 0.34,
      metalness: 0.72,
    }),
  )
  const hubMat = track(
    new Three.MeshStandardMaterial({
      color: '#39404A',
      roughness: 0.45,
      metalness: 0.65,
    }),
  )
  const mirrorGlassMat = track(
    new Three.MeshStandardMaterial({
      color: '#DCE9F5',
      roughness: 0.08,
      metalness: 0.9,
    }),
  )
  const chassisMat = track(
    new Three.MeshStandardMaterial({
      color: '#1E2228',
      roughness: 0.82,
      metalness: 0.25,
    }),
  )

  // 1. Undercarriage / chassis box & dark wheel-well housings
  const chassisGeom = track(new Three.BoxGeometry(2.14, 0.46, vehicle.length - 0.3))
  const chassisMesh = new Three.Mesh(chassisGeom, chassisMat)
  chassisMesh.position.set(0, 0.6, 0)
  chassisMesh.castShadow = true
  chassisMesh.receiveShadow = true
  bodyGroup.add(chassisMesh)

  // 2. Sculpted side lower skirts (left & right with wheel arches & front-right door cutout)
  const leftSkirtGeom = track(buildLowerSkirtGeometry(Three, false, doorMinZ, doorMaxZ))
  const leftSkirt = new Three.Mesh(leftSkirtGeom, bodyWhiteMat)
  leftSkirt.position.x = -hx
  leftSkirt.castShadow = true
  leftSkirt.receiveShadow = true
  bodyGroup.add(leftSkirt)

  const rightSkirtGeom = track(buildLowerSkirtGeometry(Three, true, doorMinZ, doorMaxZ))
  const rightSkirt = new Three.Mesh(rightSkirtGeom, bodyWhiteMat)
  rightSkirt.position.x = hx
  rightSkirt.castShadow = true
  rightSkirt.receiveShadow = true
  bodyGroup.add(rightSkirt)

  // Light-grey lower rocker trim band (y = 0.36..0.86) on both sides, split cleanly around wheel arches & door
  const addSideStripeSeg = (
    xPos: number,
    z0: number,
    z1: number,
    y0: number,
    y1: number,
    mat: THREE.Material,
    outX = 0.056,
  ) => {
    const len = z1 - z0
    if (len <= 0.05) return
    const g = track(new Three.BoxGeometry(0.018, y1 - y0, len))
    const m = new Three.Mesh(g, mat)
    m.position.set(xPos + (xPos > 0 ? outX : -outX), (y0 + y1) / 2, (z0 + z1) / 2)
    m.castShadow = false
    m.receiveShadow = true
    bodyGroup.add(m)
  }

  for (const side of [-1, 1] as const) {
    const sx = side * hx
    // Lower light-grey rocker sections between wheel arches + dark rub rail molding
    if (side === -1) {
      addSideStripeSeg(sx, -hy + 0.08, FRONT_AXLE_Z - 0.58, 0.36, 0.88, bodyGreyMat, 0.060)
    } else {
      addSideStripeSeg(sx, -hy + 0.08, doorMinZ - 0.02, 0.36, 0.88, bodyGreyMat, 0.060)
      addSideStripeSeg(sx, doorMaxZ + 0.02, FRONT_AXLE_Z - 0.58, 0.36, 0.88, bodyGreyMat, 0.060)
    }
    addSideStripeSeg(sx, FRONT_AXLE_Z + 0.58, REAR_AXLE_Z - 0.58, 0.36, 0.88, bodyGreyMat, 0.060)
    addSideStripeSeg(sx, REAR_AXLE_Z + 0.58, hy - 0.08, 0.36, 0.88, bodyGreyMat, 0.060)

    // Subtle charcoal rub-rail & luggage-bay seam accents between axles
    addSideStripeSeg(sx, FRONT_AXLE_Z + 0.58, REAR_AXLE_Z - 0.58, 0.86, 0.90, darkTrimMat, 0.066)
    for (const seamZ of [-1.75, -0.25, 1.25]) {
      addSideStripeSeg(sx, seamZ - 0.014, seamZ + 0.014, 0.38, 0.86, darkTrimMat, 0.066)
    }

    // Sweeping crimson red livery along the side (curves sleekly up at rear, cleanly stops at front door)
    const zStart = side === -1 ? -hy + 0.04 : doorMaxZ + 0.03
    const sweepShape = new Three.Shape()
    sweepShape.moveTo(zStart, 1.19)
    sweepShape.lineTo(REAR_AXLE_Z - 0.5, 1.21)
    sweepShape.quadraticCurveTo(hy - 1.2, 1.25, hy - 0.04, 1.44)
    sweepShape.lineTo(hy - 0.04, 1.58)
    sweepShape.quadraticCurveTo(hy - 1.2, 1.44, REAR_AXLE_Z - 0.5, 1.41)
    sweepShape.lineTo(zStart, 1.39)
    sweepShape.closePath()
    const sweepGeom = track(
      new Three.ExtrudeGeometry(sweepShape, {
        depth: 0.022,
        bevelEnabled: false,
        curveSegments: 12,
      }),
    )
    sweepGeom.rotateY(-Math.PI / 2)
    sweepGeom.translate(0.011, 0, 0)
    const sweepMesh = new Three.Mesh(sweepGeom, stripeRedMat)
    sweepMesh.position.x = sx + side * 0.064
    sweepMesh.receiveShadow = true
    bodyGroup.add(sweepMesh)

    // Slim secondary red pinstripe below the main sweep
    addSideStripeSeg(sx, zStart, hy - 0.06, 1.09, 1.135, stripeRedMat, 0.062)

    // Dark rubber wheel-arch flares
    const flareGeom = track(new Three.TorusGeometry(0.57, 0.038, 8, 20, Math.PI))
    flareGeom.rotateY(Math.PI / 2)
    for (const axleZ of [FRONT_AXLE_Z, REAR_AXLE_Z]) {
      const flare = new Three.Mesh(flareGeom, darkTrimMat)
      flare.position.set(sx + side * 0.052, WHEEL_RADIUS, axleZ)
      bodyGroup.add(flare)
    }
  }

  // 3. Far-left upper wall with REAL narrow row windows & slim posts (intact!)
  const leftUpperGeom = track(buildWindowedUpperWall(Three, 'left', 0.08, SILL_Y, ROOF_Y))
  const leftUpperWall = new Three.Mesh(leftUpperGeom, bodyWhiteMat)
  leftUpperWall.position.x = -hx
  leftUpperWall.castShadow = true
  leftUpperWall.receiveShadow = true
  bodyGroup.add(leftUpperWall)

  // Left-side sliding-window dark frames, center vertical dividers, and subtle glass (instanced for low draw calls)
  const leftOpenings = vehicle.openings.filter((o) => o.face === 'left')
  const sealMatrices: THREE.Matrix4[] = []
  const divMatrices: THREE.Matrix4[] = []
  const paneMatrices: THREE.Matrix4[] = []
  const instDummy = new Three.Object3D()

  for (const o of leftOpenings) {
    const z0 = -o.to
    const z1 = -o.from
    const wLen = z1 - z0
    const yBot = CABIN_FLOOR_Y + o.bottom
    const yTop = CABIN_FLOOR_Y + o.top
    const wH = yTop - yBot
    const midZ = (z0 + z1) / 2
    const midY = (yBot + yTop) / 2

    instDummy.rotation.set(0, 0, 0)
    instDummy.scale.set(1, 1, wLen)
    instDummy.position.set(-hx - 0.01, yTop - 0.01, midZ)
    instDummy.updateMatrix()
    sealMatrices.push(instDummy.matrix.clone())

    instDummy.position.set(-hx - 0.01, yBot + 0.01, midZ)
    instDummy.updateMatrix()
    sealMatrices.push(instDummy.matrix.clone())

    if (wLen <= 0.9) {
      instDummy.scale.set(1, wH, 1)
      instDummy.position.set(-hx - 0.008, midY, midZ)
      instDummy.updateMatrix()
      divMatrices.push(instDummy.matrix.clone())
    }

    instDummy.scale.set(1, wH - 0.02, wLen - 0.02)
    instDummy.position.set(-hx, midY, midZ)
    instDummy.updateMatrix()
    paneMatrices.push(instDummy.matrix.clone())
  }

  if (sealMatrices.length > 0) {
    const g = track(new Three.BoxGeometry(0.03, 0.024, 1))
    const inst = new Three.InstancedMesh(g, darkTrimMat, sealMatrices.length)
    sealMatrices.forEach((m, i) => inst.setMatrixAt(i, m))
    inst.instanceMatrix.needsUpdate = true
    bodyGroup.add(inst)
  }
  if (divMatrices.length > 0) {
    const g = track(new Three.BoxGeometry(0.026, 1, 0.024))
    const inst = new Three.InstancedMesh(g, darkTrimMat, divMatrices.length)
    divMatrices.forEach((m, i) => inst.setMatrixAt(i, m))
    inst.instanceMatrix.needsUpdate = true
    bodyGroup.add(inst)
  }
  if (paneMatrices.length > 0) {
    const g = track(new Three.BoxGeometry(0.008, 1, 1))
    const inst = new Three.InstancedMesh(g, sideGlassMat, paneMatrices.length)
    paneMatrices.forEach((m, i) => inst.setMatrixAt(i, m))
    inst.instanceMatrix.needsUpdate = true
    bodyGroup.add(inst)
  }

  // Far-left rounded roof cant rail (so far edge looks sculpted, not paper-thin)
  const cantRailGeom = track(
    new Three.CylinderGeometry(0.14, 0.14, vehicle.length - 0.4, 10, 1, false, 0, Math.PI),
  )
  cantRailGeom.rotateX(Math.PI / 2)
  cantRailGeom.rotateZ(Math.PI / 2)
  const leftCantRail = new Three.Mesh(cantRailGeom, bodyWhiteMat)
  leftCantRail.position.set(-hx + 0.1, ROOF_Y + 0.02, 0)
  leftCantRail.castShadow = true
  bodyGroup.add(leftCantRail)

  // 4. Clean cutaway trim edge along viewer-side right sill & front/rear cutaway joints
  const rightCutEdgeGeom = track(new Three.BoxGeometry(0.11, 0.036, hy - doorMaxZ))
  const rightCutEdge = new Three.Mesh(rightCutEdgeGeom, cutEdgeMat)
  rightCutEdge.position.set(hx, SILL_Y + 0.015, (doorMaxZ + hy) / 2)
  bodyGroup.add(rightCutEdge)

  // 5. Front-right folding boarding door (neatly folded open at front & back jambs)
  const doorLeafGeom = track(new Three.BoxGeometry(0.045, 2.24, 0.24))
  const doorGlassGeom = track(new Three.BoxGeometry(0.052, 0.92, 0.16))
  for (const [zPos, rotY] of [
    [doorMinZ + 0.09, 0.42],
    [doorMaxZ - 0.09, -0.42],
  ] as const) {
    const leafGroup = new Three.Group()
    leafGroup.position.set(hx - 0.08, 1.48, zPos)
    leafGroup.rotation.y = rotY
    const leaf = new Three.Mesh(doorLeafGeom, bodyWhiteMat)
    leaf.castShadow = true
    leafGroup.add(leaf)
    const leafGlass = new Three.Mesh(doorGlassGeom, darkTrimMat)
    leafGlass.position.y = 0.48
    leafGroup.add(leafGlass)
    bodyGroup.add(leafGroup)
  }

  // Front-right corner A-pillar & narrow jamb ahead of the open door
  const rightFrontPillarGeom = track(new Three.BoxGeometry(0.1, ROOF_Y - SILL_Y, 0.32))
  const rightFrontPillar = new Three.Mesh(rightFrontPillarGeom, bodyWhiteMat)
  rightFrontPillar.position.set(hx, (SILL_Y + ROOF_Y) / 2, -hy + 0.16)
  rightFrontPillar.castShadow = true
  bodyGroup.add(rightFrontPillar)

  // 6. Sculpted rounded front fascia, raked panoramic windscreen, destination board, headlights, bumper, mirrors
  // Rounded lower front nose (smooth curved planform extruded vertically)
  const noseShape = new Three.Shape()
  const nw = hx + 0.04
  const nr = 0.26
  noseShape.moveTo(-nw, 0)
  noseShape.lineTo(-nw, 0.04)
  noseShape.quadraticCurveTo(-nw, 0.28, -nw + nr, 0.30)
  noseShape.lineTo(nw - nr, 0.30)
  noseShape.quadraticCurveTo(nw, 0.28, nw, 0.04)
  noseShape.lineTo(nw, 0)
  noseShape.closePath()

  const lowerNoseGeom = track(
    new Three.ExtrudeGeometry(noseShape, {
      depth: 1.24,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 3,
      curveSegments: 12,
    }),
  )
  lowerNoseGeom.rotateX(-Math.PI / 2)
  const lowerNose = new Three.Mesh(lowerNoseGeom, bodyWhiteMat)
  lowerNose.position.set(0, 0.36, -hy)
  lowerNose.castShadow = true
  lowerNose.receiveShadow = true
  bodyGroup.add(lowerNose)

  // Front crimson sweep accent wrapping smoothly across the rounded nose
  const frontRedGeom = track(
    new Three.ExtrudeGeometry(noseShape, {
      depth: 0.19,
      bevelEnabled: false,
      curveSegments: 14,
    }),
  )
  frontRedGeom.rotateX(-Math.PI / 2)
  frontRedGeom.scale(1.032, 1, 1.11)
  const frontRed = new Three.Mesh(frontRedGeom, stripeRedMat)
  frontRed.position.set(0, 1.20, -hy)
  bodyGroup.add(frontRed)

  // Front dark ventilation grille slats
  const grilleBackGeom = track(new Three.BoxGeometry(1.12, 0.32, 0.05))
  const grilleBack = new Three.Mesh(grilleBackGeom, darkTrimMat)
  grilleBack.position.set(0, 0.78, -hy - 0.295)
  bodyGroup.add(grilleBack)

  const slatGeom = track(new Three.BoxGeometry(1.04, 0.024, 0.03))
  for (let i = 0; i < 4; i++) {
    const slat = new Three.Mesh(slatGeom, rimMat)
    slat.position.set(0, 0.68 + i * 0.068, -hy - 0.315)
    bodyGroup.add(slat)
  }

  // Headlight pods + amber indicators + bumper fog lights + roof clearance markers
  const hlHousingGeom = track(new Three.BoxGeometry(0.56, 0.24, 0.07))
  const hlLensGeom = track(new Three.BoxGeometry(0.36, 0.18, 0.045))
  const indLensGeom = track(new Three.BoxGeometry(0.14, 0.18, 0.045))
  const fogLensGeom = track(new Three.CylinderGeometry(0.055, 0.055, 0.05, 10))
  fogLensGeom.rotateX(Math.PI / 2)
  const markerGeom = track(new Three.BoxGeometry(0.12, 0.045, 0.05))
  for (const side of [-1, 1] as const) {
    const hHousing = new Three.Mesh(hlHousingGeom, darkTrimMat)
    hHousing.position.set(side * 0.80, 0.80, -hy - 0.28)
    hHousing.rotation.y = -side * 0.10
    bodyGroup.add(hHousing)

    const lens = new Three.Mesh(hlLensGeom, headlightMat)
    lens.position.set(side * 0.74, 0.80, -hy - 0.308)
    lens.rotation.y = -side * 0.10
    bodyGroup.add(lens)

    const ind = new Three.Mesh(indLensGeom, amberLightMat)
    ind.position.set(side * 0.99, 0.80, -hy - 0.286)
    ind.rotation.y = -side * 0.22
    bodyGroup.add(ind)

    const fog = new Three.Mesh(fogLensGeom, headlightMat)
    fog.position.set(side * 0.84, 0.44, -hy - 0.36)
    bodyGroup.add(fog)

    const marker = new Three.Mesh(markerGeom, amberLightMat)
    marker.position.set(side * 0.94, 2.94, -hy - 0.10)
    bodyGroup.add(marker)
  }

  // Chunky wrap-around front bumper
  const frontBumperGeom = track(
    new Three.ExtrudeGeometry(noseShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2,
      curveSegments: 12,
    }),
  )
  frontBumperGeom.rotateX(-Math.PI / 2)
  frontBumperGeom.scale(1.04, 1, 1.22)
  const frontBumper = new Three.Mesh(frontBumperGeom, bumperMat)
  frontBumper.position.set(0, 0.32, -hy - 0.02)
  frontBumper.castShadow = true
  bodyGroup.add(frontBumper)

  // Raked panoramic one-piece windscreen + black surround + wipers
  const windTilt = -0.17 // tilted back cleanly (~10 deg)
  const windCenterY = 2.15
  const windCenterZ = -hy - 0.17

  // Black surround frame (top, bottom, left, right rails forming a real open windscreen aperture)
  const surroundGroup = new Three.Group()
  surroundGroup.position.set(0, windCenterY, windCenterZ)
  surroundGroup.rotation.x = windTilt
  bodyGroup.add(surroundGroup)

  const wsTopGeom = track(new Three.BoxGeometry(2.36, 0.11, 0.09))
  const wsTop = new Three.Mesh(wsTopGeom, darkTrimMat)
  wsTop.position.set(0, 0.56, 0)
  surroundGroup.add(wsTop)

  const wsBotGeom = track(new Three.BoxGeometry(2.36, 0.09, 0.09))
  const wsBot = new Three.Mesh(wsBotGeom, darkTrimMat)
  wsBot.position.set(0, -0.56, 0)
  surroundGroup.add(wsBot)

  const wsSideGeom = track(new Three.BoxGeometry(0.11, 1.22, 0.10))
  for (const side of [-1, 1] as const) {
    const pillar = new Three.Mesh(wsSideGeom, darkTrimMat)
    pillar.position.set(side * 1.14, 0, 0)
    pillar.castShadow = true
    surroundGroup.add(pillar)
  }

  // One-piece windscreen glass
  const wsGlassGeom = track(new Three.PlaneGeometry(2.18, 1.04))
  const wsGlass = new Three.Mesh(wsGlassGeom, glassMat)
  wsGlass.position.set(0, 0, -0.02)
  surroundGroup.add(wsGlass)

  // Twin wipers resting at base of windscreen
  const wiperGeom = track(new Three.BoxGeometry(0.68, 0.025, 0.025))
  for (const wx of [-0.52, 0.44]) {
    const wiper = new Three.Mesh(wiperGeom, darkTrimMat)
    wiper.position.set(wx, -0.44, -0.055)
    wiper.rotation.z = 0.09
    surroundGroup.add(wiper)
  }

  // Curved upper front roof brow housing the "CARAMOAN" destination board
  const browGeom = track(
    new Three.ExtrudeGeometry(noseShape, {
      depth: 0.38,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 3,
      curveSegments: 12,
    }),
  )
  browGeom.rotateX(-Math.PI / 2)
  const frontBrow = new Three.Mesh(browGeom, bodyWhiteMat)
  frontBrow.position.set(0, 2.66, -hy + 0.18)
  frontBrow.scale.set(1, 1, 0.92)
  frontBrow.castShadow = true
  bodyGroup.add(frontBrow)

  // Front roof strip over driver cab before cutaway starts
  const frontRoofCapGeom = track(new Three.BoxGeometry(vehicle.width + 0.04, 0.14, 0.72))
  const frontRoofCap = new Three.Mesh(frontRoofCapGeom, bodyWhiteMat)
  frontRoofCap.position.set(0, ROOF_Y + 0.08, -hy + 0.36)
  frontRoofCap.castShadow = true
  bodyGroup.add(frontRoofCap)

  // Clean cutaway edge along back of front brow
  const frontCutTrimGeom = track(new Three.BoxGeometry(vehicle.width + 0.06, 0.06, 0.04))
  const frontCutTrim = new Three.Mesh(frontCutTrimGeom, cutEdgeMat)
  frontCutTrim.position.set(0, ROOF_Y + 0.06, -hy + 0.72)
  bodyGroup.add(frontCutTrim)

  // Destination board ("CARAMOAN") recessed into the front brow
  const destTex = createDestinationTexture(Three)
  if (destTex) disposables.push(destTex)
  const destMat = track(
    new Three.MeshStandardMaterial({
      color: '#FFFFFF',
      map: destTex ?? undefined,
      emissive: '#FFE090',
      emissiveMap: destTex ?? undefined,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    }),
  )
  const destBoardGeom = track(new Three.PlaneGeometry(1.48, 0.25))
  const destBoard = new Three.Mesh(destBoardGeom, destMat)
  destBoard.position.set(0, 2.84, -hy - 0.14)
  destBoard.rotation.y = Math.PI
  bodyGroup.add(destBoard)

  // Tall bus side mirrors on bent tubular arms
  const armGeom = track(new Three.CylinderGeometry(0.014, 0.014, 0.42, 6))
  const mirrorHeadGeom = track(new Three.BoxGeometry(0.11, 0.34, 0.06))
  const mirrorFaceGeom = track(new Three.PlaneGeometry(0.09, 0.30))
  for (const side of [-1, 1] as const) {
    const arm = new Three.Mesh(armGeom, darkTrimMat)
    arm.position.set(side * (hx + 0.14), 2.38, -hy - 0.14)
    arm.rotation.z = side * 0.85
    arm.rotation.x = 0.45
    bodyGroup.add(arm)

    const mHead = new Three.Mesh(mirrorHeadGeom, darkTrimMat)
    mHead.position.set(side * (hx + 0.27), 2.22, -hy - 0.26)
    mHead.rotation.y = side * 0.22
    mHead.castShadow = true
    bodyGroup.add(mHead)

    const mFace = new Three.Mesh(mirrorFaceGeom, mirrorGlassMat)
    mFace.position.set(side * (hx + 0.27), 2.22, -hy - 0.228)
    mFace.rotation.y = side * 0.22
    bodyGroup.add(mFace)
  }

  // 7. Rounded rear cap with tail lights, rear bumper & cutaway trim
  const rearWallGeom = track(new Three.BoxGeometry(vehicle.width + 0.08, ROOF_CROWN_Y - BODY_BOTTOM_Y, 0.24))
  const rearWall = new Three.Mesh(rearWallGeom, bodyWhiteMat)
  rearWall.position.set(0, (ROOF_CROWN_Y + BODY_BOTTOM_Y) / 2, hy + 0.08)
  rearWall.castShadow = true
  rearWall.receiveShadow = true
  bodyGroup.add(rearWall)

  const rearBumperGeom = track(new Three.BoxGeometry(vehicle.width + 0.14, 0.22, 0.26))
  const rearBumper = new Three.Mesh(rearBumperGeom, bumperMat)
  rearBumper.position.set(0, 0.42, hy + 0.14)
  bodyGroup.add(rearBumper)

  const rearRedGeom = track(new Three.BoxGeometry(vehicle.width + 0.10, 0.20, 0.04))
  const rearRed = new Three.Mesh(rearRedGeom, stripeRedMat)
  rearRed.position.set(0, 1.34, hy + 0.20)
  bodyGroup.add(rearRed)

  const tailGeom = track(new Three.BoxGeometry(0.24, 0.38, 0.04))
  for (const side of [-1, 1] as const) {
    const tl = new Three.Mesh(tailGeom, tailLightMat)
    tl.position.set(side * 0.94, 0.96, hy + 0.205)
    bodyGroup.add(tl)
  }

  const rearCutTrim = new Three.Mesh(frontCutTrimGeom, cutEdgeMat)
  rearCutTrim.position.set(0, ROOF_Y + 0.06, hy - 0.04)
  bodyGroup.add(rearCutTrim)

  // 8. Invisible shadow casters for cutaway roof & viewer-side right upper wall
  // Light passes through the REAL right window openings and is blocked by the roof & window pillars!
  const invisibleShadowMat = track(
    new Three.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      side: Three.DoubleSide,
    }),
  )

  const roofShadowGeom = track(
    new Three.PlaneGeometry(vehicle.width + 0.06, vehicle.length),
  )
  roofShadowGeom.rotateX(-Math.PI / 2)
  const roofShadowCaster = new Three.Mesh(roofShadowGeom, invisibleShadowMat)
  roofShadowCaster.position.set(0, ROOF_Y, 0)
  roofShadowCaster.castShadow = true
  roofShadowCaster.receiveShadow = false
  bodyGroup.add(roofShadowCaster)

  const rightUpperShadowGeom = track(
    buildWindowedUpperWall(Three, 'right', 0.06, SILL_Y, ROOF_Y),
  )
  const rightUpperShadowCaster = new Three.Mesh(
    rightUpperShadowGeom,
    invisibleShadowMat,
  )
  rightUpperShadowCaster.position.x = hx
  rightUpperShadowCaster.castShadow = true
  rightUpperShadowCaster.receiveShadow = false
  bodyGroup.add(rightUpperShadowCaster)

  // 9. Bus cabin floor, ribbed aisle, steps, seats, dashboard & steering wheel (reusing cabin/geometry!)
  const cabinGroup = new Three.Group()
  cabinGroup.position.set(0, CABIN_FLOOR_Y, 0)
  bodyGroup.add(cabinGroup)

  const palette = readCabinPalette('light')
  const interior = buildVehicleInterior(Three, vehicle, palette)
  const interiorMat = track(
    new Three.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.08,
    }),
  )

  for (const row of interior.seatRows) {
    disposables.push(row.geometry)
    const mesh = new Three.Mesh(row.geometry, interiorMat)
    mesh.castShadow = true
    mesh.receiveShadow = true
    cabinGroup.add(mesh)
  }

  disposables.push(interior.fittingsGeom)
  const fittingsMesh = new Three.Mesh(interior.fittingsGeom, interiorMat)
  fittingsMesh.castShadow = true
  fittingsMesh.receiveShadow = true
  cabinGroup.add(fittingsMesh)

  // Dispose unused overhead rails (roof is cut away)
  for (const rail of interior.overheadRails) {
    rail.geometry.dispose()
  }

  // Cabin floor slab (with open front-right doorway stairwell & yellow-edged steps)
  const floorMat = track(
    new Three.MeshStandardMaterial({
      color: '#D5CEC2',
      roughness: 0.85,
      metalness: 0.04,
    }),
  )
  const aisleMat = track(
    new Three.MeshStandardMaterial({
      color: '#464C54',
      roughness: 0.76,
      metalness: 0.06,
    }),
  )
  const yellowStepMat = track(
    new Three.MeshStandardMaterial({
      color: '#E6B21E',
      roughness: 0.45,
      metalness: 0.1,
    }),
  )

  const mainFloorGeom = track(new Three.BoxGeometry(vehicle.width - 0.12, 0.05, vehicle.length - 0.12))
  const mainFloor = new Three.Mesh(mainFloorGeom, floorMat)
  mainFloor.position.set(0, -0.025, 0)
  mainFloor.receiveShadow = true
  cabinGroup.add(mainFloor)

  // Real bus aisle sits right of centre (3 seats left, 2 seats right -> aisle x ≈ +0.195)
  const aisleGeom = track(new Three.BoxGeometry(0.42, 0.012, 9.1))
  const aisleMesh = new Three.Mesh(aisleGeom, aisleMat)
  aisleMesh.position.set(0.195, 0.006, -0.1)
  aisleMesh.receiveShadow = true
  cabinGroup.add(aisleMesh)

  // Two descending boarding steps at the front-right door
  const stepLen = doorMaxZ - doorMinZ
  const stepMidZ = (doorMinZ + doorMaxZ) / 2
  for (let s = 0; s < 2; s++) {
    const stGeom = track(new Three.BoxGeometry(0.28, 0.05, stepLen))
    const st = new Three.Mesh(stGeom, aisleMat)
    st.position.set(hx - 0.24 + s * 0.14, -0.18 - s * 0.22, stepMidZ)
    st.receiveShadow = true
    cabinGroup.add(st)

    const edgeGeom = track(new Three.BoxGeometry(0.03, 0.02, stepLen))
    const edge = new Three.Mesh(edgeGeom, yellowStepMat)
    edge.position.set(hx - 0.10 + s * 0.14, -0.15 - s * 0.22, stepMidZ)
    cabinGroup.add(edge)
  }

  // 10. Instanced seated passengers (reusing buildSeatedPersonGeometry from src/cabin/geometry.ts!)
  const personGeom = track(buildSeatedPersonGeometry(Three))
  // Compute vertex normals on person geometry so PBR directional light & shadows sculpt each passenger
  personGeom.computeVertexNormals()
  const personMat = track(
    new Three.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.02,
    }),
  )
  // Subtle chromatic self-lift so shaded teal (--exposure-1) stays vividly legible inside real roof shadow
  personMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       totalEmissiveRadiance += diffuseColor.rgb * 0.22;`,
    )
  }

  const seats = vehicle.seats
  const passengerInstanced = new Three.InstancedMesh(
    personGeom,
    personMat,
    seats.length,
  )
  passengerInstanced.castShadow = true
  passengerInstanced.receiveShadow = true

  const dummy = new Three.Object3D()
  const tmpColor = new Three.Color()
  const driverColor = new Three.Color('#2B394A')
  for (let i = 0; i < seats.length; i++) {
    const seat = seats[i]
    // Subtle deterministic height/yaw variation so passengers feel human while fitting cleanly in seats
    const seed = Math.sin(i * 12.9898) * 43758.5453
    const frac = seed - Math.floor(seed)
    const scaleY = seat.isDriver ? 1.0 : 0.94 + frac * 0.10
    const yawJitter = seat.isDriver ? 0 : (frac - 0.5) * 0.08

    dummy.position.set(seat.x, 0, -seat.y)
    dummy.rotation.set(0, -(seat.facing * Math.PI) / 180 + yawJitter, 0)
    dummy.scale.set(1, scaleY, 1)
    dummy.updateMatrix()
    passengerInstanced.setMatrixAt(i, dummy.matrix)
    passengerInstanced.setColorAt(i, seat.isDriver ? driverColor : tmpColor.set(EXPOSURE_STEP_COLORS[1]))
  }
  passengerInstanced.instanceMatrix.needsUpdate = true
  if (passengerInstanced.instanceColor) {
    passengerInstanced.instanceColor.needsUpdate = true
  }
  cabinGroup.add(passengerInstanced)

  // 11. Four real rotating wheels mounted directly to root (stay planted on road Y = 0)
  const wheels: THREE.Group[] = []
  const wheelCoords: Array<[number, number, boolean, -1 | 1]> = [
    [-hx + 0.12, FRONT_AXLE_Z, false, -1],
    [hx - 0.12, FRONT_AXLE_Z, false, 1],
    [-hx + 0.14, REAR_AXLE_Z, true, -1],
    [hx - 0.14, REAR_AXLE_Z, true, 1],
  ]
  for (const [wx, wz, isDual, side] of wheelCoords) {
    const w = createWheelGroup(Three, tireMat, rimMat, hubMat, isDual, side, disposables)
    w.position.set(wx, WHEEL_RADIUS, wz)
    root.add(w)
    wheels.push(w)
  }

  let wheelAngle = 0
  let cssStepsCache: Record<ExposureStep, string> | null = null

  return {
    group: root,
    updateExposure(state) {
      if (!cssStepsCache) {
        cssStepsCache = readExposureColorsFromCss()
      }
      for (let i = 0; i < state.seats.length; i++) {
        const entry = state.seats[i]
        if (entry.seat.isDriver) {
          passengerInstanced.setColorAt(i, driverColor)
        } else {
          tmpColor.set(cssStepsCache[entry.step])
          passengerInstanced.setColorAt(i, tmpColor)
        }
      }
      if (passengerInstanced.instanceColor) {
        passengerInstanced.instanceColor.needsUpdate = true
      }
    },
    updateMotion(dt, speedMps, elapsedSec) {
      if (speedMps > 0.001) {
        // Bus drives forward along -Z -> wheels roll forward (rotate around -X)
        wheelAngle -= (speedMps * dt) / WHEEL_RADIUS
        for (const w of wheels) {
          w.rotation.x = wheelAngle
        }
        // Subtle organic road suspension heave & micro-roll
        bodyGroup.position.y = Math.sin(elapsedSec * 5.2) * 0.011 + Math.sin(elapsedSec * 11.4) * 0.004
        bodyGroup.rotation.z = Math.sin(elapsedSec * 2.8) * 0.003
        bodyGroup.rotation.x = Math.cos(elapsedSec * 3.9) * 0.0018
      } else {
        bodyGroup.position.y = 0
        bodyGroup.rotation.z = 0
        bodyGroup.rotation.x = 0
      }
    },
    dispose() {
      for (const item of disposables) {
        item.dispose()
      }
    },
  }
}
