import { defineNuxtModule, getNitroVersion } from '@nuxt/kit'
import { varyCacheRulesByHost } from '../../../src/cache'
import type { CacheableRouteRule } from '../../../src/cache'

function apply(rules: Record<string, CacheableRouteRule>, allowSWR: boolean, headers: string[]) {
  for (const [path, rule] of Object.entries(rules)) {
    // v3 can apply a rule's Vary after admission. Include those fields
    // in the actual request key before Nitro narrows the request.
    const vary = Object.entries(rule.headers ?? {}).find(([name]) => name.toLowerCase() === 'vary')?.[1]
    if (vary) {
      const names = vary.toLowerCase().split(',').map(name => name.trim())
      if (names.some(name => !['accept', 'accept-language', 'origin'].includes(name)))
        throw new Error(`Unsupported Vary at ${path}`)
      varyCacheRulesByHost({ [path]: rule }, { headers: names, varyHeader: false })
    }
    if (rule.isr !== undefined && rule.isr !== false)
      throw new Error(`Unsupported isr at ${path}`)
    if (rule.swr !== undefined && rule.swr !== false && (!Number.isInteger(rule.swr) || Number(rule.swr) <= 0))
      throw new Error(`Unsupported swr at ${path}`)
    if (!allowSWR && (rule.swr || (rule.cache && rule.cache.swr)))
      throw new Error(`Unsupported swr at ${path}`)
    if ((rule.cache || rule.swr) && (path.includes('*') || path.includes(':') || rule.prerender || rule.proxy || rule.redirect))
      throw new Error(`Unsupported cache route at ${path}`)
    if (rule.cache === undefined || rule.cache === false)
      continue
    if (typeof rule.cache !== 'object' || !rule.cache || Array.isArray(rule.cache))
      throw new Error(`Unsupported cache at ${path}`)
    for (const key of Object.keys(rule.cache)) {
      if (!['maxAge', 'swr', 'varies'].includes(key))
        throw new Error(`Unsupported cache.${key} at ${path}`)
    }
    for (const name of rule.cache.varies ?? []) {
      if (!['host', ...headers, 'accept', 'accept-language', 'origin'].includes(name.toLowerCase()))
        throw new Error(`Unsupported cache variant ${name} at ${path}`)
    }
    // v3 lowers numeric SWR to cache.swr before the final pass.
    if (!rule.swr && (!Number.isInteger(rule.cache.maxAge) || Number(rule.cache.maxAge) <= 0 || typeof rule.cache.swr !== 'boolean'))
      throw new Error(`Expected positive maxAge and explicit cache.swr at ${path}`)
  }
  varyCacheRulesByHost(rules, { headers, varyHeader: false })
}

export default defineNuxtModule({
  defaults: { probeSWR: false },
  setup({ probeSWR }, nuxt) {
    // Opt into the failing v3 experiment only in the live comparison.
    if (probeSWR) {
      for (const path of ['/stale', '/api/stale'])
        nuxt.options.routeRules[path] = { swr: 2, cache: { varies: ['Accept-Language', 'accept'] } }
    }
    nuxt.hook('modules:done', () => {
      const v2 = getNitroVersion(nuxt) === 2
      const allowSWR = v2 || probeSWR
      const headers: string[] = []
      if (nuxt.options.tenancy.trustForwardedHost)
        headers.push('x-forwarded-host')
      if (nuxt.options.tenancy.trustForwardedProto)
        headers.push('x-forwarded-proto')
      nuxt.hook('nitro:config', (config) => {
        for (const [name, value] of Object.entries(config.cache?.defaults ?? {})) {
          if (name !== 'allowQuery' || value !== true)
            throw new Error(`Unsupported cache default ${name}`)
        }
        if (nuxt.options.dev && v2) {
          config.devStorage ||= {}
          config.devStorage.cache = { driver: 'memory' }
        }
        apply(config.routeRules ?? {}, allowSWR, headers)
      })
      nuxt.hook('nitro:init', (nitro) => {
        let built = false
        const update = nitro.updateConfig.bind(nitro)
        nitro.updateConfig = async (config) => {
          if (config.routeRules) {
            if (built)
              throw new Error('Restart required for route rule changes')
            apply(config.routeRules, allowSWR, headers)
          }
          await update(config)
        }
        nitro.hooks.hook('build:before', () => {
          built = true
          apply(nitro.options.routeRules, allowSWR, headers)
        })
      })
    })
  },
})
