import { HeroScene } from './HeroScene'
import { HowItWorksStrip } from './HowItWorksStrip'
import { POPULAR_TRIPS, type PopularTrip, buildTripUrl } from './popularTrips'

const TICKET_TONE_CLASS: Record<PopularTrip['tone'], string> = {
  cobalt: 'landing-ticket-cobalt',
  mango: 'landing-ticket-mango',
  chili: 'landing-ticket-chili',
  leaf: 'landing-ticket-leaf',
}

export default function Landing() {
  return (
    <div className="landing">
      <main>
        {/* 1. Interactive jeepney travel poster hero */}
        <HeroScene />

        {/* 2. Popular trips: four big coloured ticket-style planner links */}
        <section
          id="popular-trips"
          aria-labelledby="popular-trips-heading"
          className="border-b-4 border-[var(--landing-night)] bg-[var(--landing-cream)] py-12 sm:py-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="mb-7 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2
                  id="popular-trips-heading"
                  className="landing-display mt-1 text-3xl font-extrabold tracking-tight text-[var(--landing-night)] sm:text-4xl"
                >
                  Popular trips
                </h2>
              </div>
              <p className="max-w-md text-sm font-medium text-[var(--landing-night)]/90 sm:text-base">
                Pick a common Bicol route to open the planner with both ends and the vehicle already filled in.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {POPULAR_TRIPS.map((trip) => {
                const href = buildTripUrl(trip)
                const isLightFill = trip.tone === 'mango'

                return (
                  <a
                    key={trip.id}
                    href={href}
                    className={`landing-ticket ${TICKET_TONE_CLASS[trip.tone]} ${isLightFill ? 'focus-ink' : ''} group relative flex min-h-[124px] flex-col justify-between overflow-hidden rounded-xl p-5 sm:p-6`}
                  >
                    {/* Ticket punch-hole notch accents on left and right edges */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 -left-3 size-6 -translate-y-1/2 rounded-full border-2 border-[var(--landing-night)] bg-[var(--landing-cream)]"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 -right-3 size-6 -translate-y-1/2 rounded-full border-2 border-[var(--landing-night)] bg-[var(--landing-cream)]"
                    />

                    <div className="flex items-center justify-between gap-3 pl-2 pr-2">
                      <span
                        className={`inline-flex items-center rounded-sm border-2 px-2.5 py-0.5 text-xs font-extrabold tracking-[0.12em] uppercase ${
                          isLightFill
                            ? 'border-[var(--landing-night)] bg-[var(--landing-night)] text-[var(--landing-cream)]'
                            : 'border-[var(--landing-night)] bg-[var(--landing-mango)] text-[var(--landing-night)]'
                        }`}
                      >
                        {trip.vehicleLabel}
                      </span>
                      <span className="text-xs font-bold tracking-wide uppercase opacity-95">
                        {trip.corridor}
                      </span>
                    </div>

                    <div className="mt-4 flex items-end justify-between gap-4 border-t-2 border-dashed border-current/40 pt-3.5 pl-2 pr-2">
                      <div className="landing-display text-2xl leading-tight font-extrabold tracking-tight sm:text-[1.7rem]">
                        <span>{trip.from}</span>
                        <span className="mx-2 inline-block font-bold" aria-hidden="true">
                          &rarr;
                        </span>
                        <span className="sr-only"> to </span>
                        <span>{trip.to}</span>
                      </div>
                      <span
                        aria-hidden="true"
                        className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border-2 border-[var(--landing-night)] bg-[var(--landing-cream)] text-[var(--landing-night)] transition-transform group-hover:translate-x-1"
                      >
                        <svg viewBox="0 0 20 20" className="size-5" fill="none">
                          <path
                            d="M4 10h12m0 0-4.5-4.5M16 10l-4.5 4.5"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                    </div>
                  </a>
                )
              })}
            </div>
          </div>
        </section>

        {/* 3. How it works: three steps in one illustrated strip */}
        <HowItWorksStrip />

        {/* 4. Good to know: honest scope & privacy notes on full-strength hibiscus pink */}
        <section
          aria-labelledby="good-to-know-heading"
          className="border-b-4 border-[var(--landing-night)] bg-[var(--landing-hibiscus)] py-12 text-[var(--landing-cream)] sm:py-14"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
              <div className="lg:col-span-4">
                <h2
                  id="good-to-know-heading"
                  className="landing-display mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl"
                >
                  Good to know
                </h2>
              </div>

              <dl className="grid grid-cols-1 gap-6 sm:grid-cols-3 lg:col-span-8">
                <div className="border-t-3 border-[var(--landing-cream)] pt-3">
                  <dt className="landing-display text-lg font-extrabold tracking-tight">
                    Bicol only
                  </dt>
                  <dd className="mt-1.5 text-sm leading-relaxed font-medium text-[var(--landing-cream)]">
                    Built for roads and towns across the Bicol Region: Albay, Camarines Norte, Camarines Sur, Catanduanes, Masbate, and Sorsogon.
                  </dd>
                </div>

                <div className="border-t-3 border-[var(--landing-cream)] pt-3">
                  <dt className="landing-display text-lg font-extrabold tracking-tight">
                    Clear sky only
                  </dt>
                  <dd className="mt-1.5 text-sm leading-relaxed font-medium text-[var(--landing-cream)]">
                    Models direct sun against the road and cabin windows. It does not factor in clouds, trees, window tint, or live traffic.
                  </dd>
                </div>

                <div className="border-t-3 border-[var(--landing-cream)] pt-3">
                  <dt className="landing-display text-lg font-extrabold tracking-tight">
                    Stays on your device
                  </dt>
                  <dd className="mt-1.5 text-sm leading-relaxed font-medium text-[var(--landing-cream)]">
                    Routing and seat calculations run locally in your browser. Nothing you type leaves your device.
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
      </main>

      {/* 5. Footer with data & map credits */}
      <footer className="bg-[var(--landing-night)] py-10 text-[var(--landing-cream)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 sm:flex-row sm:items-end sm:justify-between sm:px-6 lg:px-8">
          <div className="space-y-2">
            <p className="landing-display text-2xl font-extrabold tracking-tight text-[var(--landing-mango)]">
              No-Fry Ride
            </p>
            <p className="max-w-xl text-sm leading-relaxed text-[var(--landing-cream)]">
              Map and terrain data credits: OpenStreetMap contributors, Protomaps, Mapzen/USGS/NOAA terrain, and geoBoundaries.
            </p>
          </div>

          <div className="shrink-0">
            <a
              href="/plan/"
              className="landing-cta landing-display inline-flex min-h-[44px] items-center justify-center rounded-md px-5 py-2.5 text-sm font-extrabold tracking-tight"
            >
              Find my seat
            </a>
          </div>
        </div>
      </footer>
    </div>
  )
}
