import type * as THREE from 'three'
import {
  sunDirectionThree,
  type BusDemoState,
} from '../sunModel'
import { createProvincialBus, type BusSystem } from './bus'
import { createBicolLandscape, type LandscapeSystem } from './landscape'
import { loadMayonSystem, type MayonSystem } from './mayon'
import { createSkyDome, type SkySystem } from './sky'

export interface HeroSceneController {
  updateState: (state: BusDemoState) => void
  setReducedMotion: (reduced: boolean) => void
  getDrawCallCount: () => number
  dispose: () => void
}

export interface MountHeroOptions {
  container: HTMLElement
  initialState: BusDemoState
  reducedMotion: boolean
  onReady?: () => void
}

const DRIVE_SPEED_MPS = 7.4

/**
 * Dynamically imports Three.js and mounts the real-time 3D Bicol provincial bus hero scene.
 * Returns null if WebGL is unavailable so the static Mayon gradient fallback remains visible.
 */
export async function mountHeroScene(
  options: MountHeroOptions,
): Promise<HeroSceneController | null> {
  const Three = await import('three')

  const { container } = options
  const width = Math.max(1, container.clientWidth)
  const height = Math.max(1, container.clientHeight)
  const isPhone = width < 768

  let renderer: THREE.WebGLRenderer
  try {
    renderer = new Three.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    })
  } catch {
    return null
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
  renderer.setSize(width, height, false)
  renderer.outputColorSpace = Three.SRGBColorSpace
  renderer.toneMapping = Three.ACESFilmicToneMapping
  renderer.toneMappingExposure = options.initialState.sky.toneExposure
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = Three.PCFSoftShadowMap

  const canvas = renderer.domElement
  canvas.className = 'hero-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  container.appendChild(canvas)

  const scene = new Three.Scene()
  const fog = new Three.FogExp2(options.initialState.sky.fogColor, 0.0022)
  scene.fog = fog

  const camera = new Three.PerspectiveCamera(35, width / height, 0.4, 48000)

  // Lighting: true sun directional light with soft shadows + tropical hemisphere bounce
  const sunLight = new Three.DirectionalLight(
    options.initialState.sky.sunColor,
    options.initialState.sky.sunIntensity,
  )
  sunLight.castShadow = true
  const shadowSize = isPhone ? 1024 : 2048
  sunLight.shadow.mapSize.set(shadowSize, shadowSize)
  sunLight.shadow.camera.near = 2
  sunLight.shadow.camera.far = 55
  sunLight.shadow.camera.left = -9.5
  sunLight.shadow.camera.right = 9.5
  sunLight.shadow.camera.top = 9.5
  sunLight.shadow.camera.bottom = -9.5
  sunLight.shadow.bias = -0.00028
  sunLight.shadow.normalBias = 0.016
  scene.add(sunLight)
  scene.add(sunLight.target)
  sunLight.target.position.set(0, 1.4, 0)

  const hemiLight = new Three.HemisphereLight(
    options.initialState.sky.hemiSky,
    options.initialState.sky.hemiGround,
    options.initialState.sky.hemiIntensity,
  )
  scene.add(hemiLight)

  // Light bounced off the road and fields onto the side facing the viewer; casts no shadow
  const bounceLight = new Three.DirectionalLight('#FFFFFF', 1)
  bounceLight.position.set(14, 6, -12)
  scene.add(bounceLight)
  const white = new Three.Color('#FFFFFF')

  // Sky dome, provincial bus, and Bicol countryside
  const skySystem: SkySystem = createSkyDome(Three)
  scene.add(skySystem.mesh)

  const busSystem: BusSystem = createProvincialBus(Three)
  scene.add(busSystem.group)

  const landscapeSystem: LandscapeSystem = createBicolLandscape(Three, { isPhone })
  scene.add(landscapeSystem.group)

  let mayonSystem: MayonSystem | null = null
  const abortController = new AbortController()
  let disposed = false

  let currentState = options.initialState
  let reducedMotion = options.reducedMotion

  // Responsive camera base pose:
  // Desktop: low three-quarter front-right view, bus shifted right & lower so headline sits over open sky on left
  // Phone: bus framed clearly in lower half, headline sits in upper sky
  const camBasePos = new Three.Vector3()
  const camBaseLook = new Three.Vector3()

  const applyCameraLayout = (w: number, h: number) => {
    const aspect = w / Math.max(1, h)
    if (aspect < 0.85) {
      // Portrait phone: whole bus in the lower half with Mayon rising behind it
      camera.fov = 45
      camBasePos.set(28, 4.7, -21.4)
      camBaseLook.set(-0.4, 7, -0.55)
    } else {
      // Desktop widescreen: low 3/4 view, bus filling ~50% width in lower-center/right, headline on left over sky
      camera.fov = 34
      camBasePos.set(12.2, 4.05, -13.6)
      camBaseLook.set(-2.8, 2.3, 1.3)
    }
    camera.aspect = aspect
    camera.updateProjectionMatrix()
  }

  applyCameraLayout(width, height)

  // Pointer parallax drift
  let pointerTargetX = 0
  let pointerTargetY = 0
  let pointerSmoothX = 0
  let pointerSmoothY = 0

  const onPointerMove = (e: PointerEvent) => {
    if (reducedMotion) return
    const rect = container.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1
    pointerTargetX = Math.max(-1, Math.min(1, nx))
    pointerTargetY = Math.max(-1, Math.min(1, ny))
  }

  const onPointerLeave = () => {
    pointerTargetX = 0
    pointerTargetY = 0
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true })
  container.addEventListener('pointerleave', onPointerLeave, { passive: true })

  const applyStateToScene = (state: BusDemoState, elapsedSec: number) => {
    const sunThree = sunDirectionThree(state.sunDir)
    const sunDist = 26
    const elevClamped = Math.max(0.04, sunThree[1])
    sunLight.position.set(
      sunThree[0] * sunDist,
      elevClamped * sunDist,
      sunThree[2] * sunDist,
    )
    sunLight.color.set(state.sky.sunColor)
    sunLight.intensity = state.sky.sunIntensity

    // Half-white sky light keeps white paint white instead of blue-green
    hemiLight.color.set(state.sky.hemiSky).lerp(white, 0.55)
    hemiLight.groundColor.set(state.sky.hemiGround).lerp(white, 0.25)
    hemiLight.intensity = state.sky.hemiIntensity * 1.9
    bounceLight.color.set(state.sky.horizon).lerp(white, 0.5)
    bounceLight.intensity = 0.55 + state.sky.hemiIntensity * 0.6

    fog.color.set(state.sky.fogColor)
    renderer.toneMappingExposure = state.sky.toneExposure * 0.9

    skySystem.update(state.sky, sunThree, elapsedSec)
    busSystem.updateExposure(state)
    mayonSystem?.update(state.sky, sunThree, elapsedSec)
  }

  applyStateToScene(currentState, 0)

  // Load real Mayon DEM asynchronously
  loadMayonSystem(Three, abortController.signal)
    .then((loaded) => {
      if (disposed) {
        loaded?.dispose()
        return
      }
      if (loaded) {
        mayonSystem = loaded
        scene.add(loaded.group)
        const sunThree = sunDirectionThree(currentState.sunDir)
        loaded.update(currentState.sky, sunThree, elapsedSec)
        if (!rafId) renderFrame(0)
      }
    })
    .catch(() => {
      // Aborted on unmount or failed fetch — scene still renders cleanly
    })

  // Pause when off screen or tab hidden
  let isVisibleInViewport = true
  let isTabVisible = typeof document === 'undefined' ? true : !document.hidden
  let rafId = 0
  let lastNow = performance.now()
  let elapsedSec = 0

  const renderFrame = (dt: number) => {
    const speed = reducedMotion ? 0 : DRIVE_SPEED_MPS
    elapsedSec += dt

    if (!reducedMotion) {
      const damp = 1 - Math.exp(-4.5 * dt)
      pointerSmoothX += (pointerTargetX - pointerSmoothX) * damp
      pointerSmoothY += (pointerTargetY - pointerSmoothY) * damp
    } else {
      pointerSmoothX = 0
      pointerSmoothY = 0
    }

    camera.position.set(
      camBasePos.x + pointerSmoothX * 0.55,
      camBasePos.y - pointerSmoothY * 0.24,
      camBasePos.z - pointerSmoothX * 0.32,
    )
    camera.lookAt(
      camBaseLook.x + pointerSmoothX * 0.18,
      camBaseLook.y - pointerSmoothY * 0.08,
      camBaseLook.z,
    )

    const sunThree = sunDirectionThree(currentState.sunDir)
    skySystem.update(currentState.sky, sunThree, elapsedSec)
    mayonSystem?.update(currentState.sky, sunThree, elapsedSec)
    busSystem.updateMotion(dt, speed, elapsedSec)
    landscapeSystem.update(dt, speed, elapsedSec, currentState.sky, sunThree)

    renderer.render(scene, camera)
  }

  const loop = (now: number) => {
    if (disposed || !isVisibleInViewport || !isTabVisible) {
      rafId = 0
      return
    }
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000))
    lastNow = now
    renderFrame(dt)
    rafId = requestAnimationFrame(loop)
  }

  const syncLoopState = () => {
    if (disposed) return
    const shouldRun = isVisibleInViewport && isTabVisible
    if (shouldRun && !rafId) {
      lastNow = performance.now()
      rafId = requestAnimationFrame(loop)
    } else if (!shouldRun && rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
  }

  const onVisibilityChange = () => {
    isTabVisible = !document.hidden
    syncLoopState()
  }
  document.addEventListener('visibilitychange', onVisibilityChange)

  let intersectionObserver: IntersectionObserver | null = null
  if (typeof IntersectionObserver !== 'undefined') {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (!entry) return
        isVisibleInViewport = entry.isIntersecting
        syncLoopState()
      },
      { threshold: 0.01 },
    )
    intersectionObserver.observe(container)
  }

  let resizeObserver: ResizeObserver | null = null
  const handleResize = () => {
    if (disposed) return
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
    renderer.setSize(w, h, false)
    applyCameraLayout(w, h)
    renderFrame(0)
  }
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(container)
  } else {
    window.addEventListener('resize', handleResize)
  }

  // Render first frame immediately and notify React to fade canvas in
  renderFrame(0)
  options.onReady?.()
  syncLoopState()

  return {
    updateState(state) {
      currentState = state
      if (disposed) return
      applyStateToScene(state, elapsedSec)
      if (!rafId) {
        renderFrame(0)
      }
    },
    setReducedMotion(reduced) {
      reducedMotion = reduced
      if (!disposed && !rafId) {
        renderFrame(0)
      }
    },
    getDrawCallCount() {
      return renderer.info.render.calls
    },
    dispose() {
      disposed = true
      abortController.abort()
      if (rafId) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
      window.removeEventListener('pointermove', onPointerMove)
      container.removeEventListener('pointerleave', onPointerLeave)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (resizeObserver) {
        resizeObserver.disconnect()
      } else {
        window.removeEventListener('resize', handleResize)
      }
      intersectionObserver?.disconnect()

      skySystem.dispose()
      busSystem.dispose()
      landscapeSystem.dispose()
      mayonSystem?.dispose()
      renderer.dispose()
      if (canvas.parentElement === container) {
        container.removeChild(canvas)
      }
    },
  }
}
