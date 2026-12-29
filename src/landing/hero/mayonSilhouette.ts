/**
 * Mayon silhouette profile derived directly from `public/landing/mayon.bin`
 * (192x192 Uint16 LE elevation grid, 26 km around the summit, max 2247 m).
 * Used for SSR and the immediate gradient fallback before Three.js loads.
 */
export const MAYON_SILHOUETTE_VIEWBOX = '0 0 1200 340'

/**
 * Exact 64-column max-elevation ridge profile sampled from `public/landing/mayon.bin`,
 * positioned so the iconic summit sits right of centre (clear of the left headline).
 */
export const MAYON_SILHOUETTE_PATH =
  'M 0 340 L 0 296 L 80 288 L 160 282 L 240 274 L 300 264 L 340 252 L 375 236 L 405 224 L 435 236 L 470 262 L 510 274 L 555 280 L 600 286 L 640 276 L 675 262 L 705 242 L 732 214 L 758 182 L 782 146 L 804 108 L 824 76 L 840 66 L 856 78 L 876 112 L 898 150 L 922 186 L 948 220 L 976 248 L 1006 270 L 1040 286 L 1080 298 L 1130 308 L 1200 314 L 1200 340 Z'

/** Subtle foreground foothills band below Mayon for depth in the static fallback. */
export const MAYON_FOOTHILLS_PATH =
  'M 0 340 L 0 308 Q 180 296 360 306 T 720 304 T 1060 308 L 1200 304 L 1200 340 Z'
