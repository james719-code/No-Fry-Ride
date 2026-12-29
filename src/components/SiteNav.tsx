import { ArrowLeft } from 'lucide-react'

/** The planner's way back to the landing page. Both links work without JavaScript routing. */
export function SiteNav() {
  return (
    <nav aria-label="Site" className="flex items-center justify-between gap-3">
      <a
        href="/"
        aria-label="No-Fry Ride home"
        className="font-display inline-flex min-h-9 items-center rounded-sm border-2 border-[#0f1a38] bg-[#f5b818] px-2.5 text-xs font-extrabold tracking-[0.14em] text-[#0f1a38] uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        No-Fry Ride
      </a>
      <a
        href="/"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Home
      </a>
    </nav>
  )
}
