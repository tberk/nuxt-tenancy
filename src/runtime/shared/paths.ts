/**
 * The endpoint that returns the request's public tenant, below `app.baseURL`.
 * The app asks it when the page carries no tenant. Double underscores mark it
 * as internal, like Nuxt's own `/__nuxt_error`.
 */
export const TENANCY_ENDPOINT = '/__tenancy'

/**
 * The global that the script of a prerendered page sets to the tenant's
 * prefix, such as `/acme`, when it serves the page below it. The app writes
 * the links of the page then, and only then.
 */
export const PRERENDER_PREFIX_GLOBAL = '__NUXT_TENANCY_PREFIX__'

/**
 * Whether a request path is excluded from tenant resolution.
 *
 * An entry matches the path itself and anything below it on a segment
 * boundary: `/healthz` matches `/healthz`, `/healthz/` and `/healthz/live`,
 * but not `/healthzz`. The query string and fragment are ignored, and so is
 * a trailing slash on the entry.
 */
export function isIgnoredPath(path: string, ignorePaths: readonly string[]): boolean {
  if (!ignorePaths.length)
    return false

  const pathname = stripSearch(path)

  return ignorePaths.some((entry) => {
    const prefix = entry.length > 1 && entry.endsWith('/') ? entry.slice(0, -1) : entry
    if (prefix === '/')
      return true
    return pathname === prefix || pathname.startsWith(`${prefix}/`)
  })
}

function stripSearch(path: string): string {
  const end = path.search(/[?#]/)
  return end === -1 ? path : path.slice(0, end)
}
