import type * as THREE from 'three'
import { seatExposure } from '@/core/exposure'
import { sunPosition, sunVector } from '@/core/sun'
import type { Face, Sample, Seat, SunPosition, Vec3, Vehicle, VehicleId } from '@/core/types'
import { vehicleOf } from '@/core/vehicles'
import { exposureToStep } from '@/map/routeLayer'
import type { MapTheme } from '@/map/style'
import {
  CABIN_CAMERA_FOV_DEG,
  computeFittedCamera,
  computeFrontIndicator,
  computeSeatCamera,
  defaultCabinYaw,
  defaultZoomMode,
  nearestWallFaces,
  projectPointToViewport,
  seatFocusTargetThree,
  seatModeDefaultYaw,
  type CabinZoomMode,
  type FittedCameraParams,
  type FrontIndicatorState,
} from './camera'
import {
  buildActiveSeatOutline,
  buildCabinShell,
  buildSeatedPersonGeometry,
  buildVehicleInterior,
  pushThickOpeningFrame,
  readCabinPalette,
  type ShellBuildResult,
} from './geometry'
import { floorPatch, lightShaftFaces, sunEntersFace } from './light'
import { formatCabinStatus } from './status'

export {
  CABIN_CAMERA_FOV_DEG,
  CABIN_CAMERA_PITCH_RAD,
  CABIN_FIT_MARGIN_PX,
  CABIN_SEAT_PITCH_RAD,
  cabinCornersThree,
  computeFittedCamera,
  computeFrontIndicator,
  computeSeatCamera,
  defaultCabinYaw,
  defaultZoomMode,
  findAisleCenterX,
  nearestWallFaces,
  projectPointToViewport,
  seatFocusTargetThree,
  seatHeadAndLapThree,
  seatModeDefaultYaw,
  wholeVehicleToggleLabel,
  type CabinZoomMode,
  type FittedCameraParams,
  type FrontIndicatorState,
  type ProjectedViewportPoint,
} from './camera'

export {
  analyzeBusLayout,
  buildSeatedPersonGeometry,
  buildVehicleInterior,
  findBusDoorOpening,
  readCabinPalette,
  vehicleUpholsteryColor,
  type BusAisleLayout,
  type CabinPalette,
  type OverheadRailSpec,
  type SeatRowMeshSpec,
  type VehicleInteriorBuild,
} from './geometry'

const DEG2RAD = Math.PI / 180
const SEAT_EASE_MS = 280
const ALL_FACES: readonly Face[] = ['left', 'right', 'front', 'back']

function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()

  root.traverse((obj) => {
    const candidate = obj as {
      geometry?: THREE.BufferGeometry
      material?: THREE.Material | THREE.Material[]
    }
    if (candidate.geometry) {
      geometries.add(candidate.geometry)
    }
    if (Array.isArray(candidate.material)) {
      for (const m of candidate.material) materials.add(m)
    } else if (candidate.material) {
      materials.add(candidate.material)
    }
  })

  for (const g of geometries) g.dispose()
  for (const m of materials) m.dispose()
}

function toThree(p: Vec3): Vec3 {
  return [p[0], p[2], -p[1]]
}

function shortestAngleDelta(fromRad: number, toRad: number): number {
  let d = (toRad - fromRad) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}

export interface ProjectedLabelPoint {
  x: number
  y: number
  visible: boolean
}

export interface CabinSceneController {
  setVehicle(vehicleId: VehicleId, zoomMode?: CabinZoomMode): void
  setZoomMode(mode: CabinZoomMode): void
  setActiveSeat(seatId: string | null, animate?: boolean): string
  setTheme(theme: MapTheme): void
  setSample(sample: Sample | null): string
  setYaw(yawRad: number): void
  getYaw(): number
  resize(width: number, height: number): void
  pickSeat(offsetX: number, offsetY: number): string | null
  getFrontIndicator(): FrontIndicatorState
  getActiveSeatLabelPoint(): ProjectedLabelPoint
  /** Advances any active seat-camera easing transition; returns true while still moving. */
  stepTransition(nowMs: number): boolean
  render(): void
  dispose(): void
}

interface SeatTransition {
  fromTarget: Vec3
  toTarget: Vec3
  fromYaw: number
  toYaw: number
  startMs: number
  durationMs: number
}

interface LiveSeatRow {
  z: number
  x: number
  fadeAxis: 'z' | 'x'
  mesh: THREE.Mesh
  mat: THREE.MeshBasicMaterial
}

interface LiveOverheadRail {
  x: number
  mesh: THREE.Mesh
}

export function createCabinScene(
  Three: typeof THREE,
  canvas: HTMLCanvasElement,
  initial: {
    vehicleId: VehicleId
    activeSeatId: string | null
    zoomMode?: CabinZoomMode
    theme: MapTheme
    width: number
    height: number
  },
): CabinSceneController {
  let theme: MapTheme = initial.theme
  let palette = readCabinPalette(theme)
  let vehicle: Vehicle = vehicleOf(initial.vehicleId)
  let activeSeatId: string | null = initial.activeSeatId
  let zoomMode: CabinZoomMode =
    initial.vehicleId === 'car'
      ? 'whole'
      : (initial.zoomMode ?? defaultZoomMode(initial.vehicleId))
  let currentSample: Sample | null = null
  let userDraggedYaw = false
  let width = Math.max(1, initial.width)
  let height = Math.max(1, initial.height)

  const resolveActiveSeat = (): Seat | null => {
    if (activeSeatId) {
      const found = vehicle.seats.find((s) => s.id === activeSeatId)
      if (found) return found
    }
    return vehicle.seats.find((s) => !s.isDriver) ?? vehicle.seats[0] ?? null
  }

  let yaw =
    zoomMode === 'seat'
      ? seatModeDefaultYaw(vehicle, resolveActiveSeat())
      : defaultCabinYaw(initial.vehicleId)

  let currentSeatTarget: Vec3 = (() => {
    const s = resolveActiveSeat()
    return s ? seatFocusTargetThree(s) : [0, vehicle.height * 0.45, 0]
  })()
  let transition: SeatTransition | null = null
  let fittedCam: FittedCameraParams = computeFittedCamera(vehicle, yaw, width, height)

  const renderer = new Three.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'low-power',
  })
  renderer.outputColorSpace = Three.SRGBColorSpace
  renderer.toneMapping = Three.NoToneMapping
  renderer.autoClear = false
  renderer.setPixelRatio(
    typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
  )
  renderer.setSize(width, height, false)

  // Two-pass rendering:
  // 1. backdropScene: stage background, floor, warm yellow floor patches, very faint shafts (no depth write).
  // 2. foregroundScene: far walls + sky panes, seats, fittings, instanced unlit people, outlines.
  const backdropScene = new Three.Scene()
  backdropScene.background = new Three.Color(palette.stageBg)
  const foregroundScene = new Three.Scene()

  const camera = new Three.PerspectiveCamera(CABIN_CAMERA_FOV_DEG, width / height, 0.1, 140)

  const floorPatchMat = new Three.MeshBasicMaterial({
    color: palette.sunPatch,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    side: Three.DoubleSide,
  })
  const floorPatchBorderMat = new Three.LineBasicMaterial({
    color: palette.sunPatchBorder,
    transparent: true,
    opacity: 0.9,
  })
  const shaftMat = new Three.MeshBasicMaterial({
    color: palette.sunShaft,
    transparent: true,
    opacity: 0.06,
    depthWrite: false,
    side: Three.DoubleSide,
  })
  const litWindowBarMat = new Three.MeshBasicMaterial({
    color: palette.sunWindowOutline,
    side: Three.DoubleSide,
  })

  const floorPatchMesh = new Three.Mesh(new Three.BufferGeometry(), floorPatchMat)
  floorPatchMesh.renderOrder = 1
  floorPatchMesh.visible = false
  backdropScene.add(floorPatchMesh)

  const floorPatchBorder = new Three.LineSegments(
    new Three.BufferGeometry(),
    floorPatchBorderMat,
  )
  floorPatchBorder.renderOrder = 1
  floorPatchBorder.visible = false
  backdropScene.add(floorPatchBorder)

  const shaftMesh = new Three.Mesh(new Three.BufferGeometry(), shaftMat)
  shaftMesh.renderOrder = 2
  shaftMesh.visible = false
  backdropScene.add(shaftMesh)

  // Per-face sunlit amber window bars so near-wall amber bars can hide in "My seat"
  const litWindowBarsByFace: Record<Face, THREE.Mesh> = {
    left: new Three.Mesh(new Three.BufferGeometry(), litWindowBarMat),
    right: new Three.Mesh(new Three.BufferGeometry(), litWindowBarMat),
    front: new Three.Mesh(new Three.BufferGeometry(), litWindowBarMat),
    back: new Three.Mesh(new Three.BufferGeometry(), litWindowBarMat),
  }
  const litWindowHasGeom: Record<Face, boolean> = {
    left: false,
    right: false,
    front: false,
    back: false,
  }
  for (const face of ALL_FACES) {
    litWindowBarsByFace[face].renderOrder = 5
    litWindowBarsByFace[face].visible = false
    foregroundScene.add(litWindowBarsByFace[face])
  }

  const raycaster = new Three.Raycaster()
  const pointerNdc = new Three.Vector2()
  const tmpColor = new Three.Color()

  let shell: ShellBuildResult | null = null
  let interiorGroup: THREE.Group | null = null
  let liveSeatRows: LiveSeatRow[] = []
  let liveOverheadRails: LiveOverheadRail[] = []
  let peopleMesh: THREE.InstancedMesh | null = null
  let pickMesh: THREE.InstancedMesh | null = null
  let selectableSeatIds: string[] = []
  let activeOutline: ReturnType<typeof buildActiveSeatOutline> | null = null

  function updateVisibilityAndFading(): void {
    const [nearA, nearB] = nearestWallFaces(yaw)
    const isSeatMode = zoomMode === 'seat'

    if (shell) {
      for (const face of ALL_FACES) {
        const isNear = face === nearA || face === nearB
        const farWall = shell.farWallByFace[face]
        if (farWall) farWall.visible = !isNear
        const farSky = shell.farSkyByFace[face]
        if (farSky) farSky.visible = !isNear
        const farWin = shell.farWindowLinesByFace[face]
        if (farWin) farWin.visible = !isNear
        const farDiv = shell.farDividerLinesByFace[face]
        if (farDiv) farDiv.visible = !isNear

        // Whole view: thin outer outline stays on near walls; My seat: near walls completely hidden.
        const outer = shell.outerOutlineByFace[face]
        if (outer) outer.visible = isSeatMode ? !isNear : true

        // Sunlit amber outlines: both near and far in whole view; far only in My seat.
        litWindowBarsByFace[face].visible =
          litWindowHasGeom[face] && (!isSeatMode || !isNear)
      }
    }

    const camX = fittedCam.position[0]
    const camZ = fittedCam.position[2]
    const seatX = currentSeatTarget[0]
    const seatZ = currentSeatTarget[2]

    // Overhead rails: hide any rail that passes in front of the active passenger in "My seat"
    for (const rail of liveOverheadRails) {
      if (!isSeatMode) {
        rail.mesh.visible = true
      } else {
        const inFrontAlongX = (rail.x - seatX) * (camX - seatX) > -0.22
        const lookingDownAisle = Math.abs(camX - seatX) < 0.38
        rail.mesh.visible = !inFrontAlongX && !lookingDownAisle
      }
    }

    // Fade rows strictly between camera and active seat to ~25% opacity in "My seat";
    // people (peopleMesh) always remain 100% opaque with full exposure colours.
    for (const row of liveSeatRows) {
      let shouldFade = false
      if (isSeatMode) {
        if (row.fadeAxis === 'z') {
          const dRow = row.z - seatZ
          const dCam = camZ - seatZ
          shouldFade =
            Math.abs(dRow) > 0.25 &&
            dRow * dCam > 0 &&
            Math.abs(dRow) < Math.abs(dCam) + 0.4
        } else {
          const dRow = row.x - seatX
          const dCam = camX - seatX
          shouldFade = Math.abs(dRow) > 0.35 && dRow * dCam > 0
        }
      }

      if (shouldFade) {
        if (!row.mat.transparent) {
          row.mat.transparent = true
          row.mat.opacity = 0.25
          row.mat.depthWrite = false
          row.mat.needsUpdate = true
          row.mesh.renderOrder = 4
        }
      } else if (row.mat.transparent) {
        row.mat.transparent = false
        row.mat.opacity = 1
        row.mat.depthWrite = true
        row.mat.needsUpdate = true
        row.mesh.renderOrder = 3
      }
    }
  }

  function updateCamera(): void {
    if (zoomMode === 'seat') {
      fittedCam = computeSeatCamera(currentSeatTarget, yaw, width, height)
    } else {
      fittedCam = computeFittedCamera(vehicle, yaw, width, height)
    }

    camera.fov = fittedCam.fovDeg
    camera.aspect = fittedCam.aspect
    camera.zoom = fittedCam.zoom
    camera.position.set(
      fittedCam.position[0],
      fittedCam.position[1],
      fittedCam.position[2],
    )
    camera.lookAt(fittedCam.target[0], fittedCam.target[1], fittedCam.target[2])
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    updateVisibilityAndFading()
  }

  function syncActiveSeatOutline(): void {
    if (!activeOutline) return
    const seat = activeSeatId
      ? vehicle.seats.find((s) => s.id === activeSeatId)
      : undefined
    if (!seat) {
      activeOutline.group.visible = false
      return
    }
    activeOutline.group.position.set(seat.x, 0, -seat.y)
    activeOutline.group.rotation.y = -seat.facing * DEG2RAD
    activeOutline.group.visible = true
  }

  function rebuildVehicle(): void {
    if (shell) {
      backdropScene.remove(shell.floorGroup)
      foregroundScene.remove(shell.frameGroup)
      disposeObjectTree(shell.floorGroup)
      disposeObjectTree(shell.frameGroup)
      shell = null
    }
    if (interiorGroup) {
      foregroundScene.remove(interiorGroup)
      disposeObjectTree(interiorGroup)
      interiorGroup = null
      liveSeatRows = []
      liveOverheadRails = []
      peopleMesh = null
      pickMesh = null
      selectableSeatIds = []
    }
    if (activeOutline) {
      foregroundScene.remove(activeOutline.group)
      disposeObjectTree(activeOutline.group)
      activeOutline = null
    }

    shell = buildCabinShell(Three, vehicle, palette)
    backdropScene.add(shell.floorGroup)
    foregroundScene.add(shell.frameGroup)

    interiorGroup = new Three.Group()
    const { seatRows, fittingsGeom, overheadRails } = buildVehicleInterior(
      Three,
      vehicle,
      palette,
    )

    liveSeatRows = seatRows.map((spec) => {
      const mat = new Three.MeshBasicMaterial({ vertexColors: true })
      const mesh = new Three.Mesh(spec.geometry, mat)
      mesh.renderOrder = 3
      interiorGroup!.add(mesh)
      return {
        z: spec.z,
        x: spec.x,
        fadeAxis: spec.fadeAxis,
        mesh,
        mat,
      }
    })

    const fittingsMesh = new Three.Mesh(
      fittingsGeom,
      new Three.MeshBasicMaterial({ vertexColors: true }),
    )
    fittingsMesh.renderOrder = 3
    interiorGroup.add(fittingsMesh)

    const railMat = new Three.MeshBasicMaterial({ vertexColors: true })
    liveOverheadRails = overheadRails.map((spec) => {
      const mesh = new Three.Mesh(spec.geometry, railMat)
      mesh.renderOrder = 3
      interiorGroup!.add(mesh)
      return { x: spec.x, mesh }
    })

    // All seated people in ONE InstancedMesh (1 draw call, always 100% opaque exposure colours)
    const personGeom = buildSeatedPersonGeometry(Three, 0)
    const personMat = new Three.MeshBasicMaterial({ vertexColors: true })
    peopleMesh = new Three.InstancedMesh(personGeom, personMat, vehicle.seats.length)
    peopleMesh.renderOrder = 3

    const mat4 = new Three.Matrix4()
    const pos = new Three.Vector3()
    const quat = new Three.Quaternion()
    const euler = new Three.Euler()
    const scale = new Three.Vector3(1, 1, 1)
    const baseShadeColor = new Three.Color(palette.steps[1])

    const passengerSeats = vehicle.seats.filter((s) => !s.isDriver)
    selectableSeatIds = passengerSeats.map((s) => s.id)
    const hitGeom = new Three.BoxGeometry(0.36, 1.24, 0.5)
    hitGeom.translate(0, 0.62, -0.02)
    const hitMat = new Three.MeshBasicMaterial({ visible: false })
    pickMesh = new Three.InstancedMesh(hitGeom, hitMat, passengerSeats.length)

    let passIdx = 0
    for (let i = 0; i < vehicle.seats.length; i++) {
      const seat = vehicle.seats[i]
      pos.set(seat.x, 0, -seat.y)
      euler.set(0, -seat.facing * DEG2RAD, 0)
      quat.setFromEuler(euler)
      mat4.compose(pos, quat, scale)

      peopleMesh.setMatrixAt(i, mat4)
      peopleMesh.setColorAt(i, baseShadeColor)

      if (!seat.isDriver) {
        pickMesh.setMatrixAt(passIdx, mat4)
        passIdx++
      }
    }
    peopleMesh.instanceMatrix.needsUpdate = true
    if (peopleMesh.instanceColor) peopleMesh.instanceColor.needsUpdate = true
    pickMesh.instanceMatrix.needsUpdate = true
    pickMesh.computeBoundingSphere()

    interiorGroup.add(peopleMesh)
    interiorGroup.add(pickMesh)
    foregroundScene.add(interiorGroup)

    activeOutline = buildActiveSeatOutline(Three, vehicle, palette.activeOutline)
    foregroundScene.add(activeOutline.group)

    const targetSeat = resolveActiveSeat()
    if (targetSeat) {
      currentSeatTarget = seatFocusTargetThree(targetSeat)
    }
    transition = null

    updateCamera()
    syncActiveSeatOutline()
  }

  function clearSunlightGeometry(): void {
    floorPatchMesh.visible = false
    floorPatchBorder.visible = false
    shaftMesh.visible = false
    for (const face of ALL_FACES) {
      litWindowHasGeom[face] = false
      litWindowBarsByFace[face].visible = false
    }
  }

  function setGeometryPositions(
    target: THREE.Mesh | THREE.LineSegments,
    positions: number[],
  ): boolean {
    target.geometry.dispose()
    if (positions.length === 0) {
      target.geometry = new Three.BufferGeometry()
      target.visible = false
      return false
    }
    const geom = new Three.BufferGeometry()
    geom.setAttribute('position', new Three.Float32BufferAttribute(positions, 3))
    target.geometry = geom
    target.visible = true
    return true
  }

  function setAllPeopleShade(): void {
    if (!peopleMesh) return
    tmpColor.set(palette.steps[1])
    for (let i = 0; i < vehicle.seats.length; i++) {
      peopleMesh.setColorAt(i, tmpColor)
    }
    if (peopleMesh.instanceColor) peopleMesh.instanceColor.needsUpdate = true
  }

  function computeStatusForCurrentSample(): string {
    const sample = currentSample
    if (!sample) return ''
    if (sample.ferry) return 'On the ferry'
    const sun: SunPosition = sunPosition(sample.timeMs, sample.lng, sample.lat)
    const sunDir: Vec3 = sunVector(sun, sample.heading, sample.slope)
    const activeSeat = resolveActiveSeat()
    const activeExp = activeSeat ? seatExposure(vehicle, activeSeat, sunDir) : undefined
    return formatCabinStatus(sample, sun, sunDir, activeExp)
  }

  function applySample(sample: Sample | null): string {
    currentSample = sample
    if (!sample) {
      clearSunlightGeometry()
      setAllPeopleShade()
      if (shell) shell.skyMat.color.set(palette.skyDay)
      return ''
    }

    const sun: SunPosition = sunPosition(sample.timeMs, sample.lng, sample.lat)
    if (shell) {
      shell.skyMat.color.set(sun.elevation > 0 ? palette.skyDay : palette.skyNight)
    }

    if (sample.ferry) {
      clearSunlightGeometry()
      setAllPeopleShade()
      return 'On the ferry'
    }

    const sunDir: Vec3 = sunVector(sun, sample.heading, sample.slope)
    const activeSeat = resolveActiveSeat()
    const activeExp = activeSeat ? seatExposure(vehicle, activeSeat, sunDir) : undefined
    const openSky = sample.openSky ?? 1
    const statusText = formatCabinStatus(sample, sun, sunDir, activeExp)

    if (sun.elevation <= 0 || sunDir[2] <= 0 || openSky <= 0) {
      clearSunlightGeometry()
      setAllPeopleShade()
      return statusText
    }

    const patchTris: number[] = []
    const patchBorderPts: number[] = []
    const shaftTris: number[] = []
    const litBarsByFace: Record<Face, number[]> = {
      left: [],
      right: [],
      front: [],
      back: [],
    }

    for (const opening of vehicle.openings) {
      if (!sunEntersFace(opening.face, sunDir)) continue

      pushThickOpeningFrame(litBarsByFace[opening.face], opening, vehicle)

      const patch = floorPatch(opening, vehicle, sunDir)
      if (patch && patch.length >= 3) {
        const p0 = patch[0]
        for (let i = 1; i + 1 < patch.length; i++) {
          const p1 = patch[i]
          const p2 = patch[i + 1]
          patchTris.push(
            p0[0], 0.012, -p0[1],
            p1[0], 0.012, -p1[1],
            p2[0], 0.012, -p2[1],
          )
        }
        for (let i = 0; i < patch.length; i++) {
          const a = patch[i]
          const b = patch[(i + 1) % patch.length]
          patchBorderPts.push(a[0], 0.015, -a[1], b[0], 0.015, -b[1])
        }
      }

      const faces = lightShaftFaces(opening, vehicle, sunDir)
      if (faces) {
        for (const face of faces) {
          if (face.length < 3) continue
          const f0 = toThree(face[0])
          for (let i = 1; i + 1 < face.length; i++) {
            const f1 = toThree(face[i])
            const f2 = toThree(face[i + 1])
            shaftTris.push(
              f0[0], f0[1], f0[2],
              f1[0], f1[1], f1[2],
              f2[0], f2[1], f2[2],
            )
          }
        }
      }
    }

    setGeometryPositions(floorPatchMesh, patchTris)
    setGeometryPositions(floorPatchBorder, patchBorderPts)
    setGeometryPositions(shaftMesh, shaftTris)
    for (const face of ALL_FACES) {
      litWindowHasGeom[face] = setGeometryPositions(
        litWindowBarsByFace[face],
        litBarsByFace[face],
      )
    }
    updateVisibilityAndFading()

    if (peopleMesh) {
      for (let i = 0; i < vehicle.seats.length; i++) {
        const exposure = seatExposure(vehicle, vehicle.seats[i], sunDir) * openSky
        const step = exposureToStep(exposure)
        tmpColor.set(palette.steps[step])
        peopleMesh.setColorAt(i, tmpColor)
      }
      if (peopleMesh.instanceColor) peopleMesh.instanceColor.needsUpdate = true
    }

    return statusText
  }

  rebuildVehicle()

  return {
    setVehicle(vehicleId: VehicleId, nextZoomMode?: CabinZoomMode) {
      const next = vehicleOf(vehicleId)
      const resolvedMode: CabinZoomMode =
        vehicleId === 'car'
          ? 'whole'
          : (nextZoomMode ?? defaultZoomMode(vehicleId))
      if (next === vehicle && resolvedMode === zoomMode) return
      vehicle = next
      zoomMode = resolvedMode
      userDraggedYaw = false
      yaw =
        zoomMode === 'seat'
          ? seatModeDefaultYaw(vehicle, resolveActiveSeat())
          : defaultCabinYaw(vehicleId)
      rebuildVehicle()
      applySample(currentSample)
    },

    setZoomMode(nextMode: CabinZoomMode) {
      const resolved: CabinZoomMode = vehicle.id === 'car' ? 'whole' : nextMode
      if (resolved === zoomMode) return
      zoomMode = resolved
      userDraggedYaw = false
      transition = null
      const seat = resolveActiveSeat()
      if (seat) currentSeatTarget = seatFocusTargetThree(seat)
      yaw =
        zoomMode === 'seat'
          ? seatModeDefaultYaw(vehicle, seat)
          : defaultCabinYaw(vehicle.id)
      updateCamera()
    },

    setActiveSeat(seatId: string | null, animate = false): string {
      activeSeatId = seatId
      syncActiveSeatOutline()

      const targetSeat = resolveActiveSeat()
      if (targetSeat) {
        const nextTarget = seatFocusTargetThree(targetSeat)
        const desiredYaw =
          zoomMode === 'seat' && !userDraggedYaw
            ? seatModeDefaultYaw(vehicle, targetSeat)
            : yaw

        const moved =
          Math.hypot(
            nextTarget[0] - currentSeatTarget[0],
            nextTarget[1] - currentSeatTarget[1],
            nextTarget[2] - currentSeatTarget[2],
          ) > 1e-4 || Math.abs(shortestAngleDelta(yaw, desiredYaw)) > 1e-3

        if (zoomMode === 'seat' && animate && moved) {
          const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
          transition = {
            fromTarget: [currentSeatTarget[0], currentSeatTarget[1], currentSeatTarget[2]],
            toTarget: nextTarget,
            fromYaw: yaw,
            toYaw: yaw + shortestAngleDelta(yaw, desiredYaw),
            startMs: now,
            durationMs: SEAT_EASE_MS,
          }
        } else {
          transition = null
          currentSeatTarget = nextTarget
          yaw = desiredYaw
          if (zoomMode === 'seat') {
            updateCamera()
          }
        }
      }

      return computeStatusForCurrentSample()
    },

    setTheme(nextTheme: MapTheme) {
      theme = nextTheme
      palette = readCabinPalette(theme)
      backdropScene.background = new Three.Color(palette.stageBg)
      floorPatchMat.color.set(palette.sunPatch)
      floorPatchBorderMat.color.set(palette.sunPatchBorder)
      shaftMat.color.set(palette.sunShaft)
      litWindowBarMat.color.set(palette.sunWindowOutline)
      rebuildVehicle()
      applySample(currentSample)
    },

    setSample(sample: Sample | null): string {
      return applySample(sample)
    },

    setYaw(nextYaw: number) {
      userDraggedYaw = true
      transition = null
      yaw = nextYaw
      updateCamera()
    },

    getYaw() {
      return yaw
    },

    resize(nextWidth: number, nextHeight: number) {
      const w = Math.max(1, Math.round(nextWidth))
      const h = Math.max(1, Math.round(nextHeight))
      if (w === width && h === height) return
      width = w
      height = h
      renderer.setSize(width, height, false)
      updateCamera()
    },

    pickSeat(offsetX: number, offsetY: number): string | null {
      if (!pickMesh || width <= 0 || height <= 0) return null
      pointerNdc.set((offsetX / width) * 2 - 1, -(offsetY / height) * 2 + 1)
      raycaster.setFromCamera(pointerNdc, camera)
      const hits = raycaster.intersectObject(pickMesh, false)
      if (hits.length === 0) return null
      const id = hits[0].instanceId
      if (typeof id !== 'number') return null
      return selectableSeatIds[id] ?? null
    },

    getFrontIndicator(): FrontIndicatorState {
      return computeFrontIndicator(vehicle, fittedCam, width, height, zoomMode)
    },

    getActiveSeatLabelPoint(): ProjectedLabelPoint {
      const seat = activeSeatId
        ? vehicle.seats.find((s) => s.id === activeSeatId)
        : undefined
      if (!seat) {
        return { x: 0, y: 0, visible: false }
      }
      const projected = projectPointToViewport(
        [seat.x, 1.32, -seat.y],
        fittedCam,
        width,
        height,
      )
      if (!projected.inFront) {
        return { x: 0, y: 0, visible: false }
      }
      return {
        x: Math.max(32, Math.min(width - 32, projected.x)),
        y: Math.max(22, Math.min(height - 10, projected.y)),
        visible: true,
      }
    },

    stepTransition(nowMs: number): boolean {
      if (!transition) return false
      const t = Math.min(1, Math.max(0, (nowMs - transition.startMs) / transition.durationMs))
      const eased = 1 - (1 - t) ** 3
      currentSeatTarget = [
        transition.fromTarget[0] + (transition.toTarget[0] - transition.fromTarget[0]) * eased,
        transition.fromTarget[1] + (transition.toTarget[1] - transition.fromTarget[1]) * eased,
        transition.fromTarget[2] + (transition.toTarget[2] - transition.fromTarget[2]) * eased,
      ]
      yaw = transition.fromYaw + (transition.toYaw - transition.fromYaw) * eased
      updateCamera()
      if (t >= 1) {
        transition = null
        return false
      }
      return true
    },

    render() {
      renderer.render(backdropScene, camera)
      renderer.render(foregroundScene, camera)
    },

    dispose() {
      if (shell) {
        disposeObjectTree(shell.floorGroup)
        disposeObjectTree(shell.frameGroup)
        shell = null
      }
      if (interiorGroup) {
        disposeObjectTree(interiorGroup)
        interiorGroup = null
        liveSeatRows = []
        liveOverheadRails = []
        peopleMesh = null
        pickMesh = null
      }
      if (activeOutline) {
        disposeObjectTree(activeOutline.group)
        activeOutline = null
      }
      floorPatchMesh.geometry.dispose()
      floorPatchMat.dispose()
      floorPatchBorder.geometry.dispose()
      floorPatchBorderMat.dispose()
      shaftMesh.geometry.dispose()
      shaftMat.dispose()
      for (const face of ALL_FACES) {
        litWindowBarsByFace[face].geometry.dispose()
      }
      litWindowBarMat.dispose()
      renderer.dispose()
    },
  }
}
