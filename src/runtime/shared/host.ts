const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/

export function isValidLabel(value: string): boolean {
  return value.length <= 63 && LABEL_RE.test(value)
}

export function normalizeLabel(value: unknown): string | null {
  // Reject non-ASCII before folding (e.g. the Kelvin sign folds to ASCII k).
  if (typeof value !== 'string' || /[^A-Z0-9-]/i.test(value))
    return null
  const label = value.toLowerCase()
  return isValidLabel(label) ? label : null
}

export interface Authority {
  host: string
  port: string | null
}

/** Parse one HTTP authority. Never let the URL parser infer credentials, a path or a numeric host. */
export function parseAuthority(input: unknown): Authority | null {
  if (typeof input !== 'string' || input.length > 260)
    return null
  const parts = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?$/i.exec(input)
  if (!parts || (parts[2] && Number(parts[2]) > 65535))
    return null
  const port = parts[2] ? String(Number(parts[2])) : null
  const literal = parts[1]!.startsWith('[')
  let host = parts[1]!.toLowerCase().replace(/\.$/, '')
  if (!literal && (host.length > 253 || !host.split('.').every(isValidLabel)))
    return null

  // WHATWG URLs reinterpret e.g. 127.1, octal and hex IPv4, and reject
  // some otherwise plausible DNS labels. IPv6 has a unique compressed form.
  const url = URL.parse(`https://${host}`)
  if (!url || (!literal && url.hostname !== host))
    return null
  host = url.hostname
  return { host, port }
}

export function normalizeHost(input: string | null | undefined): string | null {
  return parseAuthority(input)?.host ?? null
}

export function getHostPort(input: string): string | null {
  return parseAuthority(input)?.port ?? null
}

export interface HeaderReader {
  get: (name: string) => string | null
}

export function getRequestHost(headers: HeaderReader, options: { trustForwardedHost: boolean }): string | null {
  const forwarded = options.trustForwardedHost ? headers.get('x-forwarded-host') : null
  if (forwarded === null)
    return headers.get('host')
  // An empty final value must never select an earlier, client-controlled entry.
  return forwarded.slice(forwarded.lastIndexOf(',') + 1).replace(/^[ \t]+|[ \t]+$/g, '') || null
}

export type Protocol = 'http' | 'https'

export function requestProtocol(headers: HeaderReader, options: { trustForwardedProto: boolean }, transport: Protocol): Protocol | null {
  const proto = options.trustForwardedProto ? headers.get('x-forwarded-proto') : null
  if (proto === null)
    return transport
  return proto === 'http' || proto === 'https' ? proto : null
}

/** Construct an origin only for a canonical hostname and a validated port. */
export function hostOrigin(host: string, protocol: Protocol, port: string | null): string | null {
  const authority = host + (port === null ? '' : ':' + port)
  const parsed = parseAuthority(authority)
  if (parsed?.host !== host || parsed.port !== port)
    return null
  const url = new URL(`${protocol}://${authority}`)
  return url.hostname === host ? url.origin : null
}
