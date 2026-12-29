import { Bus, Footprints, Navigation, Route } from 'lucide-react'
import type { MapViewMode } from './views'

const VIEWS = [
  { mode: 'route', label: 'Route', name: 'Show the whole route', Icon: Route },
  { mode: 'follow', label: 'Follow', name: 'Follow vehicle', Icon: Navigation },
  { mode: 'roof', label: 'Roof', name: 'Sun view from the roof', Icon: Bus },
] as const

/** On foot the distances are short, so there is one close view instead of two. */
const WALK_VIEWS = [
  VIEWS[0],
  { mode: 'roof', label: 'Street', name: 'Walk along the street', Icon: Footprints },
] as const

export interface ViewSwitchProps {
  view: MapViewMode
  onFoot?: boolean
  onChange: (view: MapViewMode) => void
}

export function ViewSwitch({ view, onFoot = false, onChange }: ViewSwitchProps) {
  return (
    <div
      role="group"
      aria-label="Map view"
      className="pointer-events-auto flex flex-col gap-0.5 rounded-2xl bg-card p-1 shadow-[var(--float-shadow)] md:flex-row"
    >
      {(onFoot ? WALK_VIEWS : VIEWS).map(({ mode, label, name, Icon }) => (
        <button
          key={mode}
          type="button"
          aria-label={name}
          aria-pressed={view === mode}
          onClick={() => onChange(mode)}
          className="flex h-12 w-13 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-semibold text-card-foreground transition-colors duration-200 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground md:h-11 md:w-auto md:flex-row md:gap-1.5 md:px-3.5 md:text-[13px]"
        >
          <Icon className="size-4" aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  )
}
