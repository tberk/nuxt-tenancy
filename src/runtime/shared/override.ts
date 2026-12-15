import { normalizeHost } from './host'
import { TenancyConfigError } from './options'

/**
 * The development override: in `nuxt dev`, a request can be resolved as if it
 * came from another host, or with another value of the tenant header, so
 * tenants on custom domains, tenants only the lookup resolver knows and
 * tenants of the header resolver open on `localhost`. The resolvers run as in
 * production on the overridden values.
 */
export interface TenancyOverride {
  /** The host to resolve instead of the request's, normalised and without a port. */
  host?: string
  /** The value of the tenant header to resolve with, for the `header` resolver. */
  header?: string
}

/**
 * The endpoint that sets and clears the override, below `app.baseURL`. It
 * exists in development only.
 */
export const OVERRIDE_ENDPOINT = '/__tenancy/override'

/**
 * The cookie that carries the override from request to request. Host-only,
 * so it holds on the host it was set on, and a session cookie, so it ends
 * with the browser session.
 */
export const OVERRIDE_COOKIE = 'nuxt-tenancy-override'

/**
 * The request header that carries the override to Nitro's route cache, which
 * keys by path and by the headers in `varies`: the request's own host would
 * give an overridden request the entry of the real host. The server sets or
 * removes it on every request, so a value sent by a client is never read.
 */
export const OVERRIDE_HEADER = 'x-nuxt-tenancy-override'

// A tenant id taken from the tenant header, as the `header` resolver accepts it.
const HEADER_VALUE_RE = /^[a-z0-9][\w.-]{0,127}$/i

/**
 * Whether the development override is on: in `nuxt dev`, unless the
 * `devOverride` option turns it off. Throws on a value that is not a boolean.
 */
export function isOverrideEnabled(option: unknown, dev: boolean): boolean {
  if (option !== undefined && typeof option !== 'boolean')
    throw new TenancyConfigError(`"devOverride" must be true or false. Got "${String(option)}".`)
  return dev && option !== false
}

/**
 * Check an override's values, as the endpoint gets them in its query. A
 * header value is taken only when the `header` resolver is on, as no other
 * resolver reads it. Returns the override, or an error message naming the
 * value that is not valid.
 */
export function parseOverride(input: { host?: unknown, header?: unknown }, { header: headerResolver = true }: { header?: boolean } = {}): TenancyOverride | string {
  const override: TenancyOverride = {}
  if (input.host !== undefined && input.host !== '') {
    const host = typeof input.host === 'string' ? normalizeHost(input.host) : null
    if (!host)
      return `"host" must be a host name, such as "acme.example.com". Got "${String(input.host)}".`
    override.host = host
  }
  if (input.header !== undefined && input.header !== '') {
    const header = typeof input.header === 'string' ? input.header.trim() : ''
    if (!HEADER_VALUE_RE.test(header))
      return `"header" must be a tenant id of letters, digits, "_", "-" and ".". Got "${String(input.header)}".`
    if (!headerResolver)
      return '"header" is read only by the "header" resolver, which "resolvers" does not list.'
    override.header = header
  }
  if (!override.host && !override.header)
    return 'Give a "host", a "header" or both, or "clear" to remove the override.'
  return override
}

/** The override as the value of its cookie and of its request header. */
export function serializeOverride(override: TenancyOverride): string {
  const params = new URLSearchParams()
  if (override.host)
    params.set('host', override.host)
  if (override.header)
    params.set('header', override.header)
  return params.toString()
}

/** The override in a cookie's value, or `null` when it is missing or not valid. */
export function deserializeOverride(value: string | null | undefined): TenancyOverride | null {
  if (!value)
    return null
  let params: URLSearchParams
  try {
    params = new URLSearchParams(value)
  }
  catch {
    return null
  }
  const override = parseOverride({ host: params.get('host') ?? undefined, header: params.get('header') ?? undefined })
  return typeof override === 'string' ? null : override
}

/**
 * Where the endpoint sends the browser once the override is set or cleared:
 * a path of this origin, or `null` for anything else, so the endpoint never
 * redirects to another site.
 */
export function getReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\'))
    return null
  // Browsers drop tabs and line breaks from a URL, so `/\t/evil.com` would
  // lead to another site: no control character is taken.
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code < 0x20 || code === 0x7F)
      return null
  }
  return value
}
