import { asset } from '@/lib/asset'
import { SunPathChart } from './SunPathChart'

export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="bg-[var(--landing-sky)] py-16 sm:py-24"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
        <div className="slide-up mb-12 max-w-2xl space-y-3 sm:mb-16">
          <h2
            id="how-it-works-heading"
            className="landing-display text-[2.125rem] leading-[1.03] font-extrabold tracking-[-0.03em] text-[var(--landing-ink)] sm:text-[3.5rem]"
          >
            How it works
          </h2>
          <p className="text-base leading-relaxed text-[var(--landing-ink-muted)] sm:text-lg">
            We follow the road, the sun and the windows of your ride, then show you which seats stay in the shade.
          </p>
        </div>

        <div className="space-y-18 sm:space-y-24 lg:space-y-28">
          {/* Moment 1: Your route on real roads (copy left, large zoomed map crop right) */}
          <article className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
            <div className="slide-left space-y-4 lg:col-span-4">
              <h3 className="landing-display text-balance text-[1.875rem] leading-[1.05] font-extrabold tracking-[-0.025em] text-[var(--landing-ink)] sm:text-[2.5rem]">
                Your route on real roads
              </h3>
              <p className="text-base leading-relaxed text-[var(--landing-ink-muted)] sm:text-[1.0625rem]">
                Highways in Bicol wind around hills, coastlines, and town centres. A ride that leaves town heading south often turns east for miles before reaching the terminal.
              </p>
              <p className="text-base leading-relaxed text-[var(--landing-ink-muted)] sm:text-[1.0625rem]">
                We trace every bend along the real road network so we know which way you are facing on each stretch of the trip.
              </p>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-[0.9375rem] font-semibold text-[var(--landing-ink)]">
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-block size-3 rounded-full bg-[#D97B12]"
                  />
                  Sunlit stretch
                </span>
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-block size-3 rounded-full bg-[#156E7D]"
                  />
                  Shaded stretch
                </span>
              </div>
            </div>

            <div className="slide-right lg:col-span-8">
              <div className="landing-media-frame overflow-hidden rounded-3xl bg-[var(--landing-sky-deep)]">
                {/* Close crop on the winding orange-to-teal road bends, vehicle, and sun arc */}
                <img
                  src={asset('/landing/trip-daet-naga.webp')}
                  width={1500}
                  height={930}
                  loading="lazy"
                  alt="Close-up crop of the 3D Bicol highway winding from Daet to Naga City, coloured orange along sunlit bends and deep teal where the cabin stays shaded"
                  style={{ objectPosition: '46% 36%' }}
                  className="aspect-[16/10] w-full origin-[47%_38%] scale-[1.24] object-cover"
                />
              </div>
            </div>
          </article>

          {/* Moment 2: The sun's position minute by minute (real sun chart left, copy right) */}
          <article className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
            <div className="slide-left order-2 lg:order-1 lg:col-span-7">
              <SunPathChart />
            </div>

            <div className="slide-right order-1 space-y-4 lg:order-2 lg:col-span-5">
              <h3 className="landing-display text-balance text-[1.875rem] leading-[1.05] font-extrabold tracking-[-0.025em] text-[var(--landing-ink)] sm:text-[2.5rem]">
                The sun&apos;s position minute by minute
              </h3>
              <p className="text-base leading-relaxed text-[var(--landing-ink-muted)] sm:text-[1.0625rem]">
                For your exact departure date and time, we work out where the sun is and how high it stands at each step along the route.
              </p>
              <p className="text-base leading-relaxed text-[var(--landing-ink-muted)] sm:text-[1.0625rem]">
                A high noon sun in March barely slips past a bus roofline, while a lower December sun reaches right across the aisle.
              </p>
            </div>
          </article>

          {/* Moment 3: Your seat and its windows (copy left, large bus interior overlapped by seat map right) */}
          <article className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-10">
            <div className="slide-left space-y-4 lg:col-span-4">
              <h3 className="landing-display text-balance text-[1.875rem] leading-[1.05] font-extrabold tracking-[-0.025em] text-[var(--landing-ink)] sm:text-[2.5rem]">
                Your seat and its windows
              </h3>
              <p className="text-base leading-relaxed text-[var(--landing-ink-muted)] sm:text-[1.0625rem]">
                Every bus, van, car, and jeepney has different roof overhang, seat spacing, and window height.
              </p>
              <p className="text-base leading-relaxed text-[var(--landing-ink-muted)] sm:text-[1.0625rem]">
                We check whether direct sun clears the roof and passes through the glass onto each seat, then highlight the coolest places to sit.
              </p>
            </div>

            <div className="slide-right lg:col-span-8">
              <div className="relative pb-14 sm:pr-14 sm:pb-8 lg:pr-18">
                <div className="landing-media-frame overflow-hidden rounded-3xl bg-white">
                  <img
                    src={asset('/landing/inside-bus.webp')}
                    width={1448}
                    height={959}
                    loading="lazy"
                    alt="3D view inside a provincial bus showing passengers shaded in deep teal on the left side and lit in bright orange next to the sunlit right windows"
                    style={{ objectPosition: '46% 50%' }}
                    className="aspect-[1448/959] w-full scale-[1.01] object-cover"
                  />
                </div>

                <div className="landing-seatmap-card absolute right-1 bottom-0 w-[38%] max-w-[156px] overflow-hidden rounded-2xl bg-[#FAF8F4] p-1.5 sm:right-0 sm:bottom-0 sm:w-[31%] sm:max-w-[235px] sm:rounded-[22px] sm:p-2">
                  <img
                    src={asset('/landing/seat-map.webp')}
                    width={401}
                    height={785}
                    loading="lazy"
                    alt="Overhead three-plus-two bus seat map showing minutes of direct sun per seat, with shaded teal seats marked on the left and sunlit orange seats on the right"
                    className="block h-auto w-full rounded-xl"
                  />
                </div>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  )
}
