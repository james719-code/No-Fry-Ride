import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import './hero/hero.css'
import {
  MAYON_FOOTHILLS_PATH,
  MAYON_SILHOUETTE_PATH,
  MAYON_SILHOUETTE_VIEWBOX,
} from './hero/mayonSilhouette'
import type { HeroSceneController } from './hero/scene'
import {
  DEFAULT_MINUTES,
  INTRO_START_MINUTES,
  MAX_MINUTES,
  MIN_MINUTES,
  type DriveDirection,
  evaluateBusDemo,
  formatAdviceLine,
  parseTimeQueryParam,
} from './sunModel'

const INTRO_DURATION_MS = 3000

/** Longest line the bar can show. Room is always kept for it, or the slider would change length under the finger. */
const LONGEST_ADVICE = formatAdviceLine(12 * 60 + 50, 'south', 'both-sunny')

export function HeroScene() {
  const [minutes, setMinutes] = useState<number>(DEFAULT_MINUTES)
  const [direction, setDirection] = useState<DriveDirection>('north')
  const [sceneReady, setSceneReady] = useState<boolean>(false)

  const sliderId = useId()
  const canvasHostRef = useRef<HTMLDivElement | null>(null)
  const controllerRef = useRef<HeroSceneController | null>(null)
  const introCancelledRef = useRef<boolean>(false)

  const demo = useMemo(() => evaluateBusDemo(minutes, direction), [minutes, direction])
  const latestDemoRef = useRef(demo)

  const cancelIntro = useCallback(() => {
    introCancelledRef.current = true
  }, [])

  // Handle `?t=<hours>` URL param or smooth 6:30 -> 8:00 AM intro on load
  useEffect(() => {
    if (typeof window === 'undefined') return

    let rafId = 0
    const urlMinutes = parseTimeQueryParam(window.location.search)
    if (urlMinutes !== null) {
      introCancelledRef.current = true
      rafId = requestAnimationFrame(() => {
        setMinutes(urlMinutes)
      })
      return () => cancelAnimationFrame(rafId)
    }

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      introCancelledRef.current = true
      return
    }

    // Ease smoothly from 6:30 AM to 8:00 AM over ~3 seconds, then rest
    introCancelledRef.current = false
    const startTime = performance.now()

    const stepIntro = (now: number) => {
      if (introCancelledRef.current) return
      const t = Math.min(1, (now - startTime) / INTRO_DURATION_MS)
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3)
      const next = Math.round(
        INTRO_START_MINUTES + (DEFAULT_MINUTES - INTRO_START_MINUTES) * eased,
      )
      setMinutes((prev) => (prev === next ? prev : next))
      if (t < 1) {
        rafId = requestAnimationFrame(stepIntro)
      }
    }

    rafId = requestAnimationFrame(stepIntro)
    return () => {
      cancelAnimationFrame(rafId)
    }
  }, [])

  // Keep ref in sync and push sun/direction updates into the live 3D scene
  useEffect(() => {
    latestDemoRef.current = demo
    controllerRef.current?.updateState(demo)
  }, [demo])

  // Dynamically load Three.js and mount the 3D hero scene; dispose cleanly on unmount
  useEffect(() => {
    const host = canvasHostRef.current
    if (!host || typeof window === 'undefined') return

    let active = true
    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null

    const onMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        introCancelledRef.current = true
      }
      controllerRef.current?.setReducedMotion(event.matches)
    }
    mql?.addEventListener('change', onMotionChange)

    import('./hero/scene')
      .then(({ mountHeroScene }) =>
        mountHeroScene({
          container: host,
          initialState: latestDemoRef.current,
          reducedMotion: mql?.matches ?? false,
          isCancelled: () => !active,
          onReady: () => {
            if (active) setSceneReady(true)
          },
        }),
      )
      .then((controller) => {
        if (!active) {
          controller?.dispose()
          return
        }
        controllerRef.current = controller
        if (controller) {
          controller.updateState(latestDemoRef.current)
        }
      })
      .catch(() => {
        // Leave static Mayon fallback visible if WebGL or dynamic import fails
      })

    return () => {
      active = false
      mql?.removeEventListener('change', onMotionChange)
      controllerRef.current?.dispose()
      controllerRef.current = null
    }
  }, [])

  const stageStyle = useMemo(
    () =>
      ({
        '--hero-scrim': demo.sky.scrimColor,
        backgroundImage: `linear-gradient(180deg, ${demo.sky.zenith} 0%, ${demo.sky.midSky} 54%, ${demo.sky.horizon} 100%)`,
      }) as CSSProperties,
    [demo.sky.horizon, demo.sky.midSky, demo.sky.scrimColor, demo.sky.zenith],
  )

  return (
    <section
      aria-labelledby="hero-heading"
      className="hero-stage"
      style={stageStyle}
    >
      {/* Static gradient sky + real Mayon DEM silhouette fallback while Three.js loads or if WebGL is missing */}
      <div className="hero-fallback" aria-hidden="true">
        <svg
          className="hero-fallback-mayon"
          viewBox={MAYON_SILHOUETTE_VIEWBOX}
          preserveAspectRatio="xMidYMax slice"
        >
          <path d={MAYON_SILHOUETTE_PATH} fill={demo.sky.scrimColor} fillOpacity="0.48" />
          <path d={MAYON_FOOTHILLS_PATH} fill="#254C26" fillOpacity="0.86" />
        </svg>
      </div>

      {/* Live Three.js WebGL stage */}
      <div
        ref={canvasHostRef}
        className="hero-canvas-host"
        data-ready={sceneReady ? 'true' : 'false'}
      />

      {/* Soft sky-coloured contrast scrim behind header & text */}
      <div className="hero-scrim" aria-hidden="true" />

      {/* Foreground navigation, editorial headline & CTA, and bottom glass control bar */}
      <div className="hero-ui">
        <header className="hero-topbar">
          <span className="hero-brand">No-Fry Ride</span>
          <nav aria-label="Site" className="hero-nav">
            <a href="#popular-trips" className="hero-nav-link hero-nav-section">
              Popular trips
            </a>
            <a href="#how-it-works" className="hero-nav-link hero-nav-section">
              How it works
            </a>
            <a href="/plan/" className="hero-nav-link">
              Plan a trip
            </a>
          </nav>
        </header>

        <div className="hero-copy-wrap">
          <div className="hero-copy">
            <h1 id="hero-heading" className="hero-heading">
              Sit on the shady side.
            </h1>
            <p className="hero-subcopy">
              Pick your trip in Bicol and see which seat stays out of the sun.
            </p>
            <div className="hero-cta-row">
              <a href="/plan/" className="hero-cta">
                <span>Find my seat</span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  width="18"
                  height="18"
                  fill="none"
                >
                  <path
                    d="M4 10h12m0 0-4.5-4.5M16 10l-4.5 4.5"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
            </div>
          </div>
        </div>

        <div className="hero-glass-bar">
          <div className="hero-slider-group">
            <label htmlFor={sliderId} className="hero-slider-label">
              Move the sun
            </label>
            <input
              id={sliderId}
              type="range"
              min={MIN_MINUTES}
              max={MAX_MINUTES}
              step={5}
              value={demo.minutes}
              aria-valuetext={demo.timeLabel}
              onChange={(event) => {
                cancelIntro()
                setMinutes(Number(event.target.value))
              }}
              className="hero-slider"
            />
          </div>

          <div className="hero-controls-row">
            <div
              role="group"
              aria-label="Travel direction"
              className="hero-dir-toggle"
            >
              <button
                type="button"
                aria-pressed={direction === 'north'}
                onClick={() => {
                  cancelIntro()
                  setDirection('north')
                }}
                className="hero-dir-btn"
              >
                Driving north
              </button>
              <button
                type="button"
                aria-pressed={direction === 'south'}
                onClick={() => {
                  cancelIntro()
                  setDirection('south')
                }}
                className="hero-dir-btn"
              >
                Driving south
              </button>
            </div>

            <div className="hero-advice">
              <span aria-hidden="true" className="hero-advice-room">
                {LONGEST_ADVICE}
              </span>
              <p aria-live="polite">{demo.adviceLine}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
