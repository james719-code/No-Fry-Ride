import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { phDateTimeToUtcMs, utcMsToPhDateTime } from '@/hooks/phTime'

export interface DeparturePickerProps {
  departMs: number
  onChange: (nextDepartMs: number) => void
}

interface DraftValue {
  baseDepartMs: number
  date: string
  time: string
}

function isBrowserOutsidePhTimeZone(): boolean {
  if (typeof window === 'undefined') return false
  // Philippine Standard Time is always UTC+8 -> getTimezoneOffset() === -480.
  return new Date().getTimezoneOffset() !== -480
}

export function DeparturePicker({ departMs, onChange }: DeparturePickerProps) {
  const derived = utcMsToPhDateTime(departMs)
  const [draft, setDraft] = useState<DraftValue | null>(null)
  const [showPhNote] = useState<boolean>(() => isBrowserOutsidePhTimeZone())

  const activeDraft =
    draft && draft.baseDepartMs === departMs ? draft : null
  const dateValue = activeDraft ? activeDraft.date : derived.date
  const timeValue = activeDraft ? activeDraft.time : derived.time

  function handleDateChange(nextDate: string) {
    const ms = phDateTimeToUtcMs(nextDate, timeValue)
    if (ms !== null) {
      setDraft(null)
      onChange(ms)
    } else {
      setDraft({ baseDepartMs: departMs, date: nextDate, time: timeValue })
    }
  }

  function handleTimeChange(nextTime: string) {
    const ms = phDateTimeToUtcMs(dateValue, nextTime)
    if (ms !== null) {
      setDraft(null)
      onChange(ms)
    } else {
      setDraft({ baseDepartMs: departMs, date: dateValue, time: nextTime })
    }
  }

  return (
    <section aria-label="Departure time" className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <Label
          htmlFor="trip-depart-date"
          className="text-xs font-medium text-muted-foreground"
        >
          Leaving
        </Label>
        {showPhNote && (
          <span className="text-xs text-muted-foreground">Philippine time</span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Input
          id="trip-depart-date"
          type="date"
          aria-label="Departure date (Philippine time)"
          value={dateValue}
          onChange={(event) => handleDateChange(event.target.value)}
          className="h-11 bg-card text-base text-foreground md:pointer-fine:text-sm"
        />
        <Input
          id="trip-depart-time"
          type="time"
          aria-label="Departure time (Philippine time)"
          value={timeValue}
          onChange={(event) => handleTimeChange(event.target.value)}
          className="h-11 bg-card text-base text-foreground md:pointer-fine:text-sm"
        />
      </div>
    </section>
  )
}
