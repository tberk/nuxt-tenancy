import { createHash } from 'node:crypto'
import { defineEventHandler, getCookie, getRouteRules, useRuntimeConfig } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import dispatcher from '#nuxt-tenancy/dispatch'
import { deserializeOverride, OVERRIDE_COOKIE } from '../../../../src/runtime/shared/override'
import { getOptions } from '../../../../src/runtime/server/options'
import { getRequestHost } from '../../../../src/runtime/shared/resolve'
import { admit } from './admission'
import { trace } from './state'

// A cached handler outlives the request that created it. Only install a
// stateless function on the rule, never the first request's identity.
const keys = new WeakMap<object, string>()
function getKey(event: { context: object }) {
  trace.push('key')
  const key = keys.get(event.context)
  if (!key)
    throw new Error('Missing admission')
  return key
}

export async function partition(event: RequestEvent, authorize = admit) {
  const { headers, method } = event.req
  const url = new URL(event.req.url)
  // Observe a local dispatch before it gets any header sanitation.
  if (url.pathname === '/app/api/echo')
    return Response.json(Object.fromEntries(headers))

  function remove(name: string) {
    // v2 has both a Node request and Nuxt's already materialized web view.
    dispatcher.setRequestHeader(event, name, null)
    headers.delete(name)
  }
  remove('x-nuxt-tenancy-cache')
  remove('x-nuxt-tenancy-override')
  // Reuse the cookie format without creating the 0.6 synthetic header.
  const override = import.meta.dev ? deserializeOverride(getCookie(event, OVERRIDE_COOKIE)) : null
  const denied = await authorize(event, override)
  if (denied)
    return denied

  const { cache } = getRouteRules(event)
  if (!cache || !['GET', 'HEAD'].includes(method) || headers.has('range'))
    return

  // Neither an application's ETag nor a timestamp proves ownership.
  remove('if-none-match')
  remove('if-modified-since')
  const { tenancy } = event.context
  const state = tenancy.reserved ? 'reserved' : tenancy.state
  const options = getOptions()
  const scheme = (options.trustForwardedProto && headers.get('x-forwarded-proto')) || 'http'
  const authority = getRequestHost(headers, options)
  const varies = cache.varies.map((name: string) => name.toLowerCase())
  const identity = [
    state, tenancy.tenantId, scheme, authority, tenancy.host, !!tenancy.overridden,
    method, url.pathname, url.search,
    varies.map((name: string) => [name, headers.get(name)]),
  ]
  keys.set(event.context, createHash('sha256').update(JSON.stringify(identity)).digest('hex'))
  if (useRuntimeConfig(event).prototypeInstance.major === 2) {
    // v2's options can be frozen. Replace only this request's rule.
    const slot = event.context._nitro
    slot.routeRules = { ...slot.routeRules, cache: { ...cache, getKey } }
  }
  else {
    // v3's memoized match supplies the options to h3's lazy handler.
    cache.getKey = getKey
  }
  event.context.publicVary = import.meta.dev ? [...varies, 'cookie'] : varies
}

export default defineEventHandler(event => partition(event))
