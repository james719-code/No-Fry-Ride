import { useCallback, useEffect, useRef, useState } from 'react'
import { sunPosition, sunVector } from '@/core/sun'
import type { Sample, VehicleId } from '@/core/types'
import { interpolateSample, type PlaybackFrameListener } from '@/hooks/usePlayback'
import type { MapTheme } from '@/map/style'
import { createCabinScene, type CabinSceneController } from './scene'
import { cabinHeading, formatCabinStatus } from './status'

export interface CabinViewProps {
  vehicleId: VehicleId
  samples: readonly Sample[]
  activeSeatId: string | null
  activeSeatLabel?: 'You' | 'Best'
  subscribePlayback: (listener: PlaybackFrameListener) => () => void
  getExactIndex: () => number
  onSelectSeat: (seatId: string) => void
}

const STATUS_THROTTLE_MS = 1000
const DRAG_SENSITIVITY_RAD_PER_PX = 0.0085
const DRAG_THRESHOLD_PX = 5

function detectTheme(): MapTheme {
  if (typeof document !== 'undefined') {
    if (document.documentElement.classList.contains('dark')) return 'dark'
    if (document.documentElement.classList.contains('light')) return 'light'
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'light'
}

function isWebGLSupported(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    return Boolean(gl)
  } catch {
    return false
  }
}

function computeStatusForSample(sample: Sample | null): string {
  if (!sample) return ''
  if (sample.ferry) return 'On the ferry'
  const sun = sunPosition(sample.timeMs, sample.lng, sample.lat)
  const dir = sunVector(sun, sample.heading)
  return formatCabinStatus(sample, sun, dir)
}

export function CabinView({
  vehicleId,
  samples,
  activeSeatId,
  activeSeatLabel = 'Best',
  subscribePlayback,
  getExactIndex,
  onSelectSeat,
}: CabinViewProps) {
  const hasSamples = samples.length > 0
  const [webglAvailable, setWebglAvailable] = useState<boolean>(isWebGLSupported)
  const [nearScreen, setNearScreen] = useState<boolean>(
    () => typeof IntersectionObserver === 'undefined',
  )

  const sectionRef = useRef<HTMLElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const statusLineRef = useRef<HTMLParagraphElement | null>(null)
  const frontLabelRef = useRef<HTMLSpanElement | null>(null)
  const seatBadgeRef = useRef<HTMLSpanElement | null>(null)

  const controllerRef = useRef<CabinSceneController | null>(null)
  const rafIdRef = useRef<number | null>(null)
  const dirtyRef = useRef<boolean>(false)

  // Latest props in refs so playback & pointer callbacks never cause React re-renders
  const vehicleIdRef = useRef(vehicleId)
  const samplesRef = useRef(samples)
  const activeSeatIdRef = useRef(activeSeatId)
  const onSelectSeatRef = useRef(onSelectSeat)
  const getExactIndexRef = useRef(getExactIndex)
  const lastIndexRef = useRef<number>(-1)

  // Status text throttling (at most once per second)
  const lastStatusWriteMsRef = useRef<number>(0)
  const pendingStatusTextRef = useRef<string | null>(null)
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Pointer drag state (horizontal turntable only)
  const dragRef = useRef<{
    pointerId: number | null
    startX: number
    startYaw: number
    moved: boolean
  }>({
    pointerId: null,
    startX: 0,
    startYaw: 0,
    moved: false,
  })

  useEffect(() => {
    vehicleIdRef.current = vehicleId
    samplesRef.current = samples
    activeSeatIdRef.current = activeSeatId
    onSelectSeatRef.current = onSelectSeat
    getExactIndexRef.current = getExactIndex
  }, [vehicleId, samples, activeSeatId, onSelectSeat, getExactIndex])

  const writeStatusThrottled = useCallback((nextText: string, forceImmediate = false) => {
    const el = statusLineRef.current
    if (!el) return
    if (el.textContent === nextText && pendingStatusTextRef.current === null) return

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const elapsed = now - lastStatusWriteMsRef.current

    if (forceImmediate || lastStatusWriteMsRef.current === 0 || elapsed >= STATUS_THROTTLE_MS) {
      if (statusTimerRef.current !== null) {
        clearTimeout(statusTimerRef.current)
        statusTimerRef.current = null
      }
      pendingStatusTextRef.current = null
      el.textContent = nextText
      lastStatusWriteMsRef.current = now
      return
    }

    pendingStatusTextRef.current = nextText
    if (statusTimerRef.current === null) {
      statusTimerRef.current = setTimeout(() => {
        statusTimerRef.current = null
        const pending = pendingStatusTextRef.current
        pendingStatusTextRef.current = null
        if (pending !== null && statusLineRef.current) {
          statusLineRef.current.textContent = pending
          lastStatusWriteMsRef.current =
            typeof performance !== 'undefined' ? performance.now() : Date.now()
        }
      }, Math.max(0, STATUS_THROTTLE_MS - elapsed))
    }
  }, [])

  const syncOverlayLabels = useCallback(() => {
    const ctrl = controllerRef.current
    if (!ctrl) return

    const frontLabel = frontLabelRef.current
    if (frontLabel) {
      const pt = ctrl.getFrontLabelPoint()
      frontLabel.style.top = '0px'
      frontLabel.style.left = '0px'
      frontLabel.style.opacity = pt.visible ? '1' : '0'
      frontLabel.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0) translate(-50%, -50%)`
    }

    const seatBadge = seatBadgeRef.current
    if (seatBadge) {
      const pt = ctrl.getActiveSeatLabelPoint()
      seatBadge.style.top = '0px'
      seatBadge.style.left = '0px'
      seatBadge.style.opacity = pt.visible ? '1' : '0'
      seatBadge.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0) translate(-50%, -100%)`
    }
  }, [])

  const scheduleRender = useCallback(() => {
    dirtyRef.current = true
    if (rafIdRef.current !== null) return
    if (typeof requestAnimationFrame !== 'function') {
      const ctrl = controllerRef.current
      if (ctrl && dirtyRef.current) {
        dirtyRef.current = false
        ctrl.render()
        syncOverlayLabels()
      }
      return
    }
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null
      if (!dirtyRef.current) return
      dirtyRef.current = false
      const ctrl = controllerRef.current
      if (!ctrl) return
      ctrl.render()
      syncOverlayLabels()
    })
  }, [syncOverlayLabels])

  const applySampleAtIndex = useCallback(
    (exactIndex: number, force = false) => {
      if (!force && Math.abs(exactIndex - lastIndexRef.current) <= 1e-6) return
      lastIndexRef.current = exactIndex

      const sample = interpolateSample(samplesRef.current, exactIndex)
      const ctrl = controllerRef.current
      if (ctrl) {
        const text = ctrl.setSample(sample)
        writeStatusThrottled(text, force)
        scheduleRender()
      } else {
        writeStatusThrottled(computeStatusForSample(sample), force)
      }
    },
    [scheduleRender, writeStatusThrottled],
  )

  // Observe proximity to viewport before dynamically loading Three.js
  useEffect(() => {
    if (!webglAvailable || !hasSamples || nearScreen) return
    if (typeof IntersectionObserver === 'undefined') return
    const target = sectionRef.current
    if (!target) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearScreen(true)
          observer.disconnect()
        }
      },
      { rootMargin: '200px 0px' },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [webglAvailable, hasSamples, nearScreen])

  // Dynamically import Three.js once a plan exists and the cabin view is near the screen
  useEffect(() => {
    if (!webglAvailable || !nearScreen || !hasSamples) return
    const canvas = canvasRef.current
    const stage = stageRef.current
    if (!canvas || !stage) return

    let cancelled = false
    let ctrl: CabinSceneController | null = null
    let resizeObserver: ResizeObserver | null = null
    let themeObserver: MutationObserver | null = null
    let colorSchemeMq: MediaQueryList | null = null

    const onContextLost = (event: Event) => {
      event.preventDefault()
    }
    canvas.addEventListener('webglcontextlost', onContextLost)

    const onThemeChange = () => {
      if (!ctrl) return
      ctrl.setTheme(detectTheme())
      scheduleRender()
    }

    async function init() {
      try {
        const Three = await import('three')
        if (cancelled) return

        const rect = stage!.getBoundingClientRect()
        const initialW = rect.width > 0 ? rect.width : 340
        const initialH = rect.height > 0 ? rect.height : 260

        ctrl = createCabinScene(Three, canvas!, {
          vehicleId: vehicleIdRef.current,
          activeSeatId: activeSeatIdRef.current,
          theme: detectTheme(),
          width: initialW,
          height: initialH,
        })
        controllerRef.current = ctrl

        const initialIdx = getExactIndexRef.current()
        lastIndexRef.current = initialIdx
        const initialSample = interpolateSample(samplesRef.current, initialIdx)
        const text = ctrl.setSample(initialSample)
        writeStatusThrottled(text, true)

        ctrl.render()
        syncOverlayLabels()

        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver((entries) => {
            const entry = entries[0]
            if (!entry || !ctrl) return
            const { width: w, height: h } = entry.contentRect
            if (w > 0 && h > 0) {
              ctrl.resize(w, h)
              scheduleRender()
            }
          })
          resizeObserver.observe(stage!)
        }

        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
          colorSchemeMq = window.matchMedia('(prefers-color-scheme: dark)')
          colorSchemeMq.addEventListener('change', onThemeChange)
        }
        if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
          themeObserver = new MutationObserver(onThemeChange)
          themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class'],
          })
        }
      } catch {
        if (!cancelled) {
          setWebglAvailable(false)
        }
      }
    }

    void init()

    return () => {
      cancelled = true
      canvas.removeEventListener('webglcontextlost', onContextLost)
      resizeObserver?.disconnect()
      themeObserver?.disconnect()
      colorSchemeMq?.removeEventListener('change', onThemeChange)

      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      if (statusTimerRef.current !== null) {
        clearTimeout(statusTimerRef.current)
        statusTimerRef.current = null
      }
      if (ctrl) {
        ctrl.dispose()
        if (controllerRef.current === ctrl) {
          controllerRef.current = null
        }
      }
    }
  }, [webglAvailable, nearScreen, hasSamples, scheduleRender, syncOverlayLabels, writeStatusThrottled])

  // Sync vehicle changes without re-creating the WebGL context
  useEffect(() => {
    const ctrl = controllerRef.current
    if (!ctrl) return
    ctrl.setVehicle(vehicleId)
    applySampleAtIndex(getExactIndexRef.current(), true)
  }, [vehicleId, applySampleAtIndex])

  // Sync active seat outline changes
  useEffect(() => {
    const ctrl = controllerRef.current
    if (!ctrl) return
    ctrl.setActiveSeat(activeSeatId)
    scheduleRender()
  }, [activeSeatId, scheduleRender])

  // Sync new trip samples
  useEffect(() => {
    if (samples.length === 0) return
    applySampleAtIndex(getExactIndexRef.current(), true)
  }, [samples, applySampleAtIndex])

  // Subscribe to imperative playback frames (zero React state updates per frame)
  useEffect(() => {
    if (samples.length === 0) return
    applySampleAtIndex(getExactIndex(), true)
    return subscribePlayback((exactIndex) => {
      applySampleAtIndex(exactIndex, false)
    })
  }, [subscribePlayback, getExactIndex, samples, applySampleAtIndex])

  if (!webglAvailable || samples.length === 0) return null

  const initialSample = interpolateSample(samples, getExactIndex()) ?? samples[0]
  const initialStatus = computeStatusForSample(initialSample)

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const ctrl = controllerRef.current
    if (!ctrl) return
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startYaw: ctrl.getYaw(),
      moved: false,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current
    if (drag.pointerId !== event.pointerId) return
    const ctrl = controllerRef.current
    if (!ctrl) return

    const dx = event.clientX - drag.startX
    if (!drag.moved && Math.abs(dx) >= DRAG_THRESHOLD_PX) {
      drag.moved = true
    }
    if (drag.moved) {
      ctrl.setYaw(drag.startYaw - dx * DRAG_SENSITIVITY_RAD_PER_PX)
      scheduleRender()
    }
  }

  function handlePointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current
    if (drag.pointerId !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }

    const wasClick = !drag.moved
    drag.pointerId = null
    drag.moved = false

    if (wasClick) {
      const ctrl = controllerRef.current
      if (!ctrl) return
      const rect = event.currentTarget.getBoundingClientRect()
      const seatId = ctrl.pickSeat(
        event.clientX - rect.left,
        event.clientY - rect.top,
      )
      if (seatId) {
        onSelectSeatRef.current(seatId)
      }
    }
  }

  function handlePointerCancel(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current
    if (drag.pointerId !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    drag.pointerId = null
    drag.moved = false
  }

  function handleCanvasKeyDown(event: React.KeyboardEvent<HTMLCanvasElement>) {
    const ctrl = controllerRef.current
    if (!ctrl) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      ctrl.setYaw(ctrl.getYaw() + 0.16)
      scheduleRender()
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      ctrl.setYaw(ctrl.getYaw() - 0.16)
      scheduleRender()
    }
  }

  const heading = cabinHeading(vehicleId)

  return (
    <section
      ref={sectionRef}
      aria-label={heading}
      className="flex flex-col gap-1.5 border-t border-border pt-3"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">{heading}</h2>
        <span className="text-xs text-muted-foreground">Drag to turn</span>
      </div>

      <p
        ref={statusLineRef}
        className="min-h-4 text-xs font-medium text-foreground tabular-nums"
      >
        {initialStatus}
      </p>

      <div
        ref={stageRef}
        className="relative h-[260px] w-full overflow-hidden rounded-lg border border-border bg-card select-none"
      >
        <canvas
          ref={canvasRef}
          tabIndex={0}
          role="img"
          aria-label={`3D cabin view of the ${vehicleId}. Drag left or right to turn, or tap a seat to select it.`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onKeyDown={handleCanvasKeyDown}
          className="block size-full cursor-grab touch-pan-y active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
        />
        <span
          ref={frontLabelRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 rounded-sm border border-border bg-card/90 px-1.5 py-0.5 text-[10px] leading-none font-semibold tracking-wide text-foreground opacity-0 shadow-xs"
        >
          Front
        </span>
        <span
          ref={seatBadgeRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 rounded-sm bg-foreground px-1.5 py-0.5 text-[10px] leading-none font-bold text-background opacity-0 shadow-xs"
        >
          {activeSeatLabel}
        </span>
      </div>
    </section>
  )
}
