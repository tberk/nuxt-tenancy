import { existsSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { useLogger } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { pageScanner } from './pages'
import { checkConflicts, publicPages, transformRules } from './transform'
import type { RuleInputs, Rules } from './transform'
import { checkScopePages, getCacheHeaders, OVERRIDE_HEADER, TenancyConfigError } from '../runtime/shared'
import type { ResolvedTenancyOptions } from '../runtime/shared'

interface Options {
  resolved: Omit<ResolvedTenancyOptions, 'index'>
  varyByHost: boolean
  overrideEnabled: boolean
  nitroVersion: number
  prerenderHandler: string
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
    vary: options.varyByHost
      ? {
          headers: options.overrideEnabled ? [...headers, OVERRIDE_HEADER] : headers,
          varyHeader: options.nitroVersion === 2,
          internalHeaders: [OVERRIDE_HEADER],
        }
      : undefined,
  }
  let variedHeaders: string[] | null = null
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
    const result = transformRules(rules, inputs, payloads, generated)
    if (generated && !isDeepStrictEqual(result.rules, rules))
      throw new TenancyConfigError('Generated route rules changed tenancy or cache settings. Configure rules before Nitro builds.')
    if (result.isr.length && !built)
      logger.warn(`These route rules use platform ISR outside Nitro's host cache key: ${result.isr.join(', ')}. Check that the platform keeps one cache per host.`)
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

  nuxt.hook('nitro:init', (nitro) => {
    inputs.files = publicFiles(nuxt, nitro.options.publicAssets)
    inputs.prerender = nitro.options.prerender.routes ?? []
    checkConflicts(current, inputs)
    // Nuxt 4.7.1 updates the full table after extracting page rules. Never
    // hot-apply one half of a page/payload pair after payload generation.
    const update = nitro.updateConfig.bind(nitro)
    nitro.updateConfig = async (config) => {
      if (!config.routeRules)
        return update(config)
      if (built) {
        if (nuxt.options.dev)
          return nuxt.callHook('restart')
        throw new TenancyConfigError('Restart required for route rule changes after the build.')
      }
      await update({ ...config, routeRules: apply(config.routeRules as Rules) as typeof config.routeRules })
      // Nuxt does this for its inline updater. A module calling updateConfig
      // directly on v3 otherwise leaves the router on its initial rules.
      if ('routing' in nitro)
        (nitro.routing as { sync: () => void }).sync()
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
      inputs.prerender = Array.from(config.prerender?.routes ?? []).filter((route): route is string => !!route)
      config.routeRules = apply(config.routeRules as Rules ?? {}) as typeof config.routeRules
    })
    nuxt.hook('nitro:init', (nitro) => {
      // Both builders register their own build:before hook during nitro:init.
      // Wait until ready to inspect the generated table after those hooks.
      nuxt.hook('ready', () => {
        nitro.hooks.hook('build:before', () => {
          built = true
          apply(nitro.options.routeRules as Rules, true)
        })
      })

      // The separate prerender server does not inherit scanned middleware.
      // It can emit SPA shells without ever entering Vue.
      nitro.hooks.hook('prerender:config', (config) => {
        // Nitro creates this instance from its original config, before updates.
        config.routeRules = nitro.options.routeRules
        const prerender = nitro.options.prerender
        prerender.failOnError = true
        if ('ignoreStatusCodes' in prerender && Array.isArray(prerender.ignoreStatusCodes))
          prerender.ignoreStatusCodes = prerender.ignoreStatusCodes.filter(code => code !== 403)
        config.handlers = [{ middleware: true, handler: options.prerenderHandler }, ...config.handlers ?? []] as typeof config.handlers
        config.runtimeConfig = {
          ...config.runtimeConfig,
          tenancyPublicPages: publicPages(inputs.pages),
        } as typeof config.runtimeConfig
      })
    })
  })
  return () => variedHeaders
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
