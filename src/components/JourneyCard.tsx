import type { ReactNode } from 'react'

export interface JourneyCardProps {
  from?: string
  to?: string
  /** Date, vehicle and traffic on one line. */
  meta: string
  /** Trip time and bus lines. */
  facts: ReactNode
  /** The Edit button. */
  children: ReactNode
}

/** The planned trip as a journey from A to B, with the same letters and colours as the map pins. */
export function JourneyCard({ from, to, meta, facts, children }: JourneyCardProps) {
  return (
    <div className="rounded-xl bg-card p-4 shadow-[0_10px_28px_-16px_rgba(15,26,56,0.35)] ring-1 ring-border">
      <div className="flex items-start gap-3">
        <div aria-hidden="true" className="flex flex-col items-center self-stretch py-0.5 text-xs font-bold">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--shade)] text-[var(--shade-foreground)]">
            A
          </span>
          <span className="my-1 min-h-2 w-0.5 flex-1 rounded-full bg-[var(--exposure-2)]" />
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
            B
          </span>
        </div>
        <p className="font-display flex min-w-0 flex-1 flex-col gap-2.5 text-[21px] leading-7 font-bold tracking-tight">
          <span className="break-words">{from}</span>
          <span className="sr-only"> to </span>
          <span className="break-words">{to}</span>
        </p>
        {children}
      </div>
      <div className="mt-3.5 border-t border-border pt-3">
        {facts}
        <p className="mt-1 text-sm text-muted-foreground">{meta}</p>
      </div>
    </div>
  )
}
