import { AsyncLocalStorage } from 'node:async_hooks'
import { matchRouteRules, useRuntimeConfig } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import nitro from '#nuxt-tenancy/nitro'
import targets, { baseURL } from '#nuxt-tenancy/targets'
import { isIgnoredPath } from '../shared/paths'
import type { Protocol } from '../shared/host'
import type { TenancyEvent } from './context'
import { getOptions } from './options'
import { getHeaders } from './resolver'
import type { Resolved } from './resolver'
import { withoutTenant } from './tenant-context'
import type { TenantFetchOptions } from './types'

interface Snapshot {
  result: Resolved
  authority: string
  scheme: Protocol
}

const admitted = new WeakMap<object, Snapshot>()

// Context identity survives Nuxt's event wrappers, but not a shallow copy.
export function admitCaller(event: RequestEvent, result: Resolved, scheme: Protocol) {
  if (result.rawHost && result.tenancy.state !== 'unknown')
    admitted.set(event.context, { result, authority: result.rawHost, scheme })
}

interface Binding {
  proof: object
  snapshot: Snapshot
  target: string
  used: boolean
}

const pending = new AsyncLocalStorage<Binding>()
const token = Symbol('tenantFetch')
// A deny-only signal if both in-process carriers disappear. No identity or
// secret crosses in headers. Remove it before hooks or ordinary descendants.
const marker = 'x-nuxt-tenancy-require-pin'

/** null for an independent event, false for a broken or replayed handoff. */
export function consumeBinding(event: RequestEvent): Resolved | null | false {
  const carrier = nitro.carrier(event)
  const proof: unknown = carrier && Reflect.get(carrier, token)
  const binding = pending.getStore()
  let headers: Headers
  try {
    headers = getHeaders(event)
  }
  catch {
    // Preserve ordinary malformed-host handling.
    return proof || (binding && !binding.used) ? false : null
  }
  const marked = headers.get(marker)
  if (marked === null && !proof && (!binding || binding.used))
    return null
  nitro.setRequestHeader(event, marker, null)
  if (carrier)
    Reflect.deleteProperty(carrier, token)
  if (marked !== '1' || !binding || binding.used || binding.proof !== proof)
    return false

  const { snapshot, target } = binding
  // The web Request still includes the base on both builders.
  const url = URL.parse(event.req.url)
  const { trustForwardedProto } = getOptions()
  if (!url || url.hash || url.pathname + url.search !== target || nitro.requestMethod(event) !== 'GET'
    || headers.get('host') !== snapshot.authority || headers.has('x-forwarded-host')
    || headers.get('x-forwarded-proto') !== (trustForwardedProto ? snapshot.scheme : null))
    return false
  if (!trustForwardedProto && url.protocol !== snapshot.scheme + ':')
    return false
  binding.used = true
  return snapshot.result
}

/**
 * GET a literal, app-relative API route with the caller's frozen snapshot.
 * The target runs its own scope check and hooks. Redirects are returned as
 * responses. Set `forwardHeaders: false` to omit inherited credentials.
 */
export async function tenantFetch(event: TenancyEvent, path: string, init: TenantFetchOptions = {}): Promise<Response> {
  const snapshot = admitted.get(event.context)
  if (!snapshot)
    throw new TypeError('[nuxt-tenancy] tenantFetch() requires an admitted tenant, apex or reserved request.')
  const base = useRuntimeConfig().app.baseURL
  if (typeof path !== 'string' || base !== baseURL || !/^\/(?:[\w-]+\/)*$/.test(base))
    throw new TypeError('[nuxt-tenancy] tenantFetch() needs an app-relative path and a fixed app base.')
  const [pathname, query, extra] = path.split('?')
  if (!pathname || !targets.has(pathname) || extra !== undefined
    || (query !== undefined && !query.split('&').every(pair => /^[\w-]+(?:=[\w-]*)?$/.test(pair))))
    throw new TypeError('[nuxt-tenancy] tenantFetch() only calls routes of this app with a literal API path and simple query.')
  const options = getOptions()
  const rule = matchRouteRules(pathname, 'GET')
  if (isIgnoredPath(pathname, options.ignorePaths) || rule.proxy || rule.redirect || rule.prerender)
    throw new TypeError('[nuxt-tenancy] tenantFetch() requires a participating API GET handler.')
  if ('method' in init || 'body' in init || (init.forwardHeaders !== undefined && typeof init.forwardHeaders !== 'boolean'))
    throw new TypeError('[nuxt-tenancy] tenantFetch() accepts only headers and a boolean forwardHeaders.')

  // Mirror Nuxt's credential defaults on both web and h3 v1 events. Read
  // only headers available to this caller, including inside cached handlers.
  const headers = new Headers(init.headers)
  if (init.forwardHeaders !== false) {
    const incoming = getHeaders(event)
    for (const name of ['cookie', 'authorization']) {
      const value = incoming.get(name)
      if (value !== null && !headers.has(name))
        headers.set(name, value)
    }
  }
  for (const name of [...headers.keys()]) {
    if (name.startsWith('x-nuxt-tenancy-') || ['forwarded', 'x-forwarded-host', 'x-forwarded-proto', 'x-tenant'].includes(name))
      headers.delete(name)
  }
  headers.set('host', snapshot.authority)
  if (options.trustForwardedProto)
    headers.set('x-forwarded-proto', snapshot.scheme)
  headers.set(marker, '1')

  const target = base.slice(0, -1) + path
  const binding = { proof: {}, snapshot, target, used: false }
  const response = await withoutTenant(() => pending.run(binding, () =>
    nitro.fetch(target, { method: 'GET', headers, redirect: 'manual' }, { [token]: binding.proof })))
  // Never expose an earlier response if dispatch missed admission entirely.
  if (!binding.used)
    return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })
  return response
}
