import type { Tenancy, TenancyScope } from './types'

/** The values of the `tenancy` route rule. */
export const TENANCY_SCOPES: readonly TenancyScope[] = ['tenant', 'apex', 'any']

/** Whether a value is one the `tenancy` route rule accepts. */
export function isTenancyScope(value: unknown): value is TenancyScope {
  return TENANCY_SCOPES.includes(value as TenancyScope)
}

/**
 * Where the server middleware leaves the path of a request that is outside
 * the scope of its route rule, on the context of the request. The handler
 * that runs after all other server middleware answers it with the 404.
 */
export const OUT_OF_SCOPE_KEY = '_tenancyOutOfScope'

const warned = new Set<string>()

/**
 * Report a scope that is none of the three values and reached the server or
 * the app anyway, such as one from a variable, which the build cannot read.
 * The route or page is then served to no host, so without this line it would
 * be a 404 with no trace of why. Logged once per subject, of which there
 * are as many as pages.
 */
export function warnInvalidScope(subject: string, scope: unknown): void {
  if (warned.has(subject))
    return
  warned.add(subject)
  console.warn(`[nuxt-tenancy] ${subject} must be one of ${TENANCY_SCOPES.map(value => `"${value}"`).join(', ')}. Got ${JSON.stringify(scope) ?? String(scope)}, so the page is served to no host.`)
}

/**
 * The route middleware that carry a rule's scope to the app. Nuxt gives the
 * app a fixed set of route rule keys, with `appMiddleware` among them and no
 * `tenancy`, so the scope of a rule is written as entries of these two names.
 */
export const SCOPE_MIDDLEWARE = {
  tenant: 'nuxt-tenancy-scope-tenant',
  apex: 'nuxt-tenancy-scope-apex',
} as const

/**
 * Whether a route or page with the given scope is served to a request that
 * resolved this way. The server and the app both decide with it.
 *
 * - No scope and `'any'` serve every request.
 * - `'tenant'` serves requests that resolved to a tenant.
 * - `'apex'` serves the root domains and their `apexSubdomains`, such as
 *   `www`. A reserved subdomain such as `admin` belongs to neither side, so
 *   like an unknown host it is served only routes with no scope.
 *
 * Any other value serves no request, so a rule that was mistyped fails closed.
 */
export function isInScope(scope: unknown, tenancy: Tenancy): boolean {
  if (scope === undefined || scope === null || scope === 'any')
    return true
  if (scope === 'tenant')
    return tenancy.state === 'tenant'
  if (scope === 'apex')
    return tenancy.state === 'apex' && !tenancy.reserved
  return false
}

// The payload of a page, which Nuxt serves below the page's own path.
const PAYLOAD_RE = /\/_payload\.js(?:on)?$/

/**
 * The path whose route rules decide the scope of a request: the path itself,
 * or for the payload of a page the path of the page, so that a rule on
 * `/dashboard` also covers `/dashboard/_payload.json`.
 */
export function getScopePath(pathname: string): string {
  return PAYLOAD_RE.test(pathname) ? pathname.replace(PAYLOAD_RE, '') || '/' : pathname
}

/**
 * A request path without the app's base URL, as route rules are written:
 * `/pricing` for `/app/pricing` below the base `/app/`. A path outside the
 * base is returned as it is.
 */
export function stripBase(pathname: string, base: string | undefined): string {
  const root = (base ?? '/').replace(/\/+$/, '')
  if (!root || !root.startsWith('/'))
    return pathname
  if (pathname === root)
    return '/'
  return pathname.startsWith(`${root}/`) ? pathname.slice(root.length) : pathname
}

/** A rule that the build reports: its route, and what is wrong with it. */
export interface ScopeRuleIssue {
  route: string
  message: string
}

/**
 * Check the `tenancy` rules of a set of route rules. An invalid value is an
 * error. A scope next to `redirect` or `proxy` is a warning: Nitro answers
 * those rules before the tenant is resolved, so the scope is never checked.
 */
export function checkScopeRules(routeRules: Record<string, unknown>): { errors: ScopeRuleIssue[], warnings: ScopeRuleIssue[] } {
  const errors: ScopeRuleIssue[] = []
  const warnings: ScopeRuleIssue[] = []
  for (const [route, value] of Object.entries(routeRules)) {
    const rule = (value ?? {}) as { tenancy?: unknown, redirect?: unknown, proxy?: unknown }
    if (rule.tenancy === undefined)
      continue
    if (!isTenancyScope(rule.tenancy)) {
      errors.push({ route, message: `The "tenancy" route rule of "${route}" must be one of ${TENANCY_SCOPES.map(scope => `"${scope}"`).join(', ')}. Got ${JSON.stringify(rule.tenancy) ?? String(rule.tenancy)}.` })
      continue
    }
    if (rule.tenancy === 'any')
      continue
    const answered = (['redirect', 'proxy'] as const).filter(name => rule[name] !== undefined && rule[name] !== false)
    if (answered.length)
      warnings.push({ route, message: `The route rule of "${route}" sets "tenancy" next to ${answered.map(name => `"${name}"`).join(' and ')}. Nitro answers that rule before the tenant is resolved, so the scope is not checked there and every host gets the ${answered.join(' and ')}.` })
  }
  return { errors, warnings }
}

/** The `appMiddleware` route rule as a record, however it was written. */
function toMiddlewareRecord(value: unknown): Record<string, boolean> {
  if (typeof value === 'string')
    return { [value]: true }
  if (Array.isArray(value))
    return Object.fromEntries(value.map(name => [String(name), true]))
  return value && typeof value === 'object' ? { ...value as Record<string, boolean> } : {}
}

/**
 * Write the scope of every `tenancy` rule into its `appMiddleware` rule, next
 * to the entries the app set, and return the rules that changed in a new
 * object. Both entries are always written, as `true` or `false`: route rules
 * merge, and a `false` entry takes a middleware away again, so `'any'` on
 * `/app/login` resets a `'tenant'` on `/app/**` in the app as on the server.
 *
 * Rules with an invalid scope are left alone. The build fails on those.
 */
export function withScopeMiddleware<T extends Record<string, unknown>>(routeRules: T): T {
  const result: Record<string, unknown> = { ...routeRules }
  for (const [route, value] of Object.entries(routeRules)) {
    const rule = (value ?? {}) as { tenancy?: unknown, appMiddleware?: unknown }
    if (!isTenancyScope(rule.tenancy))
      continue
    result[route] = {
      ...rule,
      appMiddleware: {
        ...toMiddlewareRecord(rule.appMiddleware),
        [SCOPE_MIDDLEWARE.tenant]: rule.tenancy === 'tenant',
        [SCOPE_MIDDLEWARE.apex]: rule.tenancy === 'apex',
      },
    }
  }
  return result as T
}

/**
 * The scope that the `tenancy` rules of a path give it, read in the app from
 * the merged `appMiddleware` rule that {@link withScopeMiddleware} wrote.
 */
export function getRuleScope(appMiddleware: unknown): TenancyScope | undefined {
  const entries = (appMiddleware && typeof appMiddleware === 'object' ? appMiddleware : {}) as Record<string, unknown>
  if (entries[SCOPE_MIDDLEWARE.tenant])
    return 'tenant'
  if (entries[SCOPE_MIDDLEWARE.apex])
    return 'apex'
  return undefined
}

/** A page as the build sees it: the part of Nuxt's page type that is read. */
export interface ScopedPage {
  path: string
  file?: string
  meta?: Record<string, unknown>
  children?: ScopedPage[]
}

/**
 * Check the scope that pages set with `definePageMeta({ tenancy })`, as far
 * as the build can read it: a value that is not written out in the page, such
 * as a variable, is only known in the app. An invalid value is an error.
 * `describeFile` words a page's file for the message, such as by a relative
 * path.
 */
export function checkScopePages(pages: ScopedPage[], describeFile: (file: string) => string = file => file, parent = ''): ScopeRuleIssue[] {
  const errors: ScopeRuleIssue[] = []
  for (const page of pages) {
    const route = page.path.startsWith('/') ? page.path : `${parent.replace(/\/$/, '')}/${page.path}`
    const scope = page.meta?.tenancy
    if (scope !== undefined && scope !== null && !isTenancyScope(scope))
      errors.push({ route, message: `The page meta "tenancy" of "${route}"${page.file ? ` (${describeFile(page.file)})` : ''} must be one of ${TENANCY_SCOPES.map(scope => `"${scope}"`).join(', ')}. Got ${JSON.stringify(scope) ?? String(scope)}.` })
    if (page.children?.length)
      errors.push(...checkScopePages(page.children, describeFile, route))
  }
  return errors
}
