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

/** The cookie path and default destination for a development switch. */
export function overrideBase(base = '/'): string {
  return base.endsWith('/') ? base : base + '/'
}

/**
 * Where the endpoint sends the browser once the override is set or cleared:
 * a path under the fixed app base, or `null` for anything else, so the endpoint never
 * redirects to another site.
 */
export function getReturnPath(value: unknown, base = '/'): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\'))
    return null
  // Browsers drop tabs and line breaks from a URL, so `/\t/evil.com` would
  // lead to another site: no control character is taken.
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code < 0x20 || code === 0x7F)
      return null
  }
  // Check again after URL normalization. Dot segments can otherwise
  // take the browser outside the path covered by the override cookie.
  const path = URL.parse(value, 'http://localhost')?.pathname
  return path?.startsWith(overrideBase(base)) && !path.startsWith('//') ? value : null
}
