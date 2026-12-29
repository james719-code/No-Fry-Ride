import { asset } from '@/lib/asset'
export function ClosingBand() {
  return (
    <section
      aria-labelledby="closing-band-heading"
      className="bg-[var(--landing-ground)] py-14 sm:py-20"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
        <div className="slide-up landing-media-frame relative overflow-hidden rounded-[28px] bg-[var(--landing-night)]">
          {/* Desktop wide map crop behind directional scrim; mobile shows clean bright map above dark panel */}
          <div className="relative aspect-[16/10] w-full overflow-hidden md:absolute md:inset-0 md:aspect-auto">
            <img
              src={asset('/landing/trip-naga-legazpi.webp')}
              width={1500}
              height={930}
              loading="lazy"
              alt="Wide view of the 3D Bicol terrain map with Mount Mayon and the shaded route curving into Legazpi City"
              style={{ objectPosition: '58% 47%' }}
              className="h-full w-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#0F1A38] via-[#0F1A38]/20 to-transparent md:bg-gradient-to-r md:from-[#0F1A38] md:via-[#0F1A38]/92 md:via-[40%] md:to-transparent md:to-[64%]"
            />
          </div>

          <div className="relative z-10 flex flex-col justify-center px-6 pt-4 pb-8 sm:px-10 sm:pb-10 md:min-h-[410px] md:px-14 md:py-14 lg:min-h-[440px] lg:px-16">
            <div className="max-w-lg space-y-6">
              <h2
                id="closing-band-heading"
                className="landing-display text-balance text-[2.125rem] leading-[1.03] font-extrabold tracking-[-0.03em] text-white drop-shadow-[0_2px_18px_rgba(15,26,56,0.35)] sm:text-[3.35rem]"
              >
                Know your seat before you board.
              </h2>

              <div>
                <a
                  href="/plan/"
                  className="landing-cta focus-light landing-display inline-flex min-h-[52px] items-center justify-center gap-2.5 px-7 py-3.5 text-lg font-extrabold tracking-tight"
                >
                  <span>Find my seat</span>
                  <svg viewBox="0 0 20 20" className="size-5" fill="none" aria-hidden="true">
                    <path
                      d="M4.5 10h11m0 0-4.25-4.25M15.5 10l-4.25 4.25"
                      stroke="currentColor"
                      strokeWidth="2.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
