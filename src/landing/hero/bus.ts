import type * as THREE from 'three'
import { VEHICLES } from '@/core/vehicles'
import { EXPOSURE_STEP_COLORS, type BusDemoState, type ExposureStep } from '../sunModel'

/** Made in Blender by models/bus.py. Sizes and windows match VEHICLES.bus. */
const BUS_MODEL_URL = '/landing/bus.glb.gz'
const CABIN_FLOOR_Y = 0.88
const WHEEL_RADIUS = 0.48
const WHEEL_X = 1.08
const FRONT_AXLE_Z = -3.35
const REAR_AXLE_Z = 2.85

export interface BusSystem {
  group: THREE.Group
  updateExposure: (state: BusDemoState) => void
  updateMotion: (dt: number, speedMps: number, elapsedSec: number) => void
  /** Gives paint, chrome and glass a sky to reflect. */
  setReflections: (texture: THREE.Texture) => void
  dispose: () => void
}

function readExposureColorsFromCss(): Record<ExposureStep, string> {
  const result: Record<ExposureStep, string> = { ...EXPOSURE_STEP_COLORS }
  const styles = getComputedStyle(document.documentElement)
  for (const step of [1, 2, 3, 4, 5] as const) {
    const value = styles.getPropertyValue(`--exposure-${step}`).trim()
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) result[step] = value
  }
  return result
}

async function fetchModel(): Promise<ArrayBuffer> {
  const response = await fetch(BUS_MODEL_URL)
  if (!response.ok || !response.body) throw new Error(`Bus model: ${response.status}`)
  const bytes = await response.arrayBuffer()
  // Some servers unpack .gz files themselves; a GLB starts with "glTF".
  if (new DataView(bytes).getUint32(0, true) === 0x46546c67) return bytes
  const unpacked = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(unpacked).arrayBuffer()
}

export async function loadProvincialBus(Three: typeof THREE): Promise<BusSystem> {
  const [{ GLTFLoader }, model] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    fetchModel(),
  ])
  const gltf = await new GLTFLoader().parseAsync(model, '')

  const materials = new Map<string, THREE.MeshStandardMaterial>()
  const geometries = new Set<THREE.BufferGeometry>()
  gltf.scene.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    const material = mesh.material as THREE.MeshStandardMaterial
    materials.set(material.name, material)
    geometries.add(mesh.geometry)
    if (material.map) material.map.anisotropy = 8
  })
  const glass = materials.get('glass')
  if (glass) glass.depthWrite = false

  /** The meshes of one named part, one for each material it uses. */
  const part = (name: string): THREE.Mesh[] => {
    const found: THREE.Mesh[] = []
    gltf.scene.getObjectByName(name)?.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) found.push(object as THREE.Mesh)
    })
    if (found.length === 0) throw new Error(`Bus model has no "${name}"`)
    return found
  }

  const root = new Three.Group()
  const body = new Three.Group() // moves gently on its springs
  root.add(body)

  for (const mesh of part('bus')) {
    const isGlass = mesh.material === glass
    mesh.castShadow = !isGlass // light comes in through the windows
    mesh.receiveShadow = !isGlass
    if (isGlass) mesh.renderOrder = 2
  }
  body.add(gltf.scene.getObjectByName('bus')!)

  const seats = VEHICLES.bus.seats
  const instances: THREE.InstancedMesh[] = []
  const copies = (mesh: THREE.Mesh, material: THREE.Material, count: number, parent: THREE.Group) => {
    const copy = new Three.InstancedMesh(mesh.geometry, material, count)
    copy.castShadow = true
    copy.receiveShadow = true
    copy.frustumCulled = false
    parent.add(copy)
    instances.push(copy)
    return copy
  }

  const place = new Three.Object3D()
  for (const mesh of part('seat')) {
    const copy = copies(mesh, mesh.material as THREE.Material, seats.length, body)
    seats.forEach((seat, i) => {
      place.position.set(seat.x, CABIN_FLOOR_Y, -seat.y)
      place.updateMatrix()
      copy.setMatrixAt(i, place.matrix)
    })
  }

  // Passengers glow slightly in their own colour, so teal still reads under the roof.
  const personMesh = part('person')[0]
  const personMaterial = (personMesh.material as THREE.MeshStandardMaterial).clone()
  personMaterial.roughness = 0.6
  personMaterial.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       totalEmissiveRadiance += diffuseColor.rgb * 0.3;`,
    )
  }
  const passengers = copies(personMesh, personMaterial, seats.length, body)
  const color = new Three.Color()
  const driverColor = new Three.Color('#3A4C66')
  seats.forEach((seat, i) => {
    const seed = Math.sin(i * 12.9898) * 43758.5453
    const vary = seat.isDriver ? 0.5 : seed - Math.floor(seed)
    place.position.set(seat.x, CABIN_FLOOR_Y, -seat.y)
    place.rotation.set(0, (vary - 0.5) * 0.14, 0)
    place.scale.set(1, 0.97 + vary * 0.09, 1)
    place.updateMatrix()
    passengers.setMatrixAt(i, place.matrix)
    passengers.setColorAt(i, driverColor)
  })

  // Wheels stay on the road while the body moves; both sides share one mesh, turned to face outwards.
  const wheels = (['wheel_front', 'wheel_rear'] as const).flatMap((name) =>
    part(name).map((mesh) => ({
      copy: copies(mesh, mesh.material as THREE.Material, 2, root),
      z: name === 'wheel_front' ? FRONT_AXLE_Z : REAR_AXLE_Z,
    })),
  )
  const turnWheels = (angle: number) => {
    place.scale.set(1, 1, 1)
    for (const { copy, z } of wheels) {
      for (const side of [0, 1]) {
        place.position.set(side === 0 ? WHEEL_X : -WHEEL_X, WHEEL_RADIUS, z)
        place.rotation.set(side === 0 ? angle : -angle, side * Math.PI, 0, 'YXZ')
        place.updateMatrix()
        copy.setMatrixAt(side, place.matrix)
      }
      copy.instanceMatrix.needsUpdate = true
    }
  }
  turnWheels(0)

  let wheelAngle = 0
  let stepColors: Record<ExposureStep, string> | null = null

  return {
    group: root,
    updateExposure(state) {
      stepColors ??= readExposureColorsFromCss()
      state.seats.forEach((entry, i) => {
        passengers.setColorAt(i, entry.seat.isDriver ? driverColor : color.set(stepColors![entry.step]))
      })
      if (passengers.instanceColor) passengers.instanceColor.needsUpdate = true
    },
    updateMotion(dt, speedMps, elapsedSec) {
      if (speedMps <= 0.001) {
        body.position.y = 0
        body.rotation.set(0, 0, 0)
        return
      }
      wheelAngle -= (speedMps * dt) / WHEEL_RADIUS
      turnWheels(wheelAngle)
      body.position.y = Math.sin(elapsedSec * 5.2) * 0.011 + Math.sin(elapsedSec * 11.4) * 0.004
      body.rotation.z = Math.sin(elapsedSec * 2.8) * 0.003
      body.rotation.x = Math.cos(elapsedSec * 3.9) * 0.0018
    },
    setReflections(texture) {
      const strength: Record<string, number> = { paint: 0.4, chrome: 1, glass: 1 }
      for (const [name, envMapIntensity] of Object.entries(strength)) {
        const material = materials.get(name)
        if (!material) continue
        if (!material.envMap) material.needsUpdate = true
        material.envMap = texture
        material.envMapIntensity = envMapIntensity
      }
    },
    dispose() {
      for (const copy of instances) copy.dispose()
      for (const geometry of geometries) geometry.dispose()
      for (const material of materials.values()) {
        material.map?.dispose()
        material.dispose()
      }
      personMaterial.dispose()
    },
  }
}
