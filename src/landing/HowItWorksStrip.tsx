/**
 * One continuous screen-printed 3-panel illustrated strip explaining how No-Fry Ride works:
 * 1. Your route on real roads
 * 2. The sun's position minute by minute
 * 3. Your seat and its windows
 */
export function HowItWorksStrip() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="border-b-4 border-[var(--landing-night)] bg-[var(--landing-mango)] py-12 text-[var(--landing-night)] sm:py-16"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="mb-7 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2
              id="how-it-works-heading"
              className="landing-display mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl"
            >
              How it works
            </h2>
          </div>
          <p className="max-w-md text-sm font-semibold sm:text-base">
            Three steps of plain road and sun geometry, calculated for your exact departure time.
          </p>
        </div>

        {/* Unified 3-panel screen-printed strip (NOT disconnected identical icon cards) */}
        <ol className="landing-ink-shadow grid grid-cols-1 overflow-hidden rounded-xl border-3 border-[var(--landing-night)] bg-[var(--landing-cream)] md:grid-cols-3">
          {/* Panel 1: Your route on real roads */}
          <li className="flex flex-col border-b-3 border-[var(--landing-night)] md:border-r-3 md:border-b-0">
            <div className="border-b-3 border-[var(--landing-night)] bg-[var(--landing-cobalt)]">
              <svg
                viewBox="0 0 360 175"
                className="block w-full"
                aria-hidden="true"
              >
                {/* Flat cobalt backdrop with land & winding highway */}
                <rect width="360" height="175" fill="#1741A8" />
                <path
                  d="M 0 112 Q 70 84 150 96 Q 230 108 360 72 L 360 175 L 0 175 Z"
                  fill="#197038"
                  stroke="#0F1A38"
                  strokeWidth="3"
                />
                {/* Distant Mayon silhouette */}
                <path
                  d="M 218 92 Q 252 62 272 28 L 284 28 Q 304 62 338 80 Z"
                  fill="#0F1A38"
                />
                {/* Real winding road ribbon */}
                <path
                  d="M 26 154 C 78 148 92 108 146 112 C 202 116 218 148 272 136 C 306 128 324 106 340 94"
                  fill="none"
                  stroke="#0F1A38"
                  strokeWidth="22"
                  strokeLinecap="round"
                />
                <path
                  d="M 26 154 C 78 148 92 108 146 112 C 202 116 218 148 272 136 C 306 128 324 106 340 94"
                  fill="none"
                  stroke="#F5B818"
                  strokeWidth="4"
                  strokeDasharray="10 8"
                  strokeLinecap="round"
                />
                {/* Origin and destination pins */}
                <circle cx="34" cy="152" r="9" fill="#FBF4E4" stroke="#0F1A38" strokeWidth="3" />
                <circle cx="332" cy="99" r="9" fill="#C42020" stroke="#0F1A38" strokeWidth="3" />
                {/* Step stamp */}
                <rect x="14" y="14" width="38" height="24" rx="4" fill="#F5B818" stroke="#0F1A38" strokeWidth="2.5" />
                <text x="33" y="30" textAnchor="middle" fontSize="13" fontWeight="900" fill="#0F1A38">01</text>
              </svg>
            </div>
            <div className="flex flex-1 flex-col gap-1.5 p-5">
              <h3 className="landing-display text-xl font-extrabold tracking-tight">
                Your route on real roads
              </h3>
              <p className="text-sm leading-relaxed font-medium text-[var(--landing-night)]/90">
                Traces every turn along Bicol&apos;s real highways and town streets so the vehicle&apos;s compass heading is known at each stretch.
              </p>
            </div>
          </li>

          {/* Panel 2: The sun's position minute by minute */}
          <li className="flex flex-col border-b-3 border-[var(--landing-night)] md:border-r-3 md:border-b-0">
            <div className="border-b-3 border-[var(--landing-night)] bg-[var(--landing-hibiscus)]">
              <svg
                viewBox="0 0 360 175"
                className="block w-full"
                aria-hidden="true"
              >
                {/* Flat horizontal sky bands */}
                <rect x="0" y="0" width="360" height="58" fill="#5B1A4A" />
                <rect x="0" y="58" width="360" height="58" fill="#B81F5B" />
                <rect x="0" y="116" width="360" height="59" fill="#FBF4E4" />
                <line x1="0" y1="116" x2="360" y2="116" stroke="#0F1A38" strokeWidth="3" />

                {/* Sun arc across the sky with minute ticks */}
                <path
                  d="M 46 132 A 134 102 0 0 1 314 132"
                  fill="none"
                  stroke="#0F1A38"
                  strokeWidth="3.5"
                  strokeDasharray="7 7"
                />
                {/* Earlier & later sun stamps */}
                <circle cx="96" cy="70" r="11" fill="#FBF4E4" stroke="#0F1A38" strokeWidth="2.5" />
                <circle cx="264" cy="70" r="11" fill="#C42020" stroke="#0F1A38" strokeWidth="2.5" />
                {/* Active sun with crisp rays */}
                <circle cx="180" cy="36" r="18" fill="#F5B818" stroke="#0F1A38" strokeWidth="3" />
                {/* Azimuth / elevation sight lines down to road marker */}
                <line x1="180" y1="54" x2="180" y2="144" stroke="#0F1A38" strokeWidth="2.5" strokeDasharray="4 4" />
                <line x1="96" y1="81" x2="180" y2="144" stroke="#0F1A38" strokeWidth="2.5" />
                <circle cx="180" cy="144" r="8" fill="#1741A8" stroke="#0F1A38" strokeWidth="3" />
                {/* Time pills */}
                <rect x="70" y="138" width="52" height="20" rx="4" fill="#0F1A38" />
                <text x="96" y="151.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#FBF4E4">8:00 AM</text>
                <rect x="238" y="138" width="52" height="20" rx="4" fill="#0F1A38" />
                <text x="264" y="151.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#FBF4E4">3:30 PM</text>
                {/* Step stamp */}
                <rect x="14" y="14" width="38" height="24" rx="4" fill="#F5B818" stroke="#0F1A38" strokeWidth="2.5" />
                <text x="33" y="30" textAnchor="middle" fontSize="13" fontWeight="900" fill="#0F1A38">02</text>
              </svg>
            </div>
            <div className="flex flex-1 flex-col gap-1.5 p-5">
              <h3 className="landing-display text-xl font-extrabold tracking-tight">
                The sun&apos;s position minute by minute
              </h3>
              <p className="text-sm leading-relaxed font-medium text-[var(--landing-night)]/90">
                Computes the sun&apos;s compass bearing and height above the horizon at each minute of your ride, then compares it with the road.
              </p>
            </div>
          </li>

          {/* Panel 3: Your seat and its windows */}
          <li className="flex flex-col">
            <div className="border-b-3 border-[var(--landing-night)] bg-[var(--landing-leaf)]">
              <svg
                viewBox="0 0 360 175"
                className="block w-full"
                aria-hidden="true"
              >
                <rect width="360" height="175" fill="#197038" />

                {/* Sun rays striking the right side window */}
                <polygon
                  points="360,26 254,60 254,132 360,96"
                  fill="#F5B818"
                  stroke="#0F1A38"
                  strokeWidth="2.5"
                />

                {/* Top-down cabin box with open side windows */}
                <rect
                  x="104"
                  y="34"
                  width="152"
                  height="112"
                  rx="12"
                  fill="#FBF4E4"
                  stroke="#0F1A38"
                  strokeWidth="3.5"
                />
                {/* Left & right window cutouts */}
                <rect x="98" y="54" width="12" height="72" rx="3" fill="#1741A8" stroke="#0F1A38" strokeWidth="2.5" />
                <rect x="250" y="54" width="12" height="72" rx="3" fill="#F5B818" stroke="#0F1A38" strokeWidth="2.5" />

                {/* Left shaded seats */}
                <rect x="122" y="52" width="38" height="28" rx="5" fill="#1741A8" stroke="#0F1A38" strokeWidth="2.5" />
                <rect x="122" y="96" width="38" height="28" rx="5" fill="#1741A8" stroke="#0F1A38" strokeWidth="2.5" />

                {/* Right sunlit seats */}
                <rect x="200" y="52" width="38" height="28" rx="5" fill="#C42020" stroke="#0F1A38" strokeWidth="2.5" />
                <rect x="200" y="96" width="38" height="28" rx="5" fill="#C42020" stroke="#0F1A38" strokeWidth="2.5" />

                {/* Labels */}
                <rect x="116" y="130" width="50" height="18" rx="3" fill="#0F1A38" />
                <text x="141" y="142.5" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#FBF4E4">SHADE</text>
                <rect x="194" y="130" width="50" height="18" rx="3" fill="#F5B818" stroke="#0F1A38" strokeWidth="1.5" />
                <text x="219" y="142.5" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#0F1A38">SUN</text>

                {/* Step stamp */}
                <rect x="14" y="14" width="38" height="24" rx="4" fill="#F5B818" stroke="#0F1A38" strokeWidth="2.5" />
                <text x="33" y="30" textAnchor="middle" fontSize="13" fontWeight="900" fill="#0F1A38">03</text>
              </svg>
            </div>
            <div className="flex flex-1 flex-col gap-1.5 p-5">
              <h3 className="landing-display text-xl font-extrabold tracking-tight">
                Your seat and its windows
              </h3>
              <p className="text-sm leading-relaxed font-medium text-[var(--landing-night)]/90">
                Checks whether sunlight comes through the windows onto each seat, then marks the seats with the least sun.
              </p>
            </div>
          </li>
        </ol>
      </div>
    </section>
  )
}
