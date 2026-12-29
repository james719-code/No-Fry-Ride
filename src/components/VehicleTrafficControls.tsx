import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { VehicleId } from '@/core/types'
import { TRAFFIC_PRESETS } from '@/hooks/useTrip'

const VEHICLE_OPTIONS: { id: VehicleId; label: string }[] = [
  { id: 'bus', label: 'Bus' },
  { id: 'jeepney', label: 'Jeepney' },
  { id: 'van', label: 'Van' },
  { id: 'car', label: 'Car' },
]

function nearestTrafficKey(traffic: number): string {
  let closest: (typeof TRAFFIC_PRESETS)[number] = TRAFFIC_PRESETS[0]
  let bestDiff = Math.abs(traffic - closest.value)
  for (const preset of TRAFFIC_PRESETS) {
    const diff = Math.abs(traffic - preset.value)
    if (diff < bestDiff) {
      bestDiff = diff
      closest = preset
    }
  }
  return String(closest.value)
}

export interface VehicleTrafficControlsProps {
  vehicleId: VehicleId
  onVehicleChange: (vehicleId: VehicleId) => void
  traffic: number
  onTrafficChange: (traffic: number) => void
}

const SEGMENT_ITEM_CLASS =
  'h-10 min-h-10 w-full rounded-md border border-transparent bg-transparent px-2 text-sm font-medium text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:border-border data-[state=on]:bg-card data-[state=on]:font-semibold data-[state=on]:text-foreground'

export function VehicleTrafficControls({
  vehicleId,
  onVehicleChange,
  traffic,
  onTrafficChange,
}: VehicleTrafficControlsProps) {
  const trafficKey = nearestTrafficKey(traffic)

  return (
    <section aria-label="Vehicle and traffic" className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        <span
          id="vehicle-group-label"
          className="text-xs font-medium text-muted-foreground"
        >
          Vehicle
        </span>
        <ToggleGroup
          type="single"
          value={vehicleId}
          aria-labelledby="vehicle-group-label"
          spacing={0}
          onValueChange={(next) => {
            if (next) onVehicleChange(next as VehicleId)
          }}
          className="grid w-full grid-cols-4 gap-0.5 rounded-lg border border-border bg-muted p-0.5"
        >
          {VEHICLE_OPTIONS.map((option) => (
            <ToggleGroupItem
              key={option.id}
              value={option.id}
              className={SEGMENT_ITEM_CLASS}
            >
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="flex flex-col gap-1">
        <span
          id="traffic-group-label"
          className="text-xs font-medium text-muted-foreground"
        >
          Traffic
        </span>
        <ToggleGroup
          type="single"
          value={trafficKey}
          aria-labelledby="traffic-group-label"
          spacing={0}
          onValueChange={(next) => {
            if (next) onTrafficChange(Number(next))
          }}
          className="grid w-full grid-cols-3 gap-0.5 rounded-lg border border-border bg-muted p-0.5"
        >
          {TRAFFIC_PRESETS.map((preset) => (
            <ToggleGroupItem
              key={preset.value}
              value={String(preset.value)}
              className={SEGMENT_ITEM_CLASS}
            >
              {preset.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
    </section>
  )
}
