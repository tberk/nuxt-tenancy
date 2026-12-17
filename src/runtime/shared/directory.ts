import { normalizeLabel, parseAuthority } from './host'
import type { ConfiguredTenant, StaticTenant, Tenant, TenantAddress, TenantIndex } from './types'

/** Thrown for invalid `tenancy` options, so the build stops with a clear message. */
export class TenancyConfigError extends Error {
  constructor(message: string) {
    super(`[nuxt-tenancy] ${message}`)
    this.name = 'TenancyConfigError'
  }
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value))
      deepFreeze(child)
  }
  return value
}

/** Omit undefined object fields before compiling snapshots. Array positions must survive JSON unchanged. */
function normalizeConfigData(value: unknown, invalid: (problem: string) => never, parents = new Set<object>()): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value))
    return value
  if ((!Array.isArray(value) && !isPlainObject(value)) || parents.has(value))
    return invalid('non-serializable data. Use plain JSON values.')
  parents.add(value)
  const normalized = Array.isArray(value)
    ? Array.from(value, child => normalizeConfigData(child, invalid, parents))
    : Object.fromEntries(Object.entries(value)
        .filter(([, child]) => child !== undefined)
        .map(([key, child]) => [key, normalizeConfigData(child, invalid, parents)]))
  parents.delete(value)
  return normalized
}

function normalizeAddress(value: unknown, field: string, invalid: (problem: string) => never): TenantAddress {
  if (isPlainObject(value) && Object.keys(value).length === 1) {
    if (Object.hasOwn(value, 'domain')) {
      const parsed = parseAuthority(value.domain)
      if (!parsed || parsed.port !== null)
        return invalid(`an invalid "${field}.domain". Supply a hostname without a port.`)
      return { domain: parsed.host }
    }
    if (Object.hasOwn(value, 'subdomain')) {
      const label = normalizeLabel(value.subdomain)
      if (!label)
        return invalid(`an invalid "${field}.subdomain". Supply one DNS label or set explicit addresses for this ID.`)
      return { subdomain: label }
    }
  }
  return invalid(`an invalid "${field}". Supply exactly one of "domain" and "subdomain".`)
}

/** Validate the module-owned shape. Application fields are erased by TypeScript. */
export function normalizeTenant(value: unknown, source: 'config'): ConfiguredTenant
export function normalizeTenant(value: unknown, source: 'lookup' | 'job'): Tenant
export function normalizeTenant(value: unknown, source: 'config' | 'lookup' | 'job'): Tenant | ConfiguredTenant {
  const caller = source === 'lookup' ? 'The tenant resolver returned' : 'runWithTenant() got'
  if (!isPlainObject(value) || typeof value.id !== 'string' || !value.id.trim()) {
    const hint = 'Supply a plain object with a nonempty "id".'
    if (source === 'config')
      throw new TenancyConfigError(`"tenants" contains an invalid entry. ${hint}`)
    throw new TypeError(`[nuxt-tenancy] ${caller} an invalid tenant. ${hint}`)
  }

  const { id, addresses, primary } = value
  function invalid(problem: string): never {
    if (source === 'config')
      throw new TenancyConfigError(`"tenants" entry "${id}" has ${problem}`)
    throw new TypeError(`[nuxt-tenancy] ${caller} tenant "${id}" with ${problem}`)
  }

  if (id.trim() !== id)
    invalid('surrounding whitespace in "id".')

  // Jobs can receive a record from either source. An undefined optional field is absent.
  if (source === 'config' && primary !== undefined)
    invalid('a "primary" field. Set "addresses" on configured tenants instead.')
  if (source === 'lookup' && addresses !== undefined)
    invalid('an "addresses" field. A lookup can supply a single "primary" address.')
  if (addresses !== undefined && primary !== undefined)
    invalid('both "addresses" and "primary". Supply only one of them.')
  for (const key of Object.keys(value)) {
    if (key === 'id' || key === 'public' || key === 'private' || key === 'site' || key === 'addresses' || key === 'primary')
      continue
    invalid(`an unexpected field "${key}". Move application data under "private" or "public".`)
  }
  for (const key of ['public', 'private', 'site']) {
    if (value[key] !== undefined && !isPlainObject(value[key]))
      invalid(`a "${key}" field that is not a plain object.`)
  }
  const data = {
    id,
    public: value.public ?? {},
    private: value.private ?? {},
    ...(value.site !== undefined && { site: value.site }),
  } as Omit<Tenant, 'primary'>
  if (source === 'config' || addresses !== undefined) {
    const list = addresses === undefined ? [{ subdomain: id }] : addresses
    if (!Array.isArray(list) || !list.length)
      return invalid('an invalid "addresses" list. Supply at least one address.')
    const normalized = Array.from(list, (address, i) => normalizeAddress(address, `addresses[${i}]`, invalid))
    if (source === 'config') {
      const config = normalizeConfigData(data, invalid) as typeof data
      return { ...config, addresses: normalized as [TenantAddress, ...TenantAddress[]] }
    }
    return { ...data, primary: normalized[0]! }
  }
  if (source === 'lookup')
    return primary === undefined ? data : { ...data, primary: primary as TenantAddress }
  return primary === undefined ? data : { ...data, primary: normalizeAddress(primary, 'primary', invalid) }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null)
    return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

/** Resolve a normalized primary in a chosen root, or in the only available root. */
export function primaryHost(address: TenantAddress, roots: readonly string[], root: string | null): string | null {
  if (root !== null && !roots.includes(root))
    return null
  if (address.domain !== undefined)
    return address.domain
  const suffix = root ?? (roots.length === 1 ? roots[0] : null)
  return suffix ? `${address.subdomain}.${suffix}` : null
}

/** Compile once per effective configuration. Only exact domains may own a root. */
export function compileDirectory(roots: string[], apex: string[], reserved: string[], tenants: ConfiguredTenant[] | null): TenantIndex {
  const byId = new Map<string, StaticTenant>()
  const byHost = new Map<string, { tenant: StaticTenant, address: TenantAddress }>()
  const declarations = new Map<string, string>()
  const rootNames = new Map<string, string>()
  const ids = new Map<string, string>()

  function claim(names: Map<string, string>, name: string, declaration: string) {
    const previous = names.get(name)
    if (previous)
      throw new TenancyConfigError(`"${name}" is claimed by both ${previous} and ${declaration}.`)
    names.set(name, declaration)
  }

  roots.forEach((root, i) => claim(rootNames, root, `rootDomains[${i}]`))

  function expand(label: string, declaration: string, register?: (host: string) => void) {
    for (const root of roots) {
      const host = `${label}.${root}`
      if (rootNames.has(host))
        throw new TenancyConfigError(`"${host}" is claimed by both ${rootNames.get(host)} and ${declaration} under "${root}".`)
      if (parseAuthority(host)?.host !== host)
        throw new TenancyConfigError(`${declaration} cannot expand to a valid hostname under "${root}".`)
      claim(declarations, host, declaration)
      register?.(host)
    }
  }

  apex.forEach((label, i) => expand(label, `apexSubdomains[${i}]`))
  reserved.forEach((label, i) => expand(label, `reservedSubdomains[${i}]`))
  tenants?.forEach(({ addresses, ...data }, i) => {
    const name = `tenants[${i}] ("${data.id}")`
    claim(ids, data.id, name)
    const tenant = deepFreeze(structuredClone({ ...data, primary: addresses[0] }))
    byId.set(data.id, tenant)
    addresses.forEach((address, j) => {
      const declaration = `${name}.addresses[${j}]`
      const binding = { tenant, address: Object.freeze({ ...address }) }
      if (address.domain !== undefined) {
        claim(declarations, address.domain, declaration)
        byHost.set(address.domain, binding)
      }
      else {
        if (!roots.length)
          throw new TenancyConfigError(`${declaration} requires a root domain. Set "rootDomains" or supply an exact "domain".`)
        expand(address.subdomain, declaration, host => byHost.set(host, binding))
      }
    })
  })
  return { byId, byHost, list: tenants ? Object.freeze([...byId.values()]) : null }
}
