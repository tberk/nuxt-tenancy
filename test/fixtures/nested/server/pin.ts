import { AsyncLocalStorage } from 'node:async_hooks'
import { matchRouteRules } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import { resolveServerFetchInit } from 'nuxt/internal/server-default'
import dispatcher from '#nuxt-tenancy/dispatch'
import { carrier, send } from '#prototype/transport'
import { isIgnoredPath } from '../../../../src/runtime/shared/paths'
import { getRequestHost } from '../../../../src/runtime/shared/resolve'
import { getOptions } from '../../../../src/runtime/server/options'
import { trace } from './state'

export function origin(headers: Headers) {
  const scheme = (getOptions().trustForwardedProto && headers.get('x-forwarded-proto')) || 'http'
  const authority = getRequestHost(headers, getOptions())
  return { scheme, authority }
}

export interface Snapshot {
  tenancy: NonNullable<ReturnType<typeof getTenancy>>
  tenant: ReturnType<typeof getTenant>
  scheme: string
  authority: string
}

export const admitted = new WeakMap<object, Snapshot>()
const token = Symbol('dispatch')
// A deny-only signal survives loss of both in-process carriers. It contains
// no identity or capability. Strip it before any tenancy hook or local call.
const required = 'x-prototype-require-pin'
interface Binding {
  proof: object
  snapshot: Snapshot
  target: string
  used: boolean
}
const pending = new AsyncLocalStorage<Binding>()

// One proof travels with the actual request. The other is scoped to the
// in-process call. Neither alone can authorize a target or select a tenant.
export function consume(event: RequestEvent) {
  const context = carrier(event)
  const proof = context?.[token]
  const binding = pending.getStore()
  const marked = event.req.headers.has(required)
  if (!marked && !proof && (!binding || binding.used))
    return null
  dispatcher.setRequestHeader(event, required, null)
  event.req.headers.delete(required)
  if (proof)
    Reflect.deleteProperty(context, token)
  const url = new URL(event.req.url)
  const { authority, scheme } = origin(event.req.headers)
  if (!marked || !binding || binding.used || binding.proof !== proof || binding.target !== url.pathname + url.search
    || event.req.method !== 'GET' || binding.snapshot.authority !== authority || binding.snapshot.scheme !== scheme)
    return false

  binding.used = true
  return binding.snapshot
}

// Only known dynamic GETs in this fixture. Do not infer participation from
// an API prefix. Early route rules can win before the first middleware.
const paths = new Set([
  '/api/target', '/api/tenant', '/api/apex', '/api/cached', '/api/redirect', '/api/chain',
  '/api/proxy/target', '/api/early', '/api/skip',
])
export type Fault = 'lost' | 'unmarked' | 'missing' | 'orphan' | 'different' | 'host' | 'scheme' | 'path' | 'query' | 'method' | 'replay'

export async function tenantFetch(event: RequestEvent, path: string, init: { headers?: HeadersInit, forwardHeaders?: boolean } = {}, fault?: Fault) {
  const snapshot = admitted.get(event.context)
  const pathname = path.split('?')[0]!
  if (!snapshot || !paths.has(pathname) || !/^\/[\w/]+(?:\?[\w=&-]+)?$/.test(path))
    throw new TypeError('Unavailable target or caller')
  if (isIgnoredPath(pathname, getOptions().ignorePaths))
    throw new TypeError('Excluded target')
  const rules = matchRouteRules(pathname, 'GET')
  if (rules.proxy || rules.redirect)
    throw new TypeError('Early route rule')

  const { headers } = resolveServerFetchInit(event, init)
  headers.set('host', snapshot.authority)
  headers.set('x-forwarded-proto', snapshot.scheme)
  for (const name of ['x-forwarded-host', 'forwarded', 'x-tenant', 'x-nuxt-tenancy-override'])
    headers.delete(name)

  const binding = { proof: {}, snapshot, target: '/app' + path, used: false }
  // Damage one side of the real transport, before target admission.
  if (fault !== 'unmarked')
    headers.set(required, '1')
  if (fault === 'host')
    headers.set('host', 'other.localhost')
  if (fault === 'scheme')
    headers.set('x-forwarded-proto', 'https')
  let target = binding.target
  if (fault === 'path')
    target = '/app/api/target'
  if (fault === 'query')
    target += '&other=1'
  const dispatch = () => {
    const context = fault === 'missing' || fault === 'lost' ? {} : { [token]: fault === 'different' ? {} : binding.proof }
    trace.push('dispatch')
    return send(target, { headers: new Headers(headers), method: fault === 'method' ? 'POST' : 'GET', redirect: 'manual' }, context)
  }
  if (fault === 'orphan' || fault === 'lost')
    return dispatch()
  return pending.run(binding, async () => {
    const response = await dispatch()
    if (fault === 'replay')
      return dispatch()
    return response
  })
}
