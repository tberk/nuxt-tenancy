// Nitro v3. Its runtime is resolved by Nitro when the server is built, and is
// not a dependency of this package.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { serverFetch } from 'nitro'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { defineCachedFunction } from 'nitro/cache'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { useKV } from 'nitro/kv'
import { stripBase } from '../../shared/scope'
import { markNoStore, protectPrimaryRedirect } from './response-v3'
import type { NitroCacheRule, NitroRuntime } from './types'

const runtime: NitroRuntime = {
  useStorage: useKV,
  defineCachedFunction,
  appPath: stripBase,
  markNoStore,
  protectPrimaryRedirect,
  // h3 drops false rules. Nuxt 4.7.1 defaults ssr to false in
  // withRouteRuleDefaults and supplies true through the catch-all rule.
  isSpaRule: ssr => !ssr,
  // h3 v2 selects the route before running global middleware.
  isServerRoute(event) {
    const route = (event.context.matchedRoute as { route?: string } | undefined)?.route
    return !!route && route !== '/**'
  },
  requestMethod: event => event.req.method,
  headUsesGet: true,
  // h3 stores the memoized match when it selects the route. Its cache
  // options are the object the rule handler later reads.
  cacheRule: event => (event.context.routeRules as { cache?: NitroCacheRule } | undefined)?.cache || undefined,
  setCacheKey(_event, cache, getKey) {
    (cache as { getKey?: unknown }).getKey = getKey
  },
  stageVary(event) {
    // With no staged headers h3 passes immutable fetch and redirect responses
    // straight to the response hook. Host always varies, so stage it on both
    // response paths and merge the remaining fields in the hook.
    const res = event.res as { headers: Headers, errHeaders: Headers }
    res.headers.append('vary', 'host')
    res.errHeaders.append('vary', 'host')
  },
  isRenderingError: event => event.context.nuxt?.['~rendering-error'] === true,
  // Nitro's serverFetch dispatches the Request in-process. A relative string
  // would give h3 an HTTP URL even when the admitted origin uses HTTPS.
  fetch: (path, init, context, { scheme, authority }) =>
    serverFetch(new Request(`${scheme}://${authority}${path}`, init), undefined, context),
  carrier: event => event.context,
  setRequestHeader(event, name, value) {
    if (value === null)
      event.req.headers.delete(name)
    else
      event.req.headers.set(name, value)
  },
}

export default runtime
