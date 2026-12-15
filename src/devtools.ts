import { createReadStream, existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import type { Nuxt } from '@nuxt/schema'
import { addPlugin, addServerHandler, getNuxtModuleVersion, hasNuxtModule, useLogger } from '@nuxt/kit'
import type { Resolver } from '@nuxt/kit'
import { DEVTOOLS_PATH, DEVTOOLS_REQUESTS_ENDPOINT, DEVTOOLS_TENANTS_ENDPOINT } from './runtime/shared/devtools'

/** The id of the Tenancy tab, unique among the docks of DevTools. */
const DOCK_ID = 'nuxt-tenancy'

/** The id of the Nuxt group of DevTools v4, as `NUXT_DEVTOOLS_GROUP_ID` of `@nuxt/devtools-kit`. */
const NUXT_GROUP_ID = 'nuxt'

/**
 * The part of a dock entry of DevTools v4 that is set here. The module does
 * not depend on `@nuxt/devtools-kit`, whose `onDevtoolsReady()` only
 * registers the `devtools:ready` hook, so apps install nothing for the tab.
 */
export interface DevtoolsDockEntry {
  id: string
  title: string
  description?: string
  icon: string
  type: 'iframe'
  url: string
  groupId?: string
  category?: string
}

/** The part of the context of DevTools v4 that `devtools:ready` passes, which is used here. */
export interface DevtoolsReadyContext {
  docks: {
    register: (entry: DevtoolsDockEntry, force?: boolean) => unknown
  }
}

type Middleware = (req: IncomingMessage & { originalUrl?: string }, res: ServerResponse, next: (error?: unknown) => void) => void

/** The part of Vite's dev server that is used here. */
interface ViteDevServer {
  middlewares: { use: (route: string, handler: Middleware) => unknown }
}

/**
 * Whether the app runs Nuxt DevTools v4, which the tab is made for. With
 * DevTools v3, turned off or not installed, the module adds nothing.
 *
 * DevTools sets `nuxt.devtools` when it sets itself up, which it does not
 * under a test runner, for one. The property is read once every module is
 * set up, so DevTools may come before or after this module in `modules`. Its
 * nightly build registers under the same name.
 */
export async function usesDevtoolsV4(nuxt: Nuxt): Promise<boolean> {
  if (!(nuxt as { devtools?: unknown }).devtools || !hasNuxtModule('@nuxt/devtools', nuxt))
    return false
  const version = await getNuxtModuleVersion('@nuxt/devtools', nuxt)
  return typeof version === 'string' && Number.parseInt(version, 10) >= 4
}

/** The dock entry of the Tenancy tab, below the app's base URL. */
export function getDockEntry(baseURL: string): DevtoolsDockEntry {
  return {
    id: DOCK_ID,
    title: 'Tenancy',
    description: 'The tenant of the page, how its host resolved and the scope of its route, the requests the dev server resolved on every host, and a switch to another tenant',
    icon: `${getDevtoolsBase(baseURL)}icon.svg`,
    type: 'iframe',
    url: getDevtoolsBase(baseURL),
    groupId: NUXT_GROUP_ID,
    category: 'modules',
  }
}

/** The URL of the tab, with a trailing slash, so its assets resolve below it. */
export function getDevtoolsBase(baseURL: string): string {
  return `${baseURL.replace(/\/+$/, '')}${DEVTOOLS_PATH}/`
}

/**
 * Adds the Tenancy tab to Nuxt DevTools v4, in `nuxt dev` only: the dock, the
 * app plugin that publishes the snapshot the tab reads, the endpoints of its
 * Requests and Tenants views, and the tab's client, served by the Vite dev server.
 *
 * Returns whether the tab is there, which is known once every module is set
 * up: `active` is `false` until then, and stays so without DevTools v4.
 *
 * The client is the build in `dist/client` when the module is installed from
 * its package. Run from its source, as in this repository's playground and
 * tests, it is built from `client/` into the build directory, and again on
 * each change.
 */
export function setupDevtools(nuxt: Nuxt, resolver: Resolver): { active: boolean } {
  const state = { active: false }
  if (!nuxt.options.dev)
    return state
  nuxt.hook('modules:done', async () => {
    if (!await usesDevtoolsV4(nuxt))
      return
    state.active = true

    addPlugin({ src: resolver.resolve('./runtime/app/devtools'), mode: 'client' })
    // What the server recorded of its recent resolutions, for the Requests view.
    addServerHandler({
      route: DEVTOOLS_REQUESTS_ENDPOINT,
      method: 'get',
      handler: resolver.resolve('./runtime/server/routes/requests'),
    })
    // The tenants to switch to, and the development override, for the Tenants view.
    addServerHandler({
      route: DEVTOOLS_TENANTS_ENDPOINT,
      method: 'get',
      handler: resolver.resolve('./runtime/server/routes/tenants'),
    })

    const base = getDevtoolsBase(nuxt.options.app.baseURL)
    // Not a hook of Nuxt's own types: DevTools v4 adds it.
    ;(nuxt.hook as (name: string, handler: (context: DevtoolsReadyContext) => void) => void)('devtools:ready', (context) => {
      context.docks.register(getDockEntry(nuxt.options.app.baseURL))
    })

    const logger = useLogger('nuxt-tenancy')
    const built = resolver.resolve('./client')
    const source = resolver.resolve('../client')
    let handler: Middleware | Promise<Middleware>
    if (existsSync(join(built, 'index.html'))) {
      handler = createStaticHandler(built, base)
    }
    else if (existsSync(join(source, 'index.html'))) {
      // Caught here, before any request: a rejection nobody waits for would
      // stop the dev server.
      handler = createSourceHandler(nuxt, source, base).catch((error) => {
        logger.warn('The client of the Tenancy tab of Nuxt DevTools could not be built, so the tab stays empty.', error)
        return createFailedHandler()
      })
    }
    else {
      logger.warn('The client of the Tenancy tab of Nuxt DevTools is missing, so the tab stays empty.')
      return
    }

    nuxt.hook('vite:serverCreated', (server, { isClient }) => {
      if (!isClient)
        return
      // A route of Vite's middleware, which Nuxt hands requests to before
      // the server middleware.
      ;(server as unknown as ViteDevServer).middlewares.use(base.slice(0, -1), (req, res, next) => {
        Promise.resolve(handler).then(serve => serve(req, res, next), next)
      })
    })
  })
  return state
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
}

/**
 * Serves the built client from `dir`, mounted at `base`. Paths that are no
 * file get the client's page, unless they name a file by its extension, and
 * nothing outside `dir` is served.
 */
export function createStaticHandler(dir: string, base: string): Middleware {
  const root = resolve(dir)
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD')
      return next()
    // Without the trailing slash, the page's relative URLs would miss it.
    const original = new URL(req.originalUrl ?? req.url ?? '/', 'http://localhost')
    if (`${original.pathname}/` === base) {
      res.writeHead(308, { location: `${base}${original.search}` })
      return res.end()
    }

    let pathname: string
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
    }
    catch {
      res.writeHead(400)
      return res.end()
    }
    let file = resolve(root, `.${pathname}`)
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(404)
      return res.end()
    }
    if (!await isFile(file)) {
      // A missing asset is a 404: the page under its name would fail on its
      // type in the browser, with nothing to see in the network panel.
      file = extname(pathname) ? '' : join(root, 'index.html')
      if (!file || !await isFile(file)) {
        res.writeHead(404)
        return res.end()
      }
    }

    res.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      // The client changes with the module, and is only served in development.
      'cache-control': 'no-store',
    })
    if (req.method === 'HEAD')
      return res.end()
    // The headers are sent, so a failed read can only cut the response short.
    createReadStream(file).on('error', () => res.destroy()).pipe(res)
  }
}

async function isFile(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => null)
  return info?.isFile() ?? false
}

/** Answers every request of the tab while its client has no build to serve. */
export function createFailedHandler(): Middleware {
  return (_req, res) => {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
    res.end('The client of the Tenancy tab failed to build. The terminal of nuxt dev has the error.')
  }
}

/**
 * Builds the client from its source into the build directory, and again on
 * each change, then serves it as the built client of a package is served.
 * Only in this repository: an installed package has the built client.
 */
async function createSourceHandler(nuxt: Nuxt, root: string, base: string): Promise<Middleware> {
  const { build } = await import('vite')
  const outDir = join(nuxt.options.buildDir, 'nuxt-tenancy', 'client')
  const watcher = await build({
    root,
    configFile: join(root, 'vite.config.ts'),
    logLevel: 'warn',
    build: { outDir, emptyOutDir: true, watch: {} },
  })
  const serve = createStaticHandler(outDir, base)
  // Vite returns a watcher for a build with `watch`, and its output otherwise.
  if (!('on' in watcher))
    return serve
  nuxt.hook('close', () => watcher.close())

  // A failed build leaves no client, or a stale one, until the next one works.
  let failed = false
  const failedHandler = createFailedHandler()
  await new Promise<void>((resolve) => {
    watcher.on('event', (event) => {
      if (event.code === 'ERROR')
        failed = true
      else if (event.code === 'BUNDLE_END')
        failed = false
      // The end of each build, failed or not, so the first request never hangs.
      else if (event.code === 'END')
        resolve()
    })
  })
  return (req, res, next) => failed ? failedHandler(req, res, next) : serve(req, res, next)
}
