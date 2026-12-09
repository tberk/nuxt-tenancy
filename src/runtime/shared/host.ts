const MAX_HOSTNAME_LENGTH = 253
const MAX_LABEL_LENGTH = 63
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/
const PORT_RE = /^\d{1,5}$/
const IPV6_RE = /^\[[0-9a-f:.]+\]$/

/**
 * Normalise a `Host` (or `X-Forwarded-Host`) value to a bare hostname.
 *
 * The result is lowercased, with the port and a trailing dot removed. IPv6
 * literals keep their brackets, such as `[::1]`.
 *
 * Returns `null` for anything that is not a well-formed host: an empty value,
 * whitespace, a path, query or userinfo, non-ASCII characters (browsers send
 * internationalised names as punycode), an empty label, a label that starts or
 * ends with a hyphen or is longer than 63 characters, a name longer than 253
 * characters, or a port outside 0 to 65535. A comma-separated list, as some
 * proxies send in `X-Forwarded-Host`, is rejected too: picking an entry is the
 * caller's decision.
 */
export function normalizeHost(input: string | null | undefined): string | null {
  if (typeof input !== 'string')
    return null

  const value = input.trim().toLowerCase()
  if (!value || value.length > MAX_HOSTNAME_LENGTH + 7)
    return null

  let host = value
  let port: string | undefined

  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    if (end === -1)
      return null
    const rest = host.slice(end + 1)
    host = host.slice(0, end + 1)
    if (rest) {
      if (!rest.startsWith(':'))
        return null
      port = rest.slice(1)
    }
    if (!IPV6_RE.test(host) || !host.includes(':'))
      return null
  }
  else {
    const colon = host.indexOf(':')
    if (colon !== -1) {
      port = host.slice(colon + 1)
      host = host.slice(0, colon)
    }
  }

  if (port !== undefined && (!PORT_RE.test(port) || Number(port) > 65_535))
    return null

  if (host.startsWith('['))
    return host

  if (host.endsWith('.'))
    host = host.slice(0, -1)

  if (!host || host.length > MAX_HOSTNAME_LENGTH)
    return null

  for (const label of host.split('.')) {
    if (label.length > MAX_LABEL_LENGTH || !LABEL_RE.test(label))
      return null
  }

  return host
}

/**
 * Whether `value` is a single DNS label, such as a subdomain or tenant id
 * taken from one.
 */
export function isValidLabel(value: string): boolean {
  return value.length <= MAX_LABEL_LENGTH && LABEL_RE.test(value)
}

/**
 * The port of a raw `Host` value, such as `3000` for `acme.localhost:3000`, or
 * `null` when it has none. Expects a value that `normalizeHost()` accepts.
 */
export function getHostPort(input: string): string | null {
  return /:(\d{1,5})$/.exec(input.trim())?.[1] ?? null
}
