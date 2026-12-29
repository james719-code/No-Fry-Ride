import { HeroScene } from './HeroScene'
import { ClosingBand } from './sections/ClosingBand'
import { GoodToKnowSection } from './sections/GoodToKnowSection'
import { HowItWorksSection } from './sections/HowItWorksSection'
import { PopularTripsSection } from './sections/PopularTripsSection'

export default function Landing() {
  return (
    <div className="landing">
      <main>
        {/* 1. Hero */}
        <HeroScene />

        {/* 2. Popular trips: picture-led Bicol route cards */}
        <PopularTripsSection />

        {/* 3. How it works: three full-width moments with real maps, sun chart, and cabin + seat map */}
        <HowItWorksSection />

        {/* 4. Good to know: calm honest scope and privacy notes */}
        <GoodToKnowSection />

        {/* 5. Closing band before the footer */}
        <ClosingBand />
      </main>

      {/* 6. Footer with required map & terrain credits */}
      <footer className="bg-[var(--landing-night)] py-12 text-[#E5EFF6]">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-6 px-5 sm:flex-row sm:items-end sm:justify-between sm:px-8">
          <div className="space-y-2.5">
            <p className="landing-display text-2xl font-extrabold tracking-tight text-white">
              No-Fry Ride
            </p>
            <p className="max-w-2xl text-base leading-relaxed text-[#CFE0EC]">
              Map and terrain data credits: OpenStreetMap contributors, Protomaps, terrain produced using Copernicus WorldDEM-30 (© DLR e.V. and Airbus Defence and Space GmbH, provided under Copernicus by the European Union and ESA), Mapzen/USGS/NOAA terrain, and geoBoundaries.
            </p>
          </div>

          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <a
              href="#popular-trips"
              className="focus-light inline-flex min-h-[44px] items-center text-base font-medium text-[#E5EFF6] underline decoration-white/30 underline-offset-4 hover:text-white hover:decoration-white"
            >
              Popular trips
            </a>
            <a
              href="#how-it-works"
              className="focus-light inline-flex min-h-[44px] items-center text-base font-medium text-[#E5EFF6] underline decoration-white/30 underline-offset-4 hover:text-white hover:decoration-white"
            >
              How it works
            </a>
            <a
              href="/plan/"
              className="focus-light inline-flex min-h-[44px] items-center text-base font-medium text-[#E5EFF6] underline decoration-white/30 underline-offset-4 hover:text-white hover:decoration-white"
            >
              Plan a trip
            </a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
