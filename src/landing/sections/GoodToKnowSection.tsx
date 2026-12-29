export function GoodToKnowSection() {
  return (
    <section
      aria-labelledby="good-to-know-heading"
      className="bg-[var(--landing-teal)] py-16 text-white sm:py-22"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start lg:gap-12">
          <div className="slide-left space-y-3 lg:col-span-4">
            <h2
              id="good-to-know-heading"
              className="landing-display text-[2.125rem] leading-[1.06] font-extrabold tracking-[-0.03em] text-white sm:text-[2.875rem]"
            >
              Good to know
            </h2>
            <p className="text-base leading-relaxed text-[#D8EEF2] sm:text-lg">
              What the planner models, and its limits.
            </p>
          </div>

          <dl className="grid grid-cols-1 gap-x-10 gap-y-8 sm:grid-cols-2 lg:col-span-8">
            <div className="slide-up border-t border-white/25 pt-4">
              <dt className="landing-display text-xl font-bold tracking-tight text-white">
                Bicol only
              </dt>
              <dd className="mt-2 text-base leading-relaxed text-[#E7F5F7]">
                Built for roads and towns across the Bicol Region: Albay, Camarines Norte, Camarines Sur, Catanduanes, Masbate, and Sorsogon.
              </dd>
            </div>

            <div className="slide-up border-t border-white/25 pt-4">
              <dt className="landing-display text-xl font-bold tracking-tight text-white">
                Clear sky only
              </dt>
              <dd className="mt-2 text-base leading-relaxed text-[#E7F5F7]">
                Models direct sun against the road and its slopes, the cabin windows and the larger mountains. It does not factor in clouds, window tint, small hills or live traffic. Shade from buildings and trees is counted only for walks in town. It assumes about half the seats are taken.
              </dd>
            </div>

            <div className="slide-up border-t border-white/25 pt-4">
              <dt className="landing-display text-xl font-bold tracking-tight text-white">
                Travel times are estimates
              </dt>
              <dd className="mt-2 text-base leading-relaxed text-[#E7F5F7]">
                Trip timing is based on GPS recordings of real drives in Bicol and reported bus and van times. Stops, detours, and traffic can shift when the sun hits your seat.
              </dd>
            </div>

            <div className="slide-up border-t border-white/25 pt-4">
              <dt className="landing-display text-xl font-bold tracking-tight text-white">
                Stays on your device
              </dt>
              <dd className="mt-2 text-base leading-relaxed text-[#E7F5F7]">
                Routing and seat calculations run locally in your browser. Nothing you type leaves your device.
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  )
}
