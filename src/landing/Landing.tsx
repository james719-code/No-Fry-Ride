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
        <div className="mx-auto max-w-[1240px] space-y-10 px-5 sm:px-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="landing-display text-2xl font-extrabold tracking-tight text-white">
              No-Fry Ride
            </p>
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

          <div className="grid gap-10 md:grid-cols-[2fr_3fr]">
            <section aria-labelledby="footer-contact" id="contact">
              <h2 id="footer-contact" className="text-lg font-bold text-white">
                Contact
              </h2>
              <p className="mt-2 max-w-md text-base leading-relaxed text-[#CFE0EC]">
                Made by James Ryan Gallego. Found a mistake, or want something changed, credited or removed? Send a message.
              </p>
              <a
                href="mailto:gallegojamesryan719@gmail.com?subject=No-Fry%20Ride"
                className="focus-light inline-flex min-h-[44px] items-center text-base font-medium text-[#E5EFF6] underline decoration-white/30 underline-offset-4 hover:text-white hover:decoration-white"
              >
                gallegojamesryan719@gmail.com
              </a>
              <div className="flex flex-wrap gap-x-6">
                <a
                  href="https://github.com/james719-code"
                  target="_blank"
                  rel="noreferrer"
                  className="focus-light inline-flex min-h-[44px] items-center text-base font-medium text-[#E5EFF6] underline decoration-white/30 underline-offset-4 hover:text-white hover:decoration-white"
                >
                  GitHub
                </a>
                <a
                  href="https://ph.linkedin.com/in/james-ryan-gallego-27a337329"
                  target="_blank"
                  rel="noreferrer"
                  className="focus-light inline-flex min-h-[44px] items-center text-base font-medium text-[#E5EFF6] underline decoration-white/30 underline-offset-4 hover:text-white hover:decoration-white"
                >
                  LinkedIn
                </a>
              </div>
            </section>

            <section aria-labelledby="footer-notes">
              <h2 id="footer-notes" className="text-lg font-bold text-white">
                Please note
              </h2>
              <ul className="mt-2 max-w-2xl space-y-2 text-base leading-relaxed text-[#CFE0EC]">
                <li>
                  <strong className="font-semibold text-white">For public, personal use only.</strong> Free for passengers planning their own trips. Not for business or commercial use.
                </li>
                <li>
                  <strong className="font-semibold text-white">Estimates, no guarantee.</strong> Seats, sun, routes and travel times can be wrong. Do not rely on them for safety, health or catching a connection, or for driving directions.
                </li>
                <li>
                  <strong className="font-semibold text-white">Independent project.</strong> Not affiliated with or endorsed by any bus company, government office or data provider. Company names belong to their owners.
                </li>
              </ul>
            </section>
          </div>

          <div className="space-y-2.5 border-t border-white/15 pt-6">
            <p id="credits" className="max-w-3xl text-sm leading-relaxed text-[#CFE0EC]">
              Map and terrain data credits: OpenStreetMap contributors, Protomaps, Overture Maps Foundation, Microsoft, Google Open Buildings, tree heights by WRI and Meta, GeoNames, Mapzen/USGS/NOAA terrain, and geoBoundaries.
            </p>
            <p className="max-w-3xl text-sm leading-relaxed text-[#CFE0EC]">
              Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
            </p>
            <p className="text-sm text-[#CFE0EC]">© 2026 James Ryan Gallego. Map data and libraries keep their own licences.</p>
          </div>
        </div>
      </footer>
    </div>
  )
}
