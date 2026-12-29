/** Filled in by build/mapFiles.ts when building. Missing or empty locally, so nothing is cached there. */
declare const __ASSET_VERSIONS__: Record<string, string>

const VERSIONS = typeof __ASSET_VERSIONS__ === 'undefined' ? {} : __ASSET_VERSIONS__

/**
 * Adds the version of a file from `public/` to its address. Browsers keep these files for a year
 * (see public/_headers), so a new version needs a new address to be picked up.
 */
export function asset(path: string): string {
  const version = VERSIONS[path.split('/')[1]]
  return version ? `${path}?v=${version}` : path
}
