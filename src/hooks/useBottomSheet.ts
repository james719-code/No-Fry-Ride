import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'

export type SheetSnap = 'peek' | 'half' | 'full'

const PEEK_PX = 156
const FULL_SHARE = 0.92

export interface BottomSheet {
  snap: SheetSnap
  setSnap: (snap: SheetSnap) => void
  /** Pixels the sheet covers at rest. A full sheet hides the map, so it reports the half height. */
  coveredPx: number
  /** Put these on the grab handle. */
  handle: {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void
    onPointerMove: (event: PointerEvent<HTMLElement>) => void
    onPointerUp: (event: PointerEvent<HTMLElement>) => void
    onPointerCancel: (event: PointerEvent<HTMLElement>) => void
    onClick: () => void
  }
}

/**
 * A sheet that slides up from the bottom of a phone and rests at three heights.
 * It writes `--sheet-h` on `rootRef`, so everything that sits on top of it moves along.
 */
export function useBottomSheet(rootRef: RefObject<HTMLElement | null>, halfShare: number): BottomSheet {
  const [snap, setSnap] = useState<SheetSnap>('half')
  const [screenH, setScreenH] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight))
  const drag = useRef<{ startY: number; startH: number; height: number; moved: boolean; at: number; speed: number } | null>(null)
  const justDragged = useRef(false)

  useEffect(() => {
    const onResize = () => setScreenH(window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const heightOf = useCallback(
    (which: SheetSnap) =>
      which === 'peek' ? PEEK_PX : Math.round(screenH * (which === 'half' ? halfShare : FULL_SHARE)),
    [screenH, halfShare],
  )

  const height = heightOf(snap)
  useEffect(() => {
    rootRef.current?.style.setProperty('--sheet-h', `${height}px`)
  }, [rootRef, height])

  const finish = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current
    if (!current) return
    drag.current = null
    const root = rootRef.current
    if (root) delete root.dataset.dragging
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (!current.moved) return
    justDragged.current = true
    // A quick flick carries the sheet on in the same direction
    const aim = current.height + current.speed * 180
    const nearest = (['peek', 'half', 'full'] as const).reduce((best, which) =>
      Math.abs(heightOf(which) - aim) < Math.abs(heightOf(best) - aim) ? which : best,
    )
    root?.style.setProperty('--sheet-h', `${heightOf(nearest)}px`)
    setSnap(nearest)
  }

  return {
    snap,
    setSnap,
    coveredPx: heightOf(snap === 'full' ? 'half' : snap),
    handle: {
      onPointerDown(event) {
        justDragged.current = false
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { startY: event.clientY, startH: height, height, moved: false, at: event.timeStamp, speed: 0 }
      },
      onPointerMove(event) {
        const current = drag.current
        if (!current) return
        const next = Math.max(PEEK_PX * 0.7, Math.min(screenH * FULL_SHARE, current.startH + current.startY - event.clientY))
        if (!current.moved && Math.abs(next - current.startH) < 5) return
        current.moved = true
        const elapsed = Math.max(1, event.timeStamp - current.at)
        current.speed = current.speed * 0.4 + ((next - current.height) / elapsed) * 0.6
        current.height = next
        current.at = event.timeStamp
        const root = rootRef.current
        if (!root) return
        root.dataset.dragging = 'true'
        root.style.setProperty('--sheet-h', `${next}px`)
      },
      onPointerUp: finish,
      onPointerCancel: finish,
      onClick() {
        if (justDragged.current) {
          justDragged.current = false
          return
        }
        setSnap(snap === 'half' ? 'full' : 'half')
      },
    },
  }
}
