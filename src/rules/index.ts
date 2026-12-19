import { existsSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { useLogger } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { pageScanner } from './pages'
import { checkConflicts, fetchTargets, publicPages, transformRules } from './transform'
import type { RuleInputs, Rules } from './transform'
import { checkCacheDefaults } from '../cache'
import { checkScopePages, getCacheHeaders, TenancyConfigError } from '../runtime/shared'
import type { ResolvedTenancyOptions } from '../runtime/shared'
import { PRERENDER_DENIED } from '../runtime/shared/scope'

interface Options {
  sitemap: () => RuleInputs['sitemap']
  resolved: Omit<ResolvedTenancyOptions, 'index'>
  nitroVersion: 2 | 3
  prerenderHandler: string
}

// Nitro v2's config types don't include the v3 cache defaults.
function checkDefaults(config: object) {
  checkCacheDefaults((config as { cache?: { defaults?: unknown } }).cache?.defaults)
}

export function setupRules(nuxt: Nuxt, options: Options) {
  const logger = useLogger('nuxt-tenancy')
  const headers = getCacheHeaders(options.resolved)
  const inputs: RuleInputs = {
    ignorePaths: options.resolved.ignorePaths,
    pages: new Map(),
    payloadExtraction: !!nuxt.options.experimental.payloadExtraction,
    files: [],
    prerender: [],
    cache: { nitroVersion: options.nitroVersion, headers },
    sensitive: nuxt.options.router.options.sensitive,
  }
  let variedHeaders: string[] | null = null
  let targets = (_kind: 'pinned' | 'sitemap'): string[] => []
  let built = false
  let payloads: Rules = {}
  let current: Rules = {}
  const scan = pageScanner(nuxt, message => logger.error(message))
  if (nuxt.options.experimental.scanPageMeta === false)
    throw new TenancyConfigError('Enable experimental.scanPageMeta so Nuxt can check tenancy before merging page rules.')
  if (nuxt.options.experimental.renderJsonPayloads === false)
    throw new TenancyConfigError('Enable experimental.renderJsonPayloads. Only JSON payload rules are supported.')
  const keys = (nuxt.options.experimental.extraPageMetaExtractionKeys ||= [])
  if (!keys.includes('tenancy'))
    keys.push('tenancy')

  function apply(rules: Rules, generated = false) {
    inputs.sitemap = options.sitemap()
    const result = transformRules(rules, inputs, payloads, generated)
    if (generated && !isDeepStrictEqual(result.rules, rules))
      throw new TenancyConfigError('Generated route rules changed tenancy or cache settings. Configure rules before Nitro builds.')
    variedHeaders = result.varied.length ? headers : null
    if (!generated)
      payloads = structuredClone(result.payloads)
    current = result.rules
    return current
  }

  nuxt.hook('pages:resolved', (pages) => {
    const errors = checkScopePages(pages, file => relative(nuxt.options.rootDir, file))
    if (errors.length) {
      const message = errors.map(issue => issue.message).join(' ')
      if (!nuxt.options.dev)
        throw new TenancyConfigError(message)
      logger.error(message)
    }
    inputs.pages = scan(pages, built && nuxt.options.dev)
    try {
      checkConflicts(current, inputs)
    }
    catch (error) {
      if (!built || !nuxt.options.dev)
        throw error
      logger.error(error)
      return nuxt.callHook('restart')
    }
  })

  nuxt.hook('nitro:init', async (nitro) => {
    checkDefaults(nitro.options)
    inputs.files = publicFiles(nuxt, nitro.options.publicAssets)
    // Read the current scan when Nitro evaluates the virtual module, including
    // on dev rebuilds. Include the output of prerendering in the final build.
    targets = (kind) => {
      if (!nuxt.options.dev && nitro.options.preset !== 'node-server')
        return []
      const assets: { dir: string, baseURL?: string }[] = [...nitro.options.publicAssets]
      if (!nuxt.options.dev)
        assets.push({ dir: nitro.options.output.publicDir })
      const files = publicFiles(nuxt, assets)
      for (const asset of nitro.options.publicAssets) {
        if (asset.baseURL && asset.baseURL !== '/' && !asset.fallthrough)
          files.push(asset.baseURL.replace(/\/+$/, '') + '/**')
      }
      return fetchTargets(nitro.scannedHandlers, current, files, inputs.prerender, kind)
    }
    inputs.prerender = nitro.options.prerender.routes ?? []
    // Earlier nitro:init hooks may already have replaced the table. Reconcile
    // it before Nuxt extracts inline rules or starts the prerender server.
    const update = nitro.updateConfig.bind(nitro)
    const rules = apply(nitro.options.routeRules as Rules)
    if (!isDeepStrictEqual(rules, nitro.options.routeRules))
      await update({ routeRules: rules as typeof nitro.options.routeRules })
    function syncRouting() {
      // Nuxt does this for its inline updater. A module calling updateConfig
      // directly on v3 otherwise leaves the router on its initial rules.
      if ('routing' in nitro)
        (nitro.routing as { sync: () => void }).sync()
    }
    syncRouting()
    // Nuxt 4.7.1 updates the full table after extracting page rules. Never
    // hot-apply one half of a page/payload pair after payload generation.
    nitro.updateConfig = async (config) => {
      checkDefaults(nitro.options)
      checkDefaults(config)
      if (!config.routeRules)
        return update(config)
      if (built) {
        if (nuxt.options.dev)
          return nuxt.callHook('restart')
        throw new TenancyConfigError('Restart required for route rule changes after the build.')
      }
      await update({ ...config, routeRules: apply(config.routeRules as Rules) as typeof config.routeRules })
      syncRouting()
    }
  })

  nuxt.hook('modules:done', () => {
    // Include rules added in other modules' nitro:config hooks.
    nuxt.hook('nitro:config', (config) => {
      if (nuxt.options.dev && options.nitroVersion === 2) {
        // Nitro v2's default disk cache outlives a Nuxt restart.
        config.devStorage ||= {}
        config.devStorage.cache = { driver: 'memory' }
      }
      checkDefaults(config)
      inputs.prerender = Array.from(config.prerender?.routes ?? []).filter((route): route is string => !!route)
      config.routeRules = apply(config.routeRules as Rules ?? {}) as typeof config.routeRules
    })
    nuxt.hook('nitro:init', (nitro) => {
      // Both builders register their own build:before hook during nitro:init.
      // Wait until ready to inspect the generated table after those hooks.
      nuxt.hook('ready', () => {
        checkDefaults(nitro.options)
        // Nuxt prerenders before building the main Nitro instance.
        nitro.hooks.hook('prerender:routes', (routes) => {
          inputs.prerender = [...routes]
          checkConflicts(current, inputs)
        })
        nitro.hooks.hook('prerender:done', ({ failedRoutes }) => {
          const denied = failedRoutes.find(route => isPrerenderDenial(route.error))
          if (denied) {
            const advice = nitro.options.static ? 'Use nuxt build with a Nitro server.' : 'Keep this route dynamic.'
            throw new TenancyConfigError(`Cannot prerender scoped or unverified page "${denied.route.split(/[?#]/)[0]}". ${advice}`)
          }
        })
        nitro.hooks.hook('build:before', () => {
          checkDefaults(nitro.options)
          if (inputs.sitemap) {
            inputs.files = publicFiles(nuxt, nitro.options.publicAssets)
            // Only Sitemap needs to check the built client and prerender
            // output here. Scope checks already covered the page routes.
            if (!nuxt.options.dev)
              inputs.sitemapOutput = publicFiles(nuxt, [{ dir: nitro.options.output.publicDir }])
          }
          built = true
          apply(nitro.options.routeRules as Rules, true)
        })
      })

      // The separate prerender server does not inherit scanned middleware.
      // It can emit SPA shells without ever entering Vue.
      nitro.hooks.hook('prerender:config', (config) => {
        checkDefaults(config)
        // Nitro creates this instance from its original config, before updates.
        config.routeRules = nitro.options.routeRules
        config.handlers = [{ middleware: true, handler: options.prerenderHandler }, ...config.handlers ?? []] as typeof config.handlers
        config.runtimeConfig = {
          ...config.runtimeConfig,
          tenancyPublicPages: publicPages(inputs.pages),
          tenancySitemap: !!inputs.sitemap,
        } as typeof config.runtimeConfig
      })
    })
  })
  return { variedHeaders: () => variedHeaders, fetchTargets: () => targets('pinned'), sitemapFeeds: () => targets('sitemap') }
}

// Nitro v2 and v3 expose different fields. Leave unrelated errors, including
// application 403s, to the app's failOnError and ignoreStatusCodes settings.
function isPrerenderDenial(error?: { statusCode?: number, statusMessage?: string, status?: number, statusText?: string }) {
  return (error?.statusCode ?? error?.status) === 403 && (error?.statusMessage ?? error?.statusText) === PRERENDER_DENIED
}

function publicFiles(nuxt: Nuxt, assets: { dir: string, baseURL?: string }[]) {
  const files: string[] = []
  for (const asset of assets) {
    const dir = resolve(nuxt.options.rootDir, asset.dir)
    // Nuxt owns the client bundle and app manifest, even below a /** rule.
    const buildPath = relative(nuxt.options.buildDir, dir).split(sep).join('/')
    if (/^(?:dist\/client|manifest)(?:\/|$)/.test(buildPath) || !existsSync(dir))
      continue
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (entry.isDirectory())
        continue
      const path = relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/')
      const url = (asset.baseURL ?? '').replace(/\/+$/, '') + '/' + path
      files.push(url)
      if (entry.isSymbolicLink())
        files.push(url + '/**')
    }
  }
  return files
}
