import { createError, useRuntimeConfig } from 'nuxt/server'
import { capabilities } from '#nuxt-tenancy/cache'
import nitro from '#nuxt-tenancy/nitro'
import { baseURL } from '#nuxt-tenancy/targets'
import { isPlainObject, normalizeTenant, primaryHost } from '../shared/directory'
import { hostOrigin, parseAuthority } from '../shared/host'
import { matchDirectory, matchHost } from '../shared/resolve'
import type { ResolvedTenancyOptions, TenantRecordInput } from '../shared/types'
import { getAdmission } from './admission'
import type { Snapshot } from './admission'
import { reportServerError } from './diagnostics'
import { availablePrimary } from './lookup'
import { getOptions } from './options'
import { freshOwner } from './resolver'
import type { TenancyEvent, TenantUrlOptions } from './types'
import { appUrl } from './url-path'

function linkHost(input: string | TenantRecordInput, root: string | null, directory: ResolvedTenancyOptions) {
  const id = typeof input === 'string' ? input : input?.id
  const configured = directory.index.byId.get(id)
  if (configured)
    return primaryHost(configured.primary, directory.rootDomains, root)
  if (typeof input === 'string')
    return null

  // Read only routing fields. No need to traverse a directory row's data.
  let primary
  try {
    primary = normalizeTenant({ id, primary: input.primary, addresses: input.addresses }, 'job').primary
  }
  catch {
    return null
  }
  if (!primary)
    return null
  const host = primaryHost(primary, directory.rootDomains, root)
  if (!host)
    return null
  if (directory.wildcardSubdomains) {
    const match = matchDirectory(host, directory)
    return match.state === 'tenant' && match.tenant.id === id ? host : null
  }
  return capabilities.lookup && availablePrimary(primary, directory) ? host : null
}

function destination(host: string, path: string, roots: string[], snapshot?: Snapshot) {
  if (baseURL !== useRuntimeConfig().app.baseURL)
    return null
  const request = snapshot && parseAuthority(snapshot.authority)
  const root = matchHost(host, roots).rootDomain
  const local = snapshot && request && (request.host === host || (root && matchHost(request.host, roots).rootDomain === root))
  const origin = local ? hostOrigin(host, snapshot.scheme, request.port) : hostOrigin(host, 'https', null)
  return origin && appUrl(origin, baseURL, path)
}

/** Build a link from configured or trusted data. Never calls the resolver. */
export function getTenantUrl(input: string | TenantRecordInput, options: TenantUrlOptions = {}): string | null {
  if (!isPlainObject(options))
    return null
  const { event, rootDomain, path = '/' } = options
  const directory = getOptions()
  const snapshot = event && getAdmission(event)
  let root = snapshot?.result.tenancy.rootDomain ?? null
  if (rootDomain !== undefined) {
    const explicit = parseAuthority(rootDomain)
    if (!explicit || explicit.port !== null)
      return null
    root = explicit.host
  }
  const host = linkHost(input, root, directory)
  return host && destination(host, path, directory.rootDomains, snapshot)
}

/** Verify an alias move for this request. The app selects documents and sends the response. */
export async function getVerifiedPrimaryUrl(event: TenancyEvent, options: { path: string }): Promise<string | null> {
  const snapshot = getAdmission(event)
  if (!snapshot)
    return null
  const { tenancy, tenant } = snapshot.result
  if (tenancy.state !== 'tenant' || tenancy.overridden || !tenant?.primary)
    return null
  const directory = getOptions()
  const roots = directory.rootDomains
  const target = primaryHost(tenant.primary, roots, tenancy.rootDomain ?? null)
  if (!target || target === tenancy.host)
    return null

  function failure() {
    nitro.markNoStore(event)
    return createError({ status: 503, statusText: 'Primary Verification Failed' })
  }
  if (!isPlainObject(options) || Reflect.ownKeys(options).some(key => key !== 'path'))
    throw failure()
  const { path } = options
  if (typeof path !== 'string' || path.includes('#'))
    throw failure()
  const url = destination(target, path, roots, snapshot)
  if (!url)
    throw failure()

  // Sequential reads also work with maxPending: 1. Each side must still
  // select this exact target under its own root, including the target itself.
  for (const host of [tenancy.host, target]) {
    let owner
    try {
      owner = await freshOwner(host, directory)
    }
    catch (error) {
      reportServerError('Primary verification failed', error)
      throw failure()
    }
    const root = matchHost(host, roots).rootDomain
    if (owner?.id !== tenancy.tenantId || !owner.primary || primaryHost(owner.primary, roots, root) !== target)
      throw failure()
  }
  nitro.protectPrimaryRedirect?.(event, url)
  return url
}
