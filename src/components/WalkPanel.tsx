import { ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react'
import type { TripPlan } from '@/core/api'
import { sunPosition } from '@/core/sun'
import type { WalkChoice } from '@/hooks/useTrip'
import { coolerNote, coverageNote, distanceText, stepText, walkHeadline, wholeMinutes } from './walkNotes'

const SIDE_ICONS = { left: ArrowLeft, right: ArrowRight, either: ArrowUp } as const

export function WalkVerdict({ plan, loading }: { plan: TripPlan; loading: boolean }) {
  const walk = plan.walk
  if (!walk) return null
  const night = plan.samples.every((s) => sunPosition(s.timeMs, s.lng, s.lat).elevation <= 0)
  const { headline, detail, tone } = walkHeadline(walk, night)
  const cooler = night ? null : coolerNote(walk)
  return (
    <section
      key={headline}
      aria-label="Trip verdict"
      role="status"
      aria-live="polite"
      className={`verdict-transition rounded-xl px-4 py-4 ${
        tone === 'sun' ? 'bg-[var(--sun)] text-[var(--sun-foreground)]' : 'bg-[var(--shade)] text-[var(--shade-foreground)]'
      }`}
    >
      <p className="font-display text-[26px] leading-[1.15] font-bold tracking-tight md:text-[30px]">{headline}</p>
      <p className="mt-1.5 text-[15px] leading-snug font-medium md:text-base">{detail}</p>
      {cooler && <p className="mt-1 text-[15px] leading-snug font-medium md:text-base">{cooler}</p>}
      {loading && <p className="mt-1.5 text-xs font-medium opacity-85">Updating...</p>}
    </section>
  )
}

export interface WalkDetailsProps {
  plan: TripPlan
  /** The shadier plan, when there are two ways to choose from. */
  shadiest: TripPlan | null
  choice: WalkChoice
  onChoose: (choice: WalkChoice) => void
}

export function WalkDetails({ plan, shadiest, choice, onChoose }: WalkDetailsProps) {
  const walk = plan.walk
  if (!walk) return null
  const fastest = shadiest?.walk?.fastest?.walk
  const options = shadiest?.walk && fastest
    ? ([['shade', 'Shadiest', shadiest.walk], ['fast', 'Fastest', fastest]] as const)
    : null

  return (
    <div className="flex flex-col gap-3.5">
      {options && (
        <div role="group" aria-label="Which way to walk" className="grid grid-cols-2 gap-2">
          {options.map(([id, label, info]) => (
            <button
              key={id}
              type="button"
              aria-pressed={choice === id}
              onClick={() => onChoose(id)}
              className="min-h-11 rounded-xl border border-border bg-card px-3.5 py-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-[var(--shade)] aria-pressed:ring-1 aria-pressed:ring-[var(--shade)]"
            >
              <span className="block text-[15px] font-semibold">{label}</span>
              <span className="block text-sm text-muted-foreground">
                {Math.max(1, Math.round(info.minutes))} min, {wholeMinutes(info.sunMinutes)} in the sun
              </span>
            </button>
          ))}
        </div>
      )}

      {walk.steps.length > 0 && (
        <section aria-labelledby="walk-steps">
          <h2 id="walk-steps" className="font-display text-lg font-bold">Which side to walk on</h2>
          <ol className="mt-1.5 divide-y divide-border">
            {walk.steps.map((step, i) => {
              const Icon = SIDE_ICONS[step.side]
              const sun = wholeMinutes(step.sunMinutes)
              return (
                <li key={i} className="flex items-center gap-3 py-2.5">
                  <Icon className="size-5 shrink-0 text-[var(--shade)]" aria-hidden="true" />
                  <span className="min-w-0 flex-1 text-[15px] font-medium">{stepText(step)}</span>
                  <span className="shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                    {distanceText(step.metres)}
                    <span className="block">{sun === 0 ? 'shade' : `${sun} min sun`}</span>
                  </span>
                </li>
              )
            })}
          </ol>
        </section>
      )}

      <p className="rounded-xl bg-muted px-3.5 py-3 text-sm leading-relaxed text-muted-foreground">
        {coverageNote(walk)}
        {walk.coverage && (
          <>
            {' '}
            <a href="/#credits" className="font-semibold text-foreground underline underline-offset-2">
              Data sources
            </a>
          </>
        )}
      </p>
    </div>
  )
}
