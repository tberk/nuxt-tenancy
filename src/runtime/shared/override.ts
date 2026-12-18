import { normalizeHost } from './host'
import { TenancyConfigError } from './options'

/** A development simulation changes only the host. */
export interface TenancyOverride {
  host: string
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

/**
 * Whether the development override is on: in `nuxt dev`, unless the
 * `devOverride` option turns it off. Throws on a value that is not a boolean.
 */
export function isOverrideEnabled(option: unknown, dev: boolean): boolean {
  if (option !== undefined && typeof option !== 'boolean')
    throw new TenancyConfigError(`"devOverride" must be true or false. Got "${String(option)}".`)
  return dev && option !== false
}

export function parseOverride(input: { host?: unknown, header?: unknown }): TenancyOverride | string {
  if (input.header !== undefined)
    return 'Remove "header". Simulate a tenant by setting "host" to one of its addresses.'
  const host = typeof input.host === 'string' ? normalizeHost(input.host) : null
  return host ? { host } : 'Give a valid "host", such as "acme.example.com", or "clear" to remove the override.'
}

export function serializeOverride(override: TenancyOverride): string {
  return new URLSearchParams({ host: override.host }).toString()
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
  if (params.getAll('host').length !== 1)
    return null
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
