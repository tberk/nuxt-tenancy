import { createReadStream, existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import type { Nuxt } from '@nuxt/schema'
import { addPlugin, getNuxtModuleVersion, hasNuxtModule, useLogger } from '@nuxt/kit'
import type { Resolver } from '@nuxt/kit'
import { DEVTOOLS_PATH } from './runtime/shared/devtools'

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
 * `started` tells whether DevTools set itself up, which it does not under a
 * test runner, for one.
 */
export async function usesDevtoolsV4(nuxt: Nuxt, started: boolean): Promise<boolean> {
  if (!started || !hasNuxtModule('@nuxt/devtools', nuxt))
    return false
  const version = await getNuxtModuleVersion('@nuxt/devtools', nuxt)
  return typeof version === 'string' && Number.parseInt(version, 10) >= 4
}

/** The dock entry of the Tenancy tab, below the app's base URL. */
export function getDockEntry(baseURL: string): DevtoolsDockEntry {
  return {
    id: DOCK_ID,
    title: 'Tenancy',
    description: 'The tenant of the page, how its host resolved and the scope of its route',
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
 * app plugin that publishes the snapshot the tab reads, and the tab's client,
 * served by the Vite dev server.
 *
 * The client is the build in `dist/client` when the module is installed from
 * its package. Run from its source, as in this repository's playground and
 * tests, it is built from `client/` into the build directory, and again on
 * each change.
 */
export function setupDevtools(nuxt: Nuxt, resolver: Resolver): void {
  if (!nuxt.options.dev)
    return
  // DevTools calls this hook when it sets itself up, after this module.
  let started = false
  ;(nuxt.hook as (name: string, handler: () => void) => void)('devtools:before', () => {
    started = true
  })
  nuxt.hook('modules:done', async () => {
    if (!await usesDevtoolsV4(nuxt, started))
      return

    addPlugin({ src: resolver.resolve('./runtime/app/devtools'), mode: 'client' })

    const base = getDevtoolsBase(nuxt.options.app.baseURL)
    // Not a hook of Nuxt's own types: DevTools v4 adds it.
    ;(nuxt.hook as (name: string, handler: (context: DevtoolsReadyContext) => void) => void)('devtools:ready', (context) => {
      context.docks.register(getDockEntry(nuxt.options.app.baseURL))
    })

    const built = resolver.resolve('./client')
    const source = resolver.resolve('../client')
    let handler: Middleware | Promise<Middleware>
    if (existsSync(join(built, 'index.html')))
      handler = createStaticHandler(built, base)
    else if (existsSync(join(source, 'index.html')))
      handler = createSourceHandler(nuxt, source, base)
    else {
      useLogger('nuxt-tenancy').warn('The client of the Tenancy tab of Nuxt DevTools is missing, so the tab stays empty.')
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
 * file get the client's page, and nothing outside `dir` is served.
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
    const info = await stat(file).catch(() => null)
    if (!info?.isFile())
      file = join(root, 'index.html')

    res.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      // The client changes with the module, and is only served in development.
      'cache-control': 'no-store',
    })
    if (req.method === 'HEAD')
      return res.end()
    createReadStream(file).on('error', next).pipe(res)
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
  let ready!: () => void
  const built = new Promise<void>((resolve) => {
    ready = resolve
  })
  const watcher = await build({
    root,
    configFile: join(root, 'vite.config.ts'),
    logLevel: 'warn',
    build: { outDir, emptyOutDir: true, watch: {} },
    plugins: [{ name: 'nuxt-tenancy:client-built', closeBundle: () => ready() }],
  })
  if ('close' in watcher)
    nuxt.hook('close', () => watcher.close())
  await built
  return createStaticHandler(outDir, base)
}
