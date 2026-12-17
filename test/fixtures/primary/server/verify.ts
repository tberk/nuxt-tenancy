import type { RequestEvent } from 'nuxt/server'
import { getHostPort, isValidLabel, normalizeHost } from '../../../../src/runtime/shared/host'
import { matchHost, resolveUnmatched } from '../../../../src/runtime/shared/resolve'
import { getOptions } from '../../../../src/runtime/server/options'
import type { Address } from './tenancy'
import { resolve } from './tenancy'

function requireValid(value: unknown): asserts value {
  if (!value)
    throw new Error('Unverified primary')
}

function root(host: string) {
  return matchHost(host, getOptions().rootDomains).rootDomain
}

// Only the admitted alias may be ambiguous. A destination that would
// redirect again, or cannot select its own root, cannot confirm a move.
function concrete(host: string, address: Address | undefined, dynamic: boolean) {
  if (address === undefined)
    return host
  requireValid(address && typeof address === 'object' && Object.keys(address).length === 1)
  const options = getOptions()
  function check(name: string) {
    requireValid(typeof name === 'string' && !name.includes(':') && name === name.trim())
    const normalized = normalizeHost(name)
    requireValid(normalized && new URL('https://' + normalized).hostname === normalized)
    if (dynamic) {
      requireValid(!Object.hasOwn(options.customDomains, normalized))
      requireValid(resolveUnmatched(normalized, options).state === 'unknown')
    }
    return normalized
  }
  if ('domain' in address)
    return check(address.domain)
  const { rootDomains } = options
  const label = address.subdomain.toLowerCase()
  requireValid(isValidLabel(label) && rootDomains.length)
  for (const suffix of rootDomains)
    check(label + '.' + suffix)
  const suffix = root(host) ?? (rootDomains.length === 1 ? rootDomains[0] : null)
  return suffix && label + '.' + suffix
}

// Fixed HTTP Node fixture. Only simple literal app routes and public
// filters are in scope. Never parse caller input as the authority.
function destination(event: RequestEvent, host: string, target: string, path: string) {
  requireValid(/^\/[a-z0-9/-]+(?:\?[a-z0-9=&-]+)?$/i.test(path) && !path.includes('//'))
  const currentRoot = root(host)
  const local = currentRoot && currentRoot === root(target)
  const port = local && getHostPort(event.req.headers.get('host')!)
  const origin = (local ? 'http://' : 'https://') + target + (port ? ':' + port : '')
  const url = new URL('/app' + path, origin)
  requireValid(url.hostname === target && url.origin === new URL(origin).origin && url.pathname.startsWith('/app/'))
  return url.href
}

export async function getVerifiedPrimaryUrl(event: RequestEvent, { path }: { path: string }): Promise<string | null> {
  const { tenant, tenancy } = event.context
  if (tenancy?.state !== 'tenant' || tenancy.overridden)
    return null

  const { host, tenantId } = tenancy
  const { customDomains, tenants } = getOptions()
  requireValid(typeof tenantId === 'string' && tenantId && tenantId === tenantId.trim())
  const dynamic = tenancy.resolver === 'lookup'
  if (dynamic)
    requireValid(!tenants?.some(record => record.id === tenantId))
  const target = concrete(host, dynamic ? tenant.primary : tenant.addresses[0], dynamic)
  if (!target || target === host)
    return null

  if (dynamic) {
    // Go straight to the backing resolver, outside both reuse paths.
    const [source, owner] = await Promise.all([resolve({ host }), resolve({ host: target })])
    requireValid(source && source.id === tenantId && concrete(host, source.primary, true) === target)
    requireValid(owner && owner.id === tenantId && concrete(target, owner.primary, true) === target)
  }
  else {
    requireValid(customDomains[host] === tenantId && customDomains[target] === tenantId)
    requireValid(concrete(target, tenant.addresses[0], false) === target)
  }
  return destination(event, host, target, path)
}
