import { isPlainObject } from '../shared/directory'
import { normalizeHost } from '../shared/host'
import { matchHost } from '../shared/resolve'
import type { TenancyResponse } from '../shared/types'

function only(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every(key => keys.includes(key))
}

/** Check the public wire contract without shipping the directory or inferring application fields. */
export function validResponse(value: unknown, hostname: string | null, development: boolean): value is TenancyResponse {
  if (!hostname || normalizeHost(hostname) !== hostname)
    return false
  if (!isPlainObject(value) || !only(value, ['tenant', 'tenancy', 'site']))
    return false
  const { tenant, tenancy, site } = value
  if (!isPlainObject(tenancy))
    return false
  // Server bootstrap strips Site Config's internal priority and context keys.
  if (site !== undefined && (tenancy.state !== 'tenant' || !isPlainObject(site) || Object.keys(site).some(key => key.startsWith('_'))))
    return false

  const { host, rootDomain, subdomain, state, tenantId } = tenancy
  if (typeof host !== 'string' || normalizeHost(host) !== host)
    return false
  const common = ['state', 'tenantId', 'host', 'rootDomain', 'subdomain']
  if (import.meta.dev && development && tenancy.overridden !== undefined) {
    const { overridden } = tenancy
    if (!isPlainObject(overridden) || !only(overridden, ['host']) || overridden.host !== hostname)
      return false
    common.push('overridden')
  }
  else if (host !== hostname)
    return false
  if (rootDomain !== undefined && (typeof rootDomain !== 'string' || normalizeHost(rootDomain) !== rootDomain))
    return false
  const match = matchHost(host, rootDomain ? [rootDomain] : [])
  if ((match.rootDomain ?? undefined) !== rootDomain || (match.subdomain ?? undefined) !== subdomain)
    return false

  if (state !== 'tenant') {
    if (tenant !== null || tenantId !== null)
      return false
    if (state === 'unknown')
      return only(tenancy, [...common, 'reason']) && tenancy.reason === 'no-match' && host !== rootDomain
    return only(tenancy, common) && (state === 'apex' ? host === rootDomain || !!subdomain : state === 'reserved' && !!subdomain)
  }

  const { address, isPrimary, source } = tenancy
  if (!only(tenancy, [...common, 'address', 'isPrimary', 'source']) || !isPlainObject(address)
    || !(typeof isPrimary === 'boolean' || (isPrimary === null && !rootDomain)))
    return false
  if (!isPlainObject(tenant) || !only(tenant, ['id', 'public']) || !isPlainObject(tenant.public)
    || typeof tenantId !== 'string' || !tenantId || tenantId.trim() !== tenantId || tenant.id !== tenantId)
    return false

  const exact = only(address, ['domain']) && address.domain === host
  const relative = only(address, ['subdomain']) && !!subdomain && address.subdomain === subdomain
  if (source === 'static')
    return exact || relative
  if (source === 'lookup')
    return exact && host !== rootDomain
  return source === 'wildcard' && relative && tenantId === subdomain && isPrimary === true
}
