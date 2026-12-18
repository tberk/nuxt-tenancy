// Nitro v2 (nitropack). Its runtime is resolved by Nitro when the server is
// built, and is not a dependency of this package.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { defineCachedFunction, useNitroApp, useStorage } from 'nitropack/runtime'
import type { NitroRuntime } from './types'

// nuxt/server wraps the h3 v1 event. Nuxt 4.7.1 reads the error render
// flag on the mock request before copying it to the renderer's context.
function nodeEvent(event: unknown) {
  return ((event as { '~app'?: unknown })['~app'] ?? event) as {
    method: string
    node: { req: {
      headers: Record<string, string | string[] | undefined>
      __unenv__?: { nuxt?: { '~rendering-error'?: boolean } }
    } }
    _headers?: unknown
  }
}

const runtime: NitroRuntime = {
  useStorage,
  defineCachedFunction,
  // The h3 v1 middleware mount already removed the app base.
  appPath: pathname => pathname,
  isSpaRule: ssr => ssr === false,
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
