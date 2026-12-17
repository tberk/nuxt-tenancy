import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { defineNuxtModule, getNitroVersion } from '@nuxt/kit'
import type { NuxtPage } from '@nuxt/schema'
import { varyCacheRulesByHost } from '../../../src/cache'
import type { CacheableRouteRule } from '../../../src/cache'
import { checkScopeRules, getScopePath, withScopeMiddleware } from '../../../src/runtime/shared/scope'
import { isIgnoredPath } from '../../../src/runtime/shared/paths'

// Only qualify literal paths and final /** here. Conservatively reject
// overlaps even if another, more specific rule might cancel one.
function overlaps(a: string, b: string) {
  function covers(pattern: string, path: string) {
    return pattern.endsWith('/**') ? isIgnoredPath(path, [pattern.slice(0, -2)]) : pattern === path
  }
  return covers(a, b) || covers(b, a)
}

export default defineNuxtModule({
  setup(_, nuxt) {
    let built = false
    const accepted = new Map<string, NuxtPage['rules']>()

    // At this hook Nuxt still knows which rules came from a page. On a
    // rescan restore the previous input before Nuxt can merge a bad edit.
    function checkInline(pages: NuxtPage[]) {
      for (const page of pages) {
        const key = page.file ?? page.path
        const rules = page.rules
        if (!built && rules && 'tenancy' in rules)
          throw new Error(`Inline tenancy in ${key}`)
        if (!built)
          accepted.set(key, rules)
        else if (rules) {
          const unsupported = Object.keys(rules).find(name => name !== 'cache' && name !== 'swr')
          if (unsupported) {
            console.error(`Rejected inline ${unsupported} in ${key}. Only cache edits qualified.`)
            page.rules = accepted.get(key)
          }
        }
        checkInline(page.children ?? [])
      }
    }

    const publicDir = join(nuxt.options.rootDir, 'public')
    const bypass = new Map<string, string>()
    for (const path of nuxt.options.tenancy.ignorePaths ?? [])
      bypass.set(path + '/**', 'exclusion')
    if (existsSync(publicDir)) {
      for (const file of readdirSync(publicDir, { recursive: true, withFileTypes: true })) {
        if (file.isFile())
          bypass.set(join(file.parentPath, file.name).slice(publicDir.length), 'static file')
      }
    }

    function apply(rules: Record<string, CacheableRouteRule>, initial = false) {
      const conflicts = new Map(bypass)
      const { errors } = checkScopeRules(rules)
      if (errors.length)
        throw new Error(errors[0]!.message)
      for (const [path, rule] of Object.entries(rules)) {
        if (getScopePath(path) !== path) {
          // Before build:before the only allowed payload rules are our
          // scope projections carried through by Nuxt's inline updater.
          if (initial || !rule.tenancy || rule.cache !== undefined || rule.swr !== undefined)
            throw new Error(`Explicit payload rule at ${path}`)
        }
        for (const key of ['redirect', 'proxy', 'prerender']) {
          if (rule[key])
            conflicts.set(path, key)
        }
      }
      for (const [path, rule] of Object.entries(rules)) {
        if (!rule.tenancy || rule.tenancy === 'any')
          continue
        for (const [target, reason] of conflicts) {
          if (overlaps(path, getScopePath(target)))
            throw new Error(`Scope ${path} conflicts with ${reason} at ${target}`)
        }
      }
      const projected = withScopeMiddleware(rules)
      varyCacheRulesByHost(projected, { varyHeader: false })
      // Nuxt fills in cache settings later. Seed only the fields it omits.
      for (const [path, rule] of Object.entries(projected)) {
        if (rule.tenancy && !path.endsWith('/**') && getScopePath(path) === path) {
          const payload = path.replace(/\/$/, '') + '/_payload.json'
          projected[payload] = { tenancy: rule.tenancy, appMiddleware: rule.appMiddleware }
        }
      }
      return projected
    }

    nuxt.hook('pages:resolved', checkInline)
    nuxt.hook('modules:done', () => {
      nuxt.hook('nitro:config', (config) => {
        // v2's default dev filesystem cache survives a Nuxt restart.
        if (nuxt.options.dev && getNitroVersion(nuxt) === 2) {
          config.devStorage ||= {}
          config.devStorage.cache = { driver: 'memory' }
        }
        for (const path of config.prerender?.routes ?? [])
          bypass.set(path, 'prerender')
        config.routeRules = apply(config.routeRules ?? {}, true)
      })
      nuxt.hook('nitro:init', (nitro) => {
        nitro.options.runtimeConfig.instance = { id: randomUUID(), major: getNitroVersion(nuxt) }
        const update = nitro.updateConfig.bind(nitro)
        nitro.hooks.hook('build:before', () => {
          built = true
        })
        nitro.updateConfig = async (config) => {
          if (!config.routeRules)
            return update(config)
          // A live update retains generated payload rules from the
          // previous build. Never apply just the page half of the change.
          if (built && nuxt.options.dev)
            return nuxt.callHook('restart')
          if (built)
            throw new Error('Restart required for route rule changes')
          await update({ ...config, routeRules: apply(config.routeRules) })
        }
      })
    })
  },
})
