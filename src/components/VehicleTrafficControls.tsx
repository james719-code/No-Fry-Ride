import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { VehicleId } from '@/core/types'
import { MAX_TRAFFIC, MIN_TRAFFIC } from '@/hooks/useTrip'

const VEHICLE_OPTIONS: { id: VehicleId; label: string }[] = [
  { id: 'car', label: 'Car' },
  { id: 'van', label: 'Van' },
  { id: 'jeepney', label: 'Jeepney' },
  { id: 'bus', label: 'Bus' },
]

export interface VehicleTrafficControlsProps {
  vehicleId: VehicleId
  onVehicleChange: (vehicleId: VehicleId) => void
  traffic: number
  onTrafficChange: (traffic: number) => void
}

export function VehicleTrafficControls({
  vehicleId,
  onVehicleChange,
  traffic,
  onTrafficChange,
}: VehicleTrafficControlsProps) {
  return (
    <section aria-label="Vehicle and traffic" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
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
          onValueChange={(next) => {
            if (next) onVehicleChange(next as VehicleId)
          }}
          className="grid w-full grid-cols-4 gap-1.5"
        >
          {VEHICLE_OPTIONS.map((option) => (
            <ToggleGroupItem
              key={option.id}
              value={option.id}
              variant="outline"
              className="h-11 min-h-11 w-full bg-card px-2 text-sm font-medium text-foreground data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-2">
          <Label
            htmlFor="traffic-slider"
            className="text-xs font-medium text-muted-foreground"
          >
            Traffic
          </Label>
          <span className="text-xs font-medium tabular-nums text-foreground">
            {traffic.toFixed(1)}x
          </span>
        </div>
        <div className="flex min-h-11 items-center">
          <Slider
            id="traffic-slider"
            aria-label="Traffic multiplier"
            min={MIN_TRAFFIC}
            max={MAX_TRAFFIC}
            step={0.1}
            value={[traffic]}
            onValueChange={(values) => {
              const next = values[0]
              if (typeof next === 'number') onTrafficChange(next)
            }}
          />
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Light</span>
          <span>Heavy</span>
        </div>
      </div>
    </section>
  )
}
