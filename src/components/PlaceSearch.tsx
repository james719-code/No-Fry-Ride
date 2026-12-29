import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { ArrowUpDown, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Place } from '@/core/api'
import { searchPlaces } from '@/services/places'

interface PlaceRowProps {
  id: string
  label: string
  placeholder: string
  places: Place[]
  placesLoading?: boolean
  placesError?: boolean
  value: Place | null
  onChange: (place: Place | null) => void
  className?: string
}

function PlaceRow({
  id,
  label,
  placeholder,
  places,
  placesLoading = false,
  placesError = false,
  value,
  onChange,
  className = '',
}: PlaceRowProps) {
  const listboxId = useId()
  const [draftQuery, setDraftQuery] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([])

  const query = draftQuery ?? value?.name ?? ''

  const suggestions = useMemo(
    () => searchPlaces(places, query, 8),
    [places, query],
  )

  const clampedActiveIndex =
    !open || suggestions.length === 0
      ? -1
      : activeIndex < 0
        ? 0
        : Math.min(activeIndex, suggestions.length - 1)

  useEffect(() => {
    if (open && clampedActiveIndex >= 0) {
      optionRefs.current[clampedActiveIndex]?.scrollIntoView({
        block: 'nearest',
      })
    }
  }, [open, clampedActiveIndex])

  function commitSelection(place: Place) {
    setDraftQuery(null)
    setOpen(false)
    setActiveIndex(0)
    onChange(place)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault()
        if (!open) {
          setOpen(true)
          setActiveIndex(0)
        } else if (suggestions.length > 0) {
          setActiveIndex(
            (clampedActiveIndex + 1 + suggestions.length) % suggestions.length,
          )
        }
        break
      }
      case 'ArrowUp': {
        event.preventDefault()
        if (!open) {
          setOpen(true)
          setActiveIndex(Math.max(0, suggestions.length - 1))
        } else if (suggestions.length > 0) {
          setActiveIndex(
            clampedActiveIndex <= 0
              ? suggestions.length - 1
              : clampedActiveIndex - 1,
          )
        }
        break
      }
      case 'Home': {
        if (open && suggestions.length > 0) {
          event.preventDefault()
          setActiveIndex(0)
        }
        break
      }
      case 'End': {
        if (open && suggestions.length > 0) {
          event.preventDefault()
          setActiveIndex(suggestions.length - 1)
        }
        break
      }
      case 'Enter': {
        if (open && suggestions.length > 0) {
          event.preventDefault()
          const index = clampedActiveIndex >= 0 ? clampedActiveIndex : 0
          const chosen = suggestions[index]
          if (chosen) commitSelection(chosen)
        }
        break
      }
      case 'Escape': {
        if (open) {
          event.preventDefault()
          setOpen(false)
          setActiveIndex(0)
          setDraftQuery(null)
        }
        break
      }
      default:
        break
    }
  }

  const activeOptionId =
    clampedActiveIndex >= 0
      ? `${listboxId}-opt-${clampedActiveIndex}`
      : undefined

  return (
    <div className={`relative flex min-h-11 items-center ${className}`}>
      <label
        htmlFor={id}
        className="w-12 shrink-0 pl-3 text-xs font-medium text-muted-foreground select-none"
      >
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={query}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={activeOptionId}
        className="h-11 min-w-0 flex-1 bg-transparent pr-10 text-base text-foreground outline-none placeholder:text-muted-foreground placeholder-shown:pr-1 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:pointer-fine:text-sm"
        onFocus={() => {
          setOpen(true)
          setActiveIndex(0)
        }}
        onBlur={() => {
          setOpen(false)
          setActiveIndex(0)
          if (
            draftQuery !== null &&
            draftQuery.trim() === '' &&
            value !== null
          ) {
            onChange(null)
          }
          setDraftQuery(null)
        }}
        onChange={(event) => {
          const next = event.target.value
          setDraftQuery(next)
          setOpen(true)
          setActiveIndex(0)
          if (next.trim() === '' && value !== null) {
            onChange(null)
          }
        }}
        onKeyDown={handleKeyDown}
      />
      {query.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Clear ${label}`}
          className="absolute top-0 right-0 size-11 text-muted-foreground hover:bg-transparent hover:text-foreground"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setDraftQuery('')
            onChange(null)
            setOpen(true)
            setActiveIndex(0)
            inputRef.current?.focus()
          }}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      )}

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute top-full right-[-44px] left-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-sm"
        >
          {placesLoading && places.length === 0 ? (
            <div className="px-3 py-3 text-sm text-muted-foreground">
              Loading places in Bicol...
            </div>
          ) : placesError && places.length === 0 ? (
            <div className="px-3 py-3 text-sm text-destructive">
              Could not load places list.
            </div>
          ) : suggestions.length === 0 ? (
            <div className="px-3 py-3 text-sm text-muted-foreground">
              No matching places in Bicol.
            </div>
          ) : (
            suggestions.map((place, index) => {
              const isActive = index === clampedActiveIndex
              const isSelected =
                value !== null &&
                value.name === place.name &&
                value.coord[0] === place.coord[0] &&
                value.coord[1] === place.coord[1]

              return (
                <button
                  key={`${place.name}-${place.coord[0]}-${place.coord[1]}-${index}`}
                  ref={(node) => {
                    optionRefs.current[index] = node
                  }}
                  id={`${listboxId}-opt-${index}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={isSelected}
                  className={`flex min-h-11 w-full flex-col items-start justify-center rounded-md px-3 py-2 text-left ${
                    isActive
                      ? 'bg-accent text-accent-foreground'
                      : 'text-popover-foreground hover:bg-accent'
                  }`}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => commitSelection(place)}
                >
                  <span className="text-sm font-medium leading-tight">
                    {place.name}
                  </span>
                  {place.area && (
                    <span className="mt-0.5 text-xs leading-tight text-muted-foreground">
                      {place.area}
                    </span>
                  )}
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

export interface PlaceSearchProps {
  places: Place[]
  placesLoading?: boolean
  placesError?: boolean
  from: Place | null
  to: Place | null
  onFromChange: (place: Place | null) => void
  onToChange: (place: Place | null) => void
  onSwap: () => void
}

export function PlaceSearch({
  places,
  placesLoading,
  placesError,
  from,
  to,
  onFromChange,
  onToChange,
  onSwap,
}: PlaceSearchProps) {
  return (
    <section
      aria-label="Trip places"
      className="grid grid-cols-[1fr_44px] rounded-lg border border-border bg-card"
    >
      <div className="min-w-0">
        <PlaceRow
          id="trip-from"
          label="From"
          placeholder="Starting place in Bicol"
          places={places}
          placesLoading={placesLoading}
          placesError={placesError}
          value={from}
          onChange={onFromChange}
          className="border-b border-border"
        />
        <PlaceRow
          id="trip-to"
          label="To"
          placeholder="Destination in Bicol"
          places={places}
          placesLoading={placesLoading}
          placesError={placesError}
          value={to}
          onChange={onToChange}
        />
      </div>
      <div className="flex items-stretch border-l border-border">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Swap From and To"
          title="Swap From and To"
          onClick={onSwap}
          disabled={!from && !to}
          className="h-full w-11 rounded-none rounded-r-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ArrowUpDown className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </section>
  )
}
