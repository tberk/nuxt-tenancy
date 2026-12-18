import { getRequestProtocol } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import { primaryHost } from '../shared/directory'
import { hostOrigin, isValidLabel, normalizeHost, parseAuthority, requestProtocol } from '../shared/host'
import { getTenantById, matchHost, resolveTenant } from '../shared/resolve'
import type { ResolvedTenancyOptions, TenantRecordInput } from '../shared/types'
import type { TenancyEvent } from './context'
import { getOptions } from './options'
import { getHeaders, readRequestHost, resolveHost } from './resolver'

/** Only a host that resolves to this tenant can be linked. */
async function verify(options: ResolvedTenancyOptions, host: string, id: string) {
  const target = await resolveHost(options, host)
  return target.tenant?.id === id ? target.tenant : null
}

async function primaryOrigin(options: ResolvedTenancyOptions, id: string, url: string): Promise<string | null> {
  let primary: URL
  try {
    primary = new URL(url)
  }
  catch {
    return null
  }
  const host = normalizeHost(primary.host)
  if ((primary.protocol !== 'https:' && primary.protocol !== 'http:') || !host)
    return null
  return await verify(options, primary.host, id) ? primary.origin : null
}

/** A tenant's HTTP(S) origin, or null without an unambiguous, verified host. */
export async function getTenantUrl(input: string | TenantRecordInput, event: TenancyEvent, rootDomain?: string): Promise<string | null> {
  const options = getOptions()
  const id = typeof input === 'string' ? input : input.id
  const configured = getTenantById(id, options)
  const request = event as RequestEvent
  const raw = readRequestHost(request, options)
  const authority = parseAuthority(raw)
  if (!authority)
    return null
  const { host, port } = authority
  const currentRoot = matchHost(host, options.rootDomains).rootDomain
  const transport = getRequestProtocol(request, { xForwardedProto: false })
  const protocol = requestProtocol(getHeaders(request), options, transport === 'https' ? 'https' : 'http')
  if (!protocol)
    return null

  if (configured?.primary) {
    const destination = primaryHost(configured.primary, options.rootDomains, rootDomain ?? currentRoot)
    if (!destination || resolveTenant(destination, options).tenantId !== configured.id)
      return null
    const local = destination === host || (currentRoot && matchHost(destination, options.rootDomains).rootDomain === currentRoot)
    return hostOrigin(destination, local ? protocol : 'https', local ? port : null)
  }

  if (typeof input !== 'string' && rootDomain === undefined && input.site?.url)
    return primaryOrigin(options, id, input.site.url)
  const root = rootDomain ?? currentRoot ?? (options.rootDomains.length === 1 ? options.rootDomains[0] : null)
  if (!root || !options.rootDomains.includes(root) || !isValidLabel(id))
    return null
  const destination = `${id}.${root}`
  const target = await verify(options, destination, id)
  if (!target)
    return null
  // A lookup by subdomain may have supplied a primary URL for a bare id.
  if (rootDomain === undefined && target.site?.url)
    return primaryOrigin(options, id, target.site.url)

  const local = currentRoot === root
  return hostOrigin(destination, local ? protocol : 'https', local ? port : null)
}
