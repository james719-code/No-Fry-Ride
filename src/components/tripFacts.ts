import type { Sample, VehicleId } from '@/core/types'
import { formatFerryDuration } from '@/cabin/status'

/** Whole-trip time after vehicle, traffic and ferries, e.g. "About 4 h 5 min, estimated". */
export function formatTripDuration(samples: readonly Sample[]): string | null {
  const seconds = samples.reduce((sum, s) => sum + s.durationS, 0)
  if (!(seconds > 0)) return null
  const rounded = seconds < 3600 ? seconds : Math.round(seconds / 300) * 300
  return `About ${formatFerryDuration(rounded)}, estimated`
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
