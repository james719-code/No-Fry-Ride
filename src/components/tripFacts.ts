import type { Sample, VehicleId } from '@/core/types'
import { formatFerryDuration } from '@/cabin/status'
import type { TripPlan } from '@/core/api'
import { mountainMinutes } from '@/core/mountains'
import { sunriseSunset } from '@/core/sun'

/** Whole-trip time after vehicle, traffic and ferries, e.g. "About 4 h 5 min, estimated". */
export function formatTripDuration(samples: readonly Sample[]): string | null {
  const seconds = samples.reduce((sum, s) => sum + s.durationS, 0)
  if (!(seconds > 0)) return null
  const rounded = seconds < 3600 ? seconds : Math.round(seconds / 300) * 300
  return `About ${formatFerryDuration(rounded)}, estimated`
}

const phClock = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })

/** Sun times where and on the day the trip starts, e.g. "Sunrise 6:09 AM · Sunset 5:29 PM". */
export function sunTimesNote(samples: readonly Sample[]): string | null {
  const start = samples[0]
  const times = start && sunriseSunset(start.timeMs, start.lng, start.lat)
  if (!times) return null
  // Some browsers put a narrow no-break space before AM and PM
  const clock = (ms: number) => phClock.format(ms).replace(/\s/g, ' ')
  return `Sunrise ${clock(times.riseMs)} · Sunset ${clock(times.setMs)}`
}

/** e.g. "Mountains hide the sun for about 12 min", or null when they make no difference. */
export function mountainNote(plan: Pick<TripPlan, 'samples' | 'mountainsChecked'>): string | null {
  if (plan.mountainsChecked === false) return 'Shade from mountains did not load, so it is not counted'
  const minutes = Math.round(mountainMinutes(plan.samples))
  return minutes > 0 ? `Mountains hide the sun for about ${minutes} min` : null
}

/** Bus companies on local routes, named by a rider from the area. */
const BUS_LINES: readonly { ends: readonly [string, string]; lines: string }[] = [
  { ends: ['Naga City', 'Caramoan'], lines: 'Florencia and MRR' },
  { ends: ['Naga City', 'Lagonoy'], lines: 'JC Liner and A Team' },
]

/** e.g. "Buses on this route: Florencia and MRR", or null when we do not know. */
export function busLinesNote(
  vehicleId: VehicleId,
  from: string | undefined,
  to: string | undefined,
): string | null {
  if (vehicleId !== 'bus') return null
  const route = BUS_LINES.find(
    ({ ends: [a, b] }) => (from === a && to === b) || (from === b && to === a),
  )
  return route ? `Buses on this route: ${route.lines}` : null
}
