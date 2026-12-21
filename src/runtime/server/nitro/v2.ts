// Nitro v2 (nitropack). Its runtime is resolved by Nitro when the server is
// built, and is not a dependency of this package.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { defineCachedFunction, useNitroApp, useStorage } from 'nitropack/runtime'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { getRouteCacheRule } from 'nitropack/runtime/internal/route-rules'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { handlers } from '#nitro-internal-virtual/server-handlers'
import { createRouter } from 'radix3'
import type { NitroCacheRule, NitroRuntime } from './types'

// nuxt/server wraps the h3 v1 event. Nuxt 4.7.1 reads the error render
// flag on the mock request before copying it to the renderer's context.
function nodeEvent(event: unknown) {
  return ((event as { '~app'?: unknown })['~app'] ?? event) as {
    method: string
    path: string
    node: {
      res: { headersSent: boolean, setHeader: (name: string, value: string) => void }
      req: {
        headers: Record<string, string | string[] | undefined>
        __unenv__?: { nuxt?: { '~rendering-error'?: boolean } }
      }
    }
    _headers?: unknown
    context: { _nitro: { routeRules: { cache?: NitroCacheRule | false } } }
  }
}

// h3 v1 only selects a handler after middleware. Index the same generated
// routes with its matcher, without loading or running any lazy handler.
function serverRoutes() {
  const router = createRouter<{ methods: Set<string> }>()
  const routes = new Map<string, Set<string>>()
  for (const { route, method, middleware } of handlers) {
    if (middleware || !route)
      continue
    let methods = routes.get(route)
    if (!methods) {
      methods = new Set()
      routes.set(route, methods)
      router.insert(route, { methods })
    }
    // Keep the renderer in the tree so it wins the same wildcard matches
    // as in h3. Only a matching server method can opt into tenant metadata.
    if (route !== '/**')
      methods.add(method ?? 'all')
  }
  return router
}

let routes: ReturnType<typeof serverRoutes> | undefined

const runtime: NitroRuntime = {
  useStorage,
  defineCachedFunction,
  // The h3 v1 middleware mount already removed the app base.
  appPath: pathname => pathname,
  // Nitro's error handler keeps a header set on the Node response.
  markNoStore(event) {
    const { res } = nodeEvent(event).node
    if (!res.headersSent)
      res.setHeader('cache-control', 'no-store')
  },
  isSpaRule: ssr => ssr === false,
  isServerRoute(event) {
    const { path, method } = nodeEvent(event)
    const match = (routes ??= serverRoutes()).lookup(path.split('?')[0]!)
    return !!match && (match.methods.has('all') || match.methods.has(method.toLowerCase()))
  },
  requestMethod: event => nodeEvent(event).method,
  headUsesGet: false,
  // Use the same decision as Nitro's handler wrapper. A nested cache: false
  // can still opt out a decoded or case-folded path after the initial match.
  cacheRule: event => (getRouteCacheRule as (event: unknown) => NitroCacheRule | undefined)(nodeEvent(event)),
  setCacheKey(event, cache, getKey) {
    // Nitro keeps one cached handler per serialized rule and creates it
    // from the first request. Replace only this request's rule.
    const slot = nodeEvent(event).context._nitro
    slot.routeRules = { ...slot.routeRules, cache: { ...cache, getKey } as NitroCacheRule }
  },
  isRenderingError: event => nodeEvent(event).node.req.__unenv__?.nuxt?.['~rendering-error'] === true,
  // Keep the path relative to stay in-process. node-mock-http uses protocol
  // to set the mock socket's encrypted flag.
  fetch: (path, init, context, { scheme }) => useNitroApp().localFetch(path, { ...init, context, protocol: scheme }),
  carrier: event => nodeEvent(event).node.req.__unenv__,
  setRequestHeader(event, name, value) {
    const node = nodeEvent(event)
    if (value === null)
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete node.node.req.headers[name]
    else
      node.node.req.headers[name] = value
    // h3 keeps a copy of the headers once they are read.
    node._headers = undefined
    // So does the web request Nuxt creates for a `nuxt/server` event.
    try {
      const web = (event as { req?: { headers?: Partial<Headers> } }).req?.headers
      if (value === null)
        web?.delete?.(name)
      else
        web?.set?.(name, value)
    }
    catch {
      // A malformed host has no web request. Admission denies it.
    }
  },
}

export default runtime
