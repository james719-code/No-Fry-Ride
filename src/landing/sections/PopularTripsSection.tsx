import { POPULAR_TRIPS, type PopularTrip, buildTripUrl } from '../popularTrips'

function ArrowIcon() {
  return (
    <svg viewBox="0 0 20 20" className="size-4.5" fill="none" aria-hidden="true">
      <path
        d="M4.5 10h11m0 0-4.25-4.25M15.5 10l-4.25 4.25"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function LeadTripCard({ trip }: { trip: PopularTrip }) {
  const href = buildTripUrl(trip)

  return (
    <a
      href={href}
      className="slide-up landing-trip-card group grid grid-cols-1 overflow-hidden rounded-3xl lg:grid-cols-12"
    >
      <div className="relative aspect-[1500/930] overflow-hidden bg-[var(--landing-sky-deep)] lg:col-span-8 lg:aspect-[1500/930]">
        <img
          src={trip.image}
          width={trip.imageWidth}
          height={trip.imageHeight}
          loading="lazy"
          alt={trip.alt}
          className="h-full w-full object-cover"
        />
      </div>

      <div className="flex flex-col justify-between gap-6 bg-white p-6 sm:p-8 lg:col-span-4 lg:p-9">
        <div className="space-y-3.5">
          <p className="text-[0.9375rem] font-semibold text-[var(--landing-teal)]">
            {trip.vehicleLabel}
          </p>

          <h3 className="landing-display text-balance text-[2rem] leading-[1.05] font-extrabold tracking-[-0.025em] text-[var(--landing-ink)] sm:text-[2.45rem] lg:text-[2.55rem]">
            <span className="inline-block whitespace-nowrap">{trip.from}</span>
            <span className="mx-2 inline-block font-normal text-[var(--landing-teal)]" aria-hidden="true">
              &rarr;
            </span>
            <span className="sr-only"> to </span>
            <span className="inline-block whitespace-nowrap">{trip.to}</span>
          </h3>

          <p className="text-base leading-relaxed text-[var(--landing-ink-muted)] sm:text-[1.0625rem]">
            Across Camarines Sur to the Caramoan coast. Buses on this route: Florencia and MRR.
          </p>
        </div>

        <div className="pt-2">
          <span className="landing-trip-pill inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[var(--landing-mango)] px-5 py-2.5 text-base font-bold text-[var(--landing-night)]">
            <span>See shady seats</span>
            <span className="landing-trip-arrow-icon inline-flex" aria-hidden="true">
              <ArrowIcon />
            </span>
          </span>
        </div>
      </div>
    </a>
  )
}

function TripCard({ trip }: { trip: PopularTrip }) {
  const href = buildTripUrl(trip)

  return (
    <a
      href={href}
      className="landing-trip-card group flex flex-col overflow-hidden rounded-[22px]"
    >
      <div className="relative aspect-[1500/930] overflow-hidden bg-[var(--landing-sky-deep)]">
        <div
          className="h-full w-full"
          style={trip.crop && { transform: `scale(${trip.crop.scale})`, transformOrigin: trip.crop.origin }}
        >
          <img
            src={trip.image}
            width={trip.imageWidth}
            height={trip.imageHeight}
            loading="lazy"
            alt={trip.alt}
            className="h-full w-full object-cover"
          />
        </div>
      </div>

      <div className="flex flex-1 items-center justify-between gap-4 bg-white p-5 sm:p-6">
        <div className="min-w-0 space-y-1.5">
          <p className="text-[0.9375rem] font-semibold text-[var(--landing-teal)]">
            {trip.vehicleLabel}
          </p>
          <h3 className="landing-display text-[1.4rem] leading-[1.12] font-extrabold tracking-[-0.02em] text-[var(--landing-ink)] sm:text-[1.45rem]">
            <span className="inline-block whitespace-nowrap">{trip.from}</span>
            <span className="mx-1.5 inline-block font-normal text-[var(--landing-teal)]" aria-hidden="true">
              &rarr;
            </span>
            <span className="sr-only"> to </span>
            <span className="inline-block whitespace-nowrap">{trip.to}</span>
          </h3>
        </div>

        <span
          aria-hidden="true"
          className="landing-trip-arrow inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--landing-mango)] text-[var(--landing-night)]"
        >
          <ArrowIcon />
        </span>
      </div>
    </a>
  )
}

export function PopularTripsSection() {
  const leadTrip = POPULAR_TRIPS.find((trip) => trip.featured) ?? POPULAR_TRIPS[0]
  const secondaryTrips = POPULAR_TRIPS.filter((trip) => trip.id !== leadTrip.id)

  return (
    <section
      id="popular-trips"
      aria-labelledby="popular-trips-heading"
      className="bg-[var(--landing-ground)] py-16 sm:py-22"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
        <div className="slide-up mb-10 max-w-2xl space-y-3 sm:mb-12">
          <h2
            id="popular-trips-heading"
            className="landing-display text-[2.125rem] leading-[1.03] font-extrabold tracking-[-0.03em] text-[var(--landing-ink)] sm:text-[3.5rem]"
          >
            Popular trips
          </h2>
          <p className="text-base leading-relaxed text-[var(--landing-ink-muted)] sm:text-lg">
            Open a common Bicol route with the towns and vehicle already filled in.
          </p>
        </div>

        <div className="space-y-6 lg:space-y-7">
          <LeadTripCard trip={leadTrip} />

          <div className="slide-up landing-trip-strip md:grid md:grid-cols-3 md:gap-6 lg:gap-7">
            {secondaryTrips.map((trip) => (
              <TripCard key={trip.id} trip={trip} />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
