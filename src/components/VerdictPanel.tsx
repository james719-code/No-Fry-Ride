import { AlertCircle } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import type { TripErrorCode, TripPlan } from '@/core/api'
import type { Vehicle } from '@/core/types'
import { formatTripError, formatVerdict } from '@/components/verdict'

export interface VerdictPanelProps {
  plan: TripPlan | null
  vehicle: Vehicle
  selectedSeatId: string | null
  loading: boolean
  error: TripErrorCode | null
}

export function VerdictPanel({
  plan,
  vehicle,
  selectedSeatId,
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
      <div role="status" aria-live="polite" className="flex flex-col gap-2 py-1">
        <Skeleton className="h-5 w-4/5" />
        <Skeleton className="h-4 w-3/5" />
        <span className="sr-only">Calculating sun exposure...</span>
      </div>
    )
  }

  if (!plan) return null

  const verdict = formatVerdict(plan.result, vehicle, selectedSeatId)

  const accentClass =
    verdict.kind === 'best' || verdict.kind === 'night'
      ? 'border-l-[var(--shade)]'
      : verdict.kind === 'compare'
        ? 'border-l-[var(--sun)]'
        : 'border-l-border'

  return (
    <section
      aria-label="Trip verdict"
      role="status"
      aria-live="polite"
      className={`border-l-4 ${accentClass} py-1 pl-3.5`}
    >
      <p className="text-base font-semibold leading-snug text-foreground">
        {verdict.primary}
      </p>
      {verdict.secondary && (
        <p className="mt-1 text-sm leading-snug text-foreground">
          {verdict.secondary}
        </p>
      )}
      {loading && (
        <p className="mt-1 text-xs text-muted-foreground">Updating...</p>
      )}
    </section>
  )
}
