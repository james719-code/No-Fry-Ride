import { AlertCircle } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import type { TripErrorCode, TripPlan } from '@/core/api'
import { formatTripError, type SeatAdvice } from '@/components/verdict'

export interface VerdictPanelProps {
  plan: TripPlan | null
  advice: SeatAdvice | null
  loading: boolean
  error: TripErrorCode | null
}

export function VerdictPanel({
  plan,
  advice,
  loading,
  error,
}: VerdictPanelProps) {
  if (error) {
    return (
      <Alert variant="destructive" className="border-destructive/50 bg-card">
        <AlertCircle className="size-4" aria-hidden="true" />
        <AlertDescription className="text-sm font-medium text-destructive">
          {formatTripError(error)}
        </AlertDescription>
      </Alert>
    )
  }

  if (loading && !plan) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-lg bg-muted p-4"
      >
        <Skeleton className="h-7 w-3/4 bg-border/60" />
        <Skeleton className="mt-2 h-4 w-4/5 bg-border/60" />
        <span className="sr-only">Calculating sun exposure...</span>
      </div>
    )
  }

  if (!plan || !advice) return null

  const surfaceClass =
    advice.tone === 'sun'
      ? 'bg-[var(--sun)] text-[var(--sun-foreground)]'
      : 'bg-[var(--shade)] text-[var(--shade-foreground)]'

  return (
    <section
      key={`${advice.tone}:${advice.headline}`}
      aria-label="Trip verdict"
      role="status"
      aria-live="polite"
      className={`verdict-transition rounded-lg px-4 py-3.5 ${surfaceClass}`}
    >
      <p className="font-display text-[26px] leading-[1.15] font-bold tracking-tight md:text-[30px]">
        {advice.headline}
      </p>
      {advice.detail && (
        <p className="mt-1.5 text-[15px] leading-snug font-medium md:text-base">
          {advice.detail}
        </p>
      )}
      {loading && (
        <p className="mt-1.5 text-xs font-medium opacity-85">Updating...</p>
      )}
    </section>
  )
}
