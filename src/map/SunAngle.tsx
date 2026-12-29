import { useEffect, useRef } from 'react'
import type { Sample } from '@/core/types'
import { interpolateSample, type PlaybackFrameListener } from '@/hooks/usePlayback'
import { CENTRE, HORIZON_R, readSun } from './sunReading'

export interface SunAngleProps {
  samples: readonly Sample[]
  /** Draws a person in the middle instead of a vehicle. */
  onFoot?: boolean
  subscribePlayback: (listener: PlaybackFrameListener) => () => void
  getExactIndex: () => number
}

export function SunAngle({ samples, onFoot = false, subscribePlayback, getExactIndex }: SunAngleProps) {
  const heightRef = useRef<HTMLParagraphElement | null>(null)
  const sideRef = useRef<HTMLParagraphElement | null>(null)
  const sunRef = useRef<SVGCircleElement | null>(null)
  const rayRef = useRef<SVGLineElement | null>(null)

  useEffect(() => {
    const show = (index: number) => {
      const sample = interpolateSample(samples, index)
      if (!sample) return
      const { height, side, dot, hidden } = readSun(sample)
      if (heightRef.current && heightRef.current.textContent !== height) heightRef.current.textContent = height
      if (sideRef.current && sideRef.current.textContent !== side) sideRef.current.textContent = side
      if (sunRef.current) {
        sunRef.current.style.display = dot ? '' : 'none'
        sunRef.current.style.opacity = hidden ? '0.4' : '1'
        if (dot) {
          sunRef.current.setAttribute('cx', dot.x.toFixed(1))
          sunRef.current.setAttribute('cy', dot.y.toFixed(1))
        }
      }
      if (rayRef.current) {
        rayRef.current.style.display = dot && !hidden ? '' : 'none'
        if (dot) {
          rayRef.current.setAttribute('x2', dot.x.toFixed(1))
          rayRef.current.setAttribute('y2', dot.y.toFixed(1))
        }
      }
    }
    show(getExactIndex())
    return subscribePlayback(show)
  }, [samples, subscribePlayback, getExactIndex])

  return (
    <div
      role="group"
      aria-label="Sun angle"
      className="slide-in-top flex items-center gap-2.5 rounded-2xl bg-card py-1.5 pr-4 pl-2 text-card-foreground shadow-[var(--float-shadow)]"
    >
      <svg viewBox="0 0 72 72" className="size-[60px] shrink-0" aria-hidden="true">
        <circle cx={CENTRE} cy={CENTRE} r={HORIZON_R} fill="var(--muted)" stroke="var(--border)" strokeWidth="1.5" />
        <circle cx={CENTRE} cy={CENTRE} r={HORIZON_R / 2} fill="none" stroke="var(--border)" strokeDasharray="2 3" />
        {onFoot ? (
          <g>
            <ellipse cx={CENTRE} cy={CENTRE} rx="11" ry="6" fill="var(--primary)" />
            <circle cx={CENTRE} cy={CENTRE - 1} r="4.5" fill="var(--exposure-2)" />
          </g>
        ) : (
        <g transform="translate(9 9) scale(0.75)">
        <path d="M29.5 50V26.5Q29.5 20 36 20T42.5 26.5V50Q42.5 52 40.5 52H31.5Q29.5 52 29.5 50Z" fill="var(--primary)" />
        <path d="M31.8 29.5Q36 26.5 40.2 29.5V26.8Q39.5 23 36 23T31.8 26.8Z" fill="var(--exposure-2)" />
        </g>
        )}
        <line ref={rayRef} x1={CENTRE} y1={CENTRE} x2={CENTRE} y2={CENTRE} stroke="var(--sun)" strokeWidth="2.5" strokeLinecap="round" />
        <circle ref={sunRef} r="6" fill="#FFC93C" stroke="var(--sun)" strokeWidth="2" />
      </svg>
      <div className="min-w-0">
        <p ref={heightRef} className="font-display text-lg leading-tight font-bold tabular-nums" />
        <p ref={sideRef} className="text-[13px] leading-tight text-muted-foreground" />
      </div>
    </div>
  )
}
