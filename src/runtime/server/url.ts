import { getRequestProtocol } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import { getHostPort, isValidLabel, normalizeHost } from '../shared/host'
import { getTenantById, matchHost } from '../shared/resolve'
import type { ResolvedTenancyOptions, TenantRecordInput } from '../shared/types'
import type { TenancyEvent } from './context'
import { getOptions } from './options'
import { readRequestHost, resolveHost } from './resolver'

/** Only a host that resolves to this tenant without a header or path can be linked. */
async function verify(event: RequestEvent, options: ResolvedTenancyOptions, host: string, id: string) {
  const resolvers = options.resolvers.filter(name => name !== 'header' && name !== 'path')
  const target = await resolveHost(event, { ...options, resolvers }, host, null)
  return target.tenant?.id === id ? target.tenant : null
}

/** The same verified origin for links and primary-host redirects. */
export async function primaryOrigin(event: RequestEvent, options: ResolvedTenancyOptions, id: string, url: string, currentHost?: string): Promise<string | null> {
  let primary: URL
  try {
    primary = new URL(url)
  }
  catch {
    return null
  }
  const host = normalizeHost(primary.host)
  if ((primary.protocol !== 'https:' && primary.protocol !== 'http:') || !host || host === currentHost)
    return null
  return await verify(event, options, primary.host, id) ? primary.origin : null
}

/** A tenant's HTTP(S) origin, or null without an unambiguous, verified host. */
export async function getTenantUrl(input: string | TenantRecordInput, event: TenancyEvent, rootDomain?: string): Promise<string | null> {
  const options = getOptions()
  const tenant = typeof input === 'string' ? getTenantById(input, options) : input
  const { id } = tenant
  const request = event as RequestEvent
  const raw = readRequestHost(request, options)
  const host = normalizeHost(raw)
  const currentRoot = host && matchHost(host, options.rootDomains).rootDomain
  let destination: string
  if (rootDomain === undefined && tenant.site?.url)
    return primaryOrigin(request, options, id, tenant.site.url)

  const aliases = rootDomain === undefined && options.resolvers.includes('customDomain')
    ? Object.keys(options.customDomains).filter(key => options.customDomains[key] === id)
    : []
  if (aliases.length > 1)
    return null
  if (aliases.length) {
    destination = aliases[0]!
  }
  else {
    const root = rootDomain ?? currentRoot ?? (options.rootDomains.length === 1 ? options.rootDomains[0] : null)
    if (!root || !options.rootDomains.includes(root) || !isValidLabel(id))
      return null
    destination = `${id}.${root}`
  }

  const target = await verify(request, options, destination, id)
  if (!target)
    return null
  // A lookup by subdomain may have supplied a primary URL for a bare id.
  if (rootDomain === undefined && target.site?.url)
    return primaryOrigin(request, options, id, target.site.url)

  const protocol = getRequestProtocol(request, { xForwardedProto: options.trustForwardedProto })
  const port = raw && host && (destination === host || (currentRoot && destination.endsWith(`.${currentRoot}`))) ? getHostPort(raw) : null
  const url = new URL(`${protocol}://${destination}${port ? `:${port}` : ''}`)
  return url.hostname === destination ? url.origin : null
}
