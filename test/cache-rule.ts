import { readFileSync } from 'node:fs'

// Nuxt selects its Nitro v3 builder when the workspace declares `nitro`.
const { devDependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
export const nitroMajor = devDependencies.nitro ? 3 : 2

/**
 * A timed route cache in the mode qualified for the builder under test:
 * numeric SWR on Nitro v2, an explicit blocking cache on Nitro v3.
 */
export function timed(seconds: number, varies?: string[]) {
  if (nitroMajor === 2)
    return { swr: seconds, ...varies && { cache: { varies } } }
  return { cache: { maxAge: seconds, swr: false, ...varies && { varies } } }
}

/** The same choice as source text, for statically extracted route rules. */
export function timedSource(seconds: number) {
  return nitroMajor === 2 ? `swr: ${seconds}` : `cache: { maxAge: ${seconds}, swr: false }`
}

/** The `Cache-Control` a timed route sends on each builder. */
export function timedControl(seconds: number) {
  return nitroMajor === 2 ? `s-maxage=${seconds}, stale-while-revalidate` : `max-age=${seconds}`
}
