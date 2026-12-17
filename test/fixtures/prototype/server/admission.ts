import { defineEventHandler, matchRouteRules } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import type { TenancyOverride } from '../../../../src/runtime/shared/override'
import { getOptions } from '../../../../src/runtime/server/options'
import { callTenancyHook, resolveRequest } from '../../../../src/runtime/server/resolver'
import { getScopePath, isInScope, stripBase } from '../../../../src/runtime/shared/scope'
import { trace } from './state'

// Prototype just the first middleware for this fixed-base, lookup-only app.
export async function admit(event: RequestEvent, override?: TenancyOverride | null) {
  const path = stripBase(new URL(event.req.url).pathname, '/app/')
  if (path === '/api/control')
    return
  if (path === '/__nuxt_error') {
    trace.push('error')
    return
  }

  const options = getOptions()
  const { tenancy, tenant } = await resolveRequest(event, options, null, override)
  event.context.tenancy = tenancy
  event.context.tenant = tenant
  const unknown = tenancy.state === 'unknown'
  if (unknown)
    await callTenancyHook(event, tenancy, tenant)
  const rule = matchRouteRules(getScopePath(path), event.req.method)
  if ((unknown && options.unknownHost === '404') || !isInScope(rule.tenancy, tenancy))
    return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })

  if (!unknown)
    await callTenancyHook(event, tenancy, tenant)
}

export default defineEventHandler(event => admit(event))
