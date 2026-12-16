// Nitro v2 (nitropack, h3 v1). Its runtime is resolved by Nitro when the
// server is built, and is not a dependency of this package.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { useNitroApp, useRuntimeConfig } from 'nitropack/runtime'
import type { RequestEvent } from 'nuxt/server'
import { prefixLocation, withPathBase } from '../../shared/resolve'
import { readCarried } from './types'
import type { PathDispatcher, PathTenancy } from './types'

// Typed here, as the import has types only when Nitro v2 is installed.
const getNitroApp = useNitroApp as () => { localFetch: PathDispatcher['fetch'], h3App: { handler: (event: unknown) => Promise<unknown> } }
const getRuntimeConfig = useRuntimeConfig as (event?: unknown) => { app: { baseURL?: string, cdnURL?: string } }

/** The parts of an h3 v1 event that are used here. */
interface NodeEvent {
  context: Record<string, unknown> & { _nitro?: Record<string, unknown> }
  _headers?: unknown
  node: {
    req: { headers: Record<string, string | string[] | undefined>, __unenv__?: unknown }
    res: { setHeader: (name: string, value: unknown) => unknown }
  }
}

function toNodeEvent(event: RequestEvent): NodeEvent {
  // The event of a `nuxt/server` handler wraps the h3 event.
  return ((event as unknown as { '~app'?: NodeEvent })['~app'] ?? event) as unknown as NodeEvent
}

const dispatcher: PathDispatcher = {
  appPath: pathname => pathname,
  fetch: (path, init) => getNitroApp().localFetch(path, init),

  getCarried(event) {
    const node = toNodeEvent(event)
    // The context is empty on arrival, so a tenant there was set before this
    // request was dispatched. A request that the server fetched from itself
    // has the context of the request that fetched it on the mock request.
    return readCarried(node.context) ?? readCarried(node.node.req.__unenv__)
  },

  async dispatch(event, pathname, found: PathTenancy) {
    const node = toNodeEvent(event)
    const base = getRuntimeConfig().app.baseURL || '/'
    const prefix = found.tenancy.pathPrefix

    // h3 v1 matches its handlers against the path the request arrived with,
    // so the path is changed and the request handled again from the start.
    // Handlers are mounted below the base URL, which the path here lacks.
    const url = new URL(event.url!)
    url.pathname = base.replace(/\/+$/, '') + pathname
    event.url = url
    // Route rules are matched once per event, by the path they first saw.
    if (node.context._nitro) {
      delete node.context._nitro.routeRules
      delete node.context._nitro.routeRulesPath
    }

    // A redirect is written as a header of the node response. Nuxt reads the
    // headers back and writes them again when it sends a page's response, so
    // a target that has the prefix from here is left as it is.
    const res = node.node.res
    const setHeader = res.setHeader
    const prefixed = new Set<string>()
    res.setHeader = function (this: unknown, name: string, value: unknown) {
      if (typeof name === 'string' && name.toLowerCase() === 'location' && typeof value === 'string' && !prefixed.has(value)) {
        value = prefixLocation(value, prefix, base)
        prefixed.add(value as string)
      }
      return setHeader.call(this, name, value)
    }

    await getNitroApp().h3App.handler(node)
    return undefined
  },

  getAppConfig: () => getRuntimeConfig().app,

  setBaseURL(event, found) {
    // Nitro v2 gives each request its own copy of the runtime config, which
    // the page is rendered with.
    getRuntimeConfig(toNodeEvent(event)).app = withPathBase(getRuntimeConfig().app, found.tenancy.pathPrefix)
  },

  setRequestHeader(event, name, value) {
    const node = toNodeEvent(event)
    if (value === null)
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete node.node.req.headers[name]
    else
      node.node.req.headers[name] = value
    // h3 keeps a copy of the headers once they are read.
    node._headers = undefined
  },
}

export default dispatcher
