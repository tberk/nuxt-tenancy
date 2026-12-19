import { isDeepStrictEqual } from 'node:util'
import { getVaryNames, isCached, prepareCacheRules } from '../cache'
import type { CacheableRouteRule, CacheRuleOptions } from '../cache'
import { checkScopeRules, getScopePath, isIgnoredPath, TENANCY_ENDPOINT, TenancyConfigError, withScopeMiddleware } from '../runtime/shared'
import { sitemapRoutes } from '../runtime/shared/sitemap'

export type Rules = Record<string, CacheableRouteRule>
export interface RuleInputs {
  ignorePaths: readonly string[]
  files: string[]
  payloadExtraction: boolean
  prerender: string[]
  pages: Map<string, unknown>
  cache: Omit<CacheRuleOptions, 'inheritedVary'>
  sensitive?: boolean
  sitemap?: { redirect?: string }
  sitemapOutput?: string[]
}

const PAYLOAD_SUFFIX = '/_payload.json'
const DYNAMIC = /[:*?()[\]{}%\\]/

// Nuxt encodes non-ASCII filenames in page paths. Leave escaped ASCII
// (including separators and double encoding) and malformed escapes unverified.
function decodeUnicode(path: string) {
  if (!path.includes('%') || /%[0-7]/.test(path))
    return path
  try {
    return decodeURIComponent(path)
  }
  catch {
    return path
  }
}

export function publicPages(pages: RuleInputs['pages']) {
  const paths: string[] = []
  for (const [path, scope] of pages) {
    const literal = decodeUnicode(path)
    if (scope === 'any' && !DYNAMIC.test(literal))
      paths.push(encodeURI(literal))
  }
  return paths
}

function normalize(path: string, sensitive = false) {
  // Nitro v3 also accepts method-specific rules. They can still intercept
  // a scoped page even though tenancy itself must cover every method.
  const value = decodeUnicode(path).replace(/^[a-z]+\s+(?=\/)/i, '').replace(/\/+$/, '') || '/'
  return sensitive ? value : value.toLowerCase()
}

// Check segment boundaries. Bound unverified patterns (including Vue route
// parameters) by their static prefix, so an uncertain overlap fails closed.
function pattern(path: string, sensitive = false) {
  const value = normalize(path, sensitive)
  const parts = value.split('/')
  const index = parts.findIndex(part => DYNAMIC.test(part))
  return { path: index < 0 ? value : parts.slice(0, index).join('/') || '/', subtree: index >= 0 }
}

type Pattern = ReturnType<typeof pattern>

function isPayload(path: string) {
  const value = normalize(path)
  return getScopePath(value) !== value
}

function contains(a: Pattern, b: Pattern) {
  return a.subtree ? isIgnoredPath(b.path, [a.path]) : !b.subtree && a.path === b.path
}

function* staticPaths(files: string[]) {
  for (const file of files) {
    yield file
    const plain = file.replace(/\.(?:gz|br|zst)$/, '')
    if (plain !== file)
      yield plain
    if (plain.endsWith('/index.html'))
      yield plain.slice(0, -'/index.html'.length) || '/'
  }
}

// Admission cannot intercept earlier responses. Only allow scanned GETs
// without a possible bypass. Pinned requests require literal routes.
// Sitemap independently fetches feeds, which can include a tenant parameter.
export function fetchTargets(handlers: { route?: string, method?: string, middleware?: boolean }[], rules: Rules, files: string[], prerender: string[], kind: 'pinned' | 'sitemap' = 'pinned') {
  const blocked = [
    ...staticPaths(files),
    ...prerender.map(route => route.split(/[?#]/)[0]!),
    ...Object.keys(rules).filter((path) => {
      const rule = rules[path]!
      return rule.proxy || rule.redirect || rule.prerender
        || (kind === 'sitemap' && (isCached(rule) || Object.keys(rule.headers ?? {}).some(key => key.toLowerCase() === 'cache-control')))
    }),
  ].map(path => pattern(path))
  const allowed = kind === 'sitemap' ? /^\/api(?:\/:?[\w-]+)+$/ : /^\/api(?:\/[\w-]+)+$/
  const targets: string[] = []
  for (const { route, method, middleware } of handlers) {
    if (!route || middleware || (method && method.toLowerCase() !== 'get') || !allowed.test(route))
      continue
    const target = pattern(route)
    if (!blocked.some(match => overlaps(match, target)))
      targets.push(route)
  }
  return targets
}

// A broad rule can affect entry XML, an index or any future child. Check
// every projection, including updates and Nitro's final generated rules.
function checkSitemap(rules: Rules, inputs: RuleInputs, redirect?: string) {
  const routes = sitemapRoutes.map(route => pattern(route))
  function conflict(path: string, reason: string) {
    if (routes.some(route => overlaps(route, pattern(path))))
      throw new TenancyConfigError(`Unsafe sitemap ${reason} at "${path}". Keep Sitemap routes dynamic, uncached and outside ignorePaths.`)
  }
  for (const [path, rule] of Object.entries(rules)) {
    for (const key of ['cache', 'swr', 'isr', 'prerender', 'proxy']) {
      if (rule[key] !== undefined && rule[key] !== false)
        conflict(path, key)
    }
    // Sitemap consumes explicit prerender targets during setup, leaving
    // X-Sitemap-Prerendered in the generated route rules.
    if (Object.keys(rule.headers ?? {}).some(key => /^(?:cache-control|x-sitemap-prerendered)$/i.test(key)))
      conflict(path, 'headers')
    const target = rule.redirect as string | { to?: string } | undefined
    if (target && !(redirect && path === '/sitemap.xml' && (typeof target === 'string' ? target : target.to) === redirect))
      conflict(path, 'redirect')
  }
  for (const path of inputs.ignorePaths)
    conflict(path.replace(/\/+$/, '') + '/**', 'exclusion')
  for (const path of inputs.prerender)
    conflict(path.split(/[?#]/)[0]!, 'prerender')
  for (const path of staticPaths(inputs.files.concat(inputs.sitemapOutput ?? [])))
    conflict(path, 'public asset')
}

export function checkConflicts(rules: Rules, inputs: RuleInputs) {
  if (inputs.sitemap)
    checkSitemap(rules, inputs, inputs.sitemap.redirect)
  const scopes = new Map<string, Pattern>()
  const resets: Pattern[] = []
  const pages = [...inputs.pages].filter(([, scope]) => scope !== 'any').map(([route]) => ({ route, match: pattern(route) }))
  const conflicts: [string, string][] = []
  for (const [path, rule] of Object.entries(rules)) {
    if (isPayload(path))
      continue
    if (rule.tenancy !== undefined) {
      if (!path.startsWith('/') || DYNAMIC.test(decodeUnicode(path).replace(/\/\*\*$/, '')))
        throw new TenancyConfigError(`Use a literal path or a final "/**" for the "tenancy" route rule at "${path}".`)
      if (rule.tenancy === 'any')
        resets.push(pattern(path))
      else
        scopes.set(path, pattern(path))
    }
    for (const key of ['redirect', 'proxy', 'prerender']) {
      if (rule[key])
        conflicts.push([path, key])
    }
  }
  for (const path of inputs.ignorePaths)
    conflicts.push([path.replace(/\/+$/, '') + '/**', 'exclusion'])
  for (const path of inputs.prerender)
    conflicts.push([path.split(/[?#]/)[0]!, 'prerender'])
  for (const file of staticPaths(inputs.files))
    conflicts.push([file, 'static file'])

  for (const [target, reason] of conflicts) {
    const match = pattern(target)
    // An exclusion or file at a payload can bypass the page's exact rule.
    match.path = getScopePath(match.path)
    function conflict(scope: string) {
      throw new TenancyConfigError(`Scope "${scope}" conflicts with ${reason} at "${target}". Keep scoped routes dynamic and outside ignorePaths.`)
    }
    if (contains(match, pattern(TENANCY_ENDPOINT)))
      conflict(TENANCY_ENDPOINT)
    for (const page of pages) {
      if (overlaps(page.match, match))
        conflict(page.route)
    }
    for (const [scope, parent] of scopes) {
      if (!overlaps(parent, match))
        continue
      // An exact reset opens only that path. An exclusion covers descendants
      // too, and therefore requires a reset of the entire subtree.
      if (!resets.some(open => contains(parent, open) && contains(open, match) && !contains(open, parent)))
        conflict(scope)
    }
  }
}

function overlaps(a: Pattern, b: Pattern) {
  return contains(a, b) || contains(b, a)
}

// A header-only rule shares the nearest enclosing cache. If that cache is
// disabled, its headers still apply to descendants that re-enable caching.
function cacheVariants(rules: Rules, sensitive = false) {
  const boundaries: { match: Pattern, cached: boolean }[] = []
  const variants: [Pattern, string[]][] = []
  for (const [path, rule] of Object.entries(rules)) {
    const cached = isCached(rule)
    if (!cached && rule.cache !== false && rule.swr !== false)
      continue
    // Only a proven match can cut off inheritance from a broader cache.
    if (!path.startsWith('/') || DYNAMIC.test(decodeUnicode(path).replace(/\/\*\*$/, ''))) {
      if (cached)
        throw new TenancyConfigError(`Use a literal path or a final "/**" for the cache rule at "${path}".`)
      continue
    }
    const match = pattern(path, sensitive)
    boundaries.push({ match, cached })
    if (rule.cache && Array.isArray(rule.cache.varies))
      variants.push([match, rule.cache.varies.filter(name => typeof name === 'string').map(name => name.toLowerCase())])
  }
  for (const [path, rule] of Object.entries(rules)) {
    const names = getVaryNames(rule)
    if (!names.length)
      continue
    const match = pattern(path, sensitive)
    let nearest: typeof boundaries[number] | undefined
    for (const boundary of boundaries) {
      if (contains(boundary.match, match) && (!nearest || contains(nearest.match, boundary.match)))
        nearest = boundary
    }
    variants.push([nearest?.cached ? nearest.match : match, names])
  }
  // V3 replaces a parent's varies list on a nested cache. Carry variants
  // down explicitly, without copying a child's list back into its parent.
  return (path: string) => {
    const match = pattern(path, sensitive)
    return variants.filter(([other]) => contains(other, match)).flatMap(([, names]) => names)
  }
}

/**
 * Work on a fresh rule set. Nuxt passes the previous projection back through
 * updateConfig, then fills in cache and SSR fields at Nitro build:before.
 * Recreate our fields from the page each time, including explicit resets.
 */
export function transformRules(input: Rules, options: RuleInputs, previous: Rules = {}, generated = false) {
  const errors = checkScopeRules(input)
  if (errors.length)
    throw new TenancyConfigError(errors.map(issue => issue.message).join(' '))

  const pages: Rules = {}
  const payloads: Rules = {}
  for (const [path, rule] of Object.entries(input)) {
    if (!isPayload(path)) {
      pages[path] = { ...rule }
      continue
    }
    if (generated && options.payloadExtraction) {
      payloads[path] = { ...rule }
      continue
    }
    // Nitro v2 adds undefined redirect and proxy fields during normalization.
    const fields = Object.fromEntries(Object.entries(rule ?? {}).filter(([, value]) => value !== undefined))
    // Nitro v3 encodes Unicode keys between nitro:config and nitro:init.
    if (!isDeepStrictEqual(fields, previous[path] ?? previous[decodeUnicode(path)]))
      throw new TenancyConfigError(`Explicit payload rule at "${path}". Configure the page instead.`)
  }
  checkConflicts(pages, options)
  // The host can change hands between a shell and bootstrap. Never let
  // a wildcard cache or an explicit rule replay an earlier resolution.
  // The wildcard covers the development endpoints below the bootstrap path.
  const reserved = Object.keys(pages).filter(path => path.startsWith(TENANCY_ENDPOINT + '/'))
  for (const path of new Set([TENANCY_ENDPOINT, TENANCY_ENDPOINT + '/**', ...reserved])) {
    pages[path] = { ...pages[path], cache: false }
    delete pages[path].swr
  }
  const projected = withScopeMiddleware(pages)
  for (const [path, rule] of Object.entries(projected)) {
    // Nuxt forces extraction off for global ssr: false. There is no
    // generated payload rule to seed or compare in that case.
    if (!options.payloadExtraction || path.endsWith('/**'))
      continue
    const key = path.replace(/\/+$/, '') + PAYLOAD_SUFFIX
    const payload = payloads[key]
    if (generated && payload) {
      for (const field of ['cache', 'tenancy', 'appMiddleware', 'redirect', 'proxy']) {
        if (!isDeepStrictEqual(rule[field], payload[field]))
          throw new TenancyConfigError(`Generated payload "${key}" disagrees with "${path}" on "${field}". Configure the page instead.`)
      }
    }
    if (rule.tenancy === undefined && !rule.appMiddleware)
      continue
    payloads[key] = {
      ...payloads[key],
      ...rule.tenancy !== undefined && { tenancy: rule.tenancy },
      appMiddleware: rule.appMiddleware,
    }
  }
  if (generated) {
    for (const key of Object.keys(payloads)) {
      const path = getScopePath(key)
      if (path === key || !(path in pages || path + '/' in pages))
        throw new TenancyConfigError(`Unexpected generated payload rule at "${key}". Configure the page instead.`)
    }
  }
  const rules = { ...projected, ...payloads }
  const varied = prepareCacheRules(rules, {
    ...options.cache,
    inheritedVary: cacheVariants(rules, options.sensitive),
  })
  return { rules, payloads, varied }
}
