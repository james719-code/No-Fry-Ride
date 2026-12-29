/** Filled in by build/mapFiles.ts; empty when running locally, so nothing is cached there. */
declare const __ASSET_VERSIONS__: Record<string, string>

/**
 * Adds the version of a file from `public/` to its address. Browsers keep these files for a year
 * (see public/_headers), so a new version needs a new address to be picked up.
 */
export function asset(path: string): string {
  const version = __ASSET_VERSIONS__[path.split('/')[1]]
  return version ? `${path}?v=${version}` : path
}
