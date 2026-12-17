import { defineEventHandler, matchRouteRules } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import { isIgnoredPath } from '../../../../src/runtime/shared/paths'
import { normalizeHost } from '../../../../src/runtime/shared/host'
import { isInScope, stripBase } from '../../../../src/runtime/shared/scope'
import { matchDirectory, resolveUnmatched } from '../../../../src/runtime/shared/resolve'
import { callTenancyHook } from '../../../../src/runtime/server/resolver'
import { getOptions } from '../../../../src/runtime/server/options'
import { partition } from './partition'
import { admitted, consume, origin } from './pin'
import resolver from './tenancy'
import { trace } from './state'

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value))
      freeze(child)
    Object.freeze(value)
  }
  return value
}

// Call the fixture's cache:false resolver directly. 0.6's lookup wrapper
// would still share an outstanding promise for the same host.
async function resolve(authority: string, scheme: string, simulated?: string) {
  const options = getOptions()
  const real = normalizeHost(authority)!
  const host = simulated ?? real
  const directory = matchDirectory(host, options)
  const { match } = directory
  const fallback = resolveUnmatched(host, directory)
  const tenant = fallback.state === 'unknown' ? await resolver.resolve(host) : null
  const tenancy = tenant
    ? { state: 'tenant', host, tenantId: tenant.id, resolver: 'lookup', ...match }
    : fallback
  return freeze(structuredClone({
    tenancy: simulated ? { ...tenancy, overridden: { host: real } } : tenancy,
    tenant, authority, scheme,
  }))
}

export function nested(event: RequestEvent, beforeHook?: (event: RequestEvent) => void) {
  const pinned = consume(event)
  if (pinned === false) {
    trace.push('invalid')
    return new Response('Invalid binding', { status: 409, headers: { 'cache-control': 'no-store' } })
  }

  if (pinned && (event.context.service || event.context.visitor || event.context.tenant || event.context.tenancy))
    throw new Error('Parent context copied into pinned request')

  // useRequestFetch can shallow-copy the page context on v3. Clear this
  // fixture's service as well as both tenancy fields, even on exclusions.
  delete event.context.tenant
  delete event.context.tenancy
  delete event.context.service
  const path = stripBase(new URL(event.req.url).pathname, '/app/')
  if (isIgnoredPath(path, getOptions().ignorePaths))
    return

  return partition(event, async (event, override) => {
    const { authority, scheme } = origin(event.req.headers)
    if (!normalizeHost(authority) || !['http', 'https'].includes(scheme))
      return new Response('Bad origin', { status: 404 })
    const snapshot = pinned ?? await resolve(authority!, scheme, override?.host)
    const { tenancy, tenant } = snapshot
    event.context.tenancy = tenancy
    event.context.tenant = tenant
    trace.push(`guard:${path}:${tenant?.id ?? tenancy.state}`)
    if (tenancy.state === 'unknown')
      await callTenancyHook(event, tenancy, tenant)
    if (tenancy.state === 'unknown' || !isInScope(matchRouteRules(path).tenancy, tenancy))
      return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })

    admitted.set(event.context, snapshot)
    beforeHook?.(event)
    await callTenancyHook(event, tenancy, tenant)
  })
}

export default defineEventHandler(event => nested(event))
