// Nitro v2 (nitropack). Its runtime is resolved by Nitro when the server is
// built, and is not a dependency of this package.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { defineCachedFunction, useNitroApp, useStorage } from 'nitropack/runtime'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { handlers } from '#nitro-internal-virtual/server-handlers'
import { createRouter } from 'radix3'
import type { NitroRuntime } from './types'

// nuxt/server wraps the h3 v1 event. Nuxt 4.7.1 reads the error render
// flag on the mock request before copying it to the renderer's context.
function nodeEvent(event: unknown) {
  return ((event as { '~app'?: unknown })['~app'] ?? event) as {
    method: string
    path: string
    node: { req: {
      headers: Record<string, string | string[] | undefined>
      __unenv__?: { nuxt?: { '~rendering-error'?: boolean } }
    } }
    _headers?: unknown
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
  isSpaRule: ssr => ssr === false,
  isServerRoute(event) {
    const { path, method } = nodeEvent(event)
    const match = (routes ??= serverRoutes()).lookup(path.split('?')[0]!)
    return !!match && (match.methods.has('all') || match.methods.has(method.toLowerCase()))
  },
  requestMethod: event => nodeEvent(event).method,
  isRenderingError: event => nodeEvent(event).node.req.__unenv__?.nuxt?.['~rendering-error'] === true,
  fetch: (path, init) => useNitroApp().localFetch(path, init),
  setRequestHeader(event, name, value) {
    const node = nodeEvent(event)
    if (value === null)
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete node.node.req.headers[name]
    else
      node.node.req.headers[name] = value
    // h3 keeps a copy of the headers once they are read.
    node._headers = undefined
  },
}

export default runtime
