/** Add request header names to a `Vary` response header value. */
export function mergeVary(existing: string | null | undefined, names: readonly string[]): string {
  const fields: string[] = []
  const seen = new Set<string>()
  // Nitro v3 can repeat a name the route's own headers already list.
  for (const field of [...(existing ?? '').split(','), ...names]) {
    const name = field.trim()
    if (name === '*')
      return '*'
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase())
      fields.push(name)
    }
  }
  return fields.join(', ')
}

/** The request inputs that select one tenant-independent or admitted response. */
export interface CacheIdentity {
  /** The outcome of admission, or `excluded` for a path that skips tenancy. */
  state: string
  /** The case-sensitive owner. `null` outside a tenant. */
  tenantId: string | null
  scheme: string | null
  /** The host as sent, with its port, after trusted forwarding. */
  authority: string | null
  /** The resolved host. In development it can be a simulated one. */
  host: string | null
  simulated: boolean
  method: string
  pathname: string
  search: string
  /** Each varied request header with its value, in the rule's order. */
  headers: [name: string, value: string | null][]
}

/**
 * Serialize the identity for hashing. A structured value keeps fields
 * apart, so no host, path or header can imitate another field.
 */
export function serializeCacheIdentity(identity: CacheIdentity): string {
  const { state, tenantId, scheme, authority, host, simulated, method, pathname, search, headers } = identity
  return JSON.stringify([state, tenantId, scheme, authority, host, simulated, method, pathname, search, headers])
}
