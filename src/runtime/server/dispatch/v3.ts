import { AsyncLocalStorage } from 'node:async_hooks'
// Nitro v3 (h3 v2). Its runtime is resolved by Nitro when the server is
// built, and is not a dependency of this package.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { serverFetch } from 'nitro'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { useRuntimeConfig } from 'nitro/runtime-config'
import { PATH_TENANT_HEADER, prefixLocation, withPathBase } from '../../shared/resolve'
import { stripBase } from '../../shared/scope'
import { readCarried } from './types'
import type { PathDispatcher } from './types'

// Typed here, as the imports have types only when Nitro v3 is installed.
const fetchInProcess = serverFetch as (path: string, init: Request | RequestInit, context: Record<string, unknown>) => Promise<Response>
interface AppConfig { baseURL?: string, cdnURL?: string }
const getRuntimeConfig = useRuntimeConfig as () => { app: AppConfig }

// Nitro v3 has one runtime config for all requests, which the page is
// rendered with. The app config of a tenant in the path is kept for the
// request it is dispatched as, and everything that request starts, and the
// runtime config reads it from there.
const pathApp = new AsyncLocalStorage<AppConfig>()
let ownApp: AppConfig | undefined

function getOwnApp(): AppConfig {
  if (!ownApp) {
    const config = getRuntimeConfig()
    const app = ownApp = config.app
    Object.defineProperty(config, 'app', { enumerable: true, configurable: true, get: () => pathApp.getStore() ?? app })
  }
  return ownApp
}

const dispatcher: PathDispatcher = {
  appPath: pathname => stripBase(pathname, getOwnApp().baseURL),
  fetch: (path, init) => pathApp.exit(() => fetchInProcess(path, init, {})),

  // A request from the network starts with an empty context. One that was
  // dispatched below, or fetched in-process while rendering a page of the
  // tenant, starts with the context it was given.
  getCarried: event => readCarried(event.context),

  async dispatch(event, pathname, found) {
    const app = getOwnApp()
    const base = app.baseURL || '/'
    const context = event.context as { nuxt?: unknown }
    // h3 v2 finds the route before any middleware runs, so the request is
    // handled again as a new one. Keep the app mount in the request URL
    // and remove only the tenant prefix.
    const res = await pathApp.run(withPathBase(app, found.tenancy.pathPrefix), () =>
      fetchInProcess(base.replace(/\/+$/, '') + pathname + (event.url?.search ?? ''), event.req, { nuxt: context.nuxt, tenancy: found.tenancy, tenant: found.tenant }))

    const location = res.headers.get('location')
    const prefixed = location === null ? null : prefixLocation(location, found.tenancy.pathPrefix, base)
    // Nitro names every header a cached route varies by in `Vary`. This one
    // is set by the server, so no cache in front of it can vary by it.
    const names = res.headers.get('vary')?.split(',').map(name => name.trim()) ?? []
    const kept = names.filter(name => name.toLowerCase() !== PATH_TENANT_HEADER)
    if (prefixed === location && kept.length === names.length)
      return res

    const headers = new Headers(res.headers)
    if (prefixed !== null)
      headers.set('location', prefixed)
    if (kept.length)
      headers.set('vary', kept.join(', '))
    else
      headers.delete('vary')
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
  },

  getAppConfig: getOwnApp,

  // The request runs inside the dispatch above, which set the base URL.
  setBaseURL: () => {},

  setRequestHeader(event, name, value) {
    if (value === null)
      event.req.headers.delete(name)
    else
      event.req.headers.set(name, value)
  },
}

export default dispatcher
