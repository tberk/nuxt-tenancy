import { defineEventHandler, matchRouteRules } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import { isIgnoredPath } from '../../../../src/runtime/shared/paths'
import { getRequestHost, normalizeHost, requestProtocol } from '../../../../src/runtime/shared/host'
import { isInScope, stripBase } from '../../../../src/runtime/shared/scope'
import { callTenancyHook, resolveRequest } from '../../../../src/runtime/server/resolver'
import { getOptions } from '../../../../src/runtime/server/options'
import { partition } from './partition'
import { admitCaller } from '../../../../src/runtime/server/admission'
import { consumeBinding } from '../../../../src/runtime/server/fetch'
import { trace } from './state'

// The remaining SEO probes still substitute admission to try their own
// injection timing. Use the module's actual resolver and pinned transport.
export const admitted = new WeakMap<object, {
  tenancy: NonNullable<ReturnType<typeof getTenancy>>
  tenant: ReturnType<typeof getTenant>
  scheme: string
  authority: string
}>()

export function nested(event: RequestEvent, beforeHook?: (event: RequestEvent) => void) {
  const pinned = consumeBinding(event)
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
    const options = getOptions()
    const authority = getRequestHost(event.req.headers, options)
    const scheme = requestProtocol(event.req.headers, options, 'http')
    if (!normalizeHost(authority) || !scheme)
      return new Response('Bad origin', { status: 404 })
    const snapshot = pinned ?? await resolveRequest(event, options, override)
    const { tenancy, tenant } = snapshot
    event.context.tenancy = tenancy
    event.context.tenant = tenant
    trace.push(`guard:${path}:${tenant?.id ?? tenancy.state}`)
    if (tenancy.state === 'unknown')
      await callTenancyHook(event, tenancy, tenant)
    if (tenancy.state === 'unknown' || !isInScope(matchRouteRules(path).tenancy, tenancy))
      return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })

    admitCaller(event, snapshot, scheme)
    admitted.set(event.context, { tenant, tenancy, authority: authority!, scheme })
    beforeHook?.(event)
    await callTenancyHook(event, tenancy, tenant)
  })
}

export default defineEventHandler(event => nested(event))
