import type { ResolvedTenancyOptions, Tenancy, TenancyScope } from './types'

/** The values of the `tenancy` route rule. */
export const TENANCY_SCOPES: readonly TenancyScope[] = ['tenant', 'apex', 'any']

/** Whether a value is one the `tenancy` route rule accepts. */
export function isTenancyScope(value: unknown): value is TenancyScope {
  return TENANCY_SCOPES.includes(value as TenancyScope)
}

/**
 * Whether a route with the given scope is served to a request that resolved
 * this way.
 *
 * - No scope and `'any'` serve every request.
 * - `'tenant'` serves requests that resolved to a tenant.
 * - `'apex'` serves the root domains and their `apexSubdomains`, such as
 *   `www`. A reserved subdomain such as `admin` belongs to neither side, so
 *   like an unknown host it is served only routes with no scope.
 *
 * Any other value serves no request, so a rule that was mistyped fails closed.
 */
export function isInScope(scope: unknown, tenancy: Tenancy, options: Pick<ResolvedTenancyOptions, 'apexSubdomains'>): boolean {
  if (scope === undefined || scope === null || scope === 'any')
    return true
  if (scope === 'tenant')
    return tenancy.state === 'tenant'
  if (scope === 'apex')
    return tenancy.state === 'apex' && (tenancy.subdomain === undefined || options.apexSubdomains.includes(tenancy.subdomain))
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
