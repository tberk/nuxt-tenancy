import { DEVTOOLS_SCOPE_SOURCES } from '../../src/runtime/shared/devtools'
import type { DevtoolsScopeSource, DevtoolsSnapshot } from '../../src/runtime/shared/devtools'
import type { Tenancy } from '../../src/runtime/shared/types'

/** How a part of the inspector reads: fine, to look at, wrong, or nothing to say. */
export type Tone = 'ok' | 'warn' | 'bad' | 'muted'

/** What the inspector says first: how the host of the page resolved, in a sentence. */
export interface StateSummary {
  /** `pending` while the app has no state, `skipped` for one without a resolution. */
  kind: 'pending' | 'skipped' | Tenancy['state'] | 'reserved'
  tone: Tone
  /** A word or two for the badge. */
  label: string
  text: string
}

/** A line of a list of names and values. `value` is `null` when there is none. */
export interface Row {
  key: string
  label: string
  value: string | null
}

/** One source of the route's scope, set or not. */
export interface ScopeRow {
  source: string
  label: string
  /** Where the app sets it. */
  hint: string
  /** The scope as text, or `null` when the source sets none. */
  scope: string | null
  tone: Tone
  /** What the scope does to this host. */
  result: string
}

/** The route of the page and what its scopes do to the host. */
export interface RouteSummary {
  kind: 'unavailable' | 'unchecked' | 'open' | 'in' | 'out'
  tone: Tone
  label: string
  text: string
  /** The path, or `null` when the route is not known. */
  path: string | null
  /** A second line under an error page: what the route is, and what the 404 is not. */
  note: string | null
  rows: ScopeRow[]
}

const RESOLVERS: Record<string, string> = {
  customDomain: 'its entry in customDomains',
  subdomain: 'a subdomain of a root domain',
  header: 'the tenant header',
  lookup: 'your resolver in server/tenancy.ts',
  path: 'the first segment of the path',
}

/** How the host of the page resolved, as a sentence. */
export function describeState(snapshot: DevtoolsSnapshot): StateSummary {
  const tenancy = snapshot.state?.tenancy
  if (!snapshot.state) {
    return {
      kind: 'pending',
      tone: 'muted',
      label: 'Pending',
      text: 'The app does not know the tenant yet. A prerendered page, and a page on an ignored path, ask the server for it once they have loaded.',
    }
  }
  if (!tenancy) {
    return {
      kind: 'skipped',
      tone: 'muted',
      label: 'Skipped',
      text: 'The host of this request was not resolved, as on a path in ignorePaths. The app has no tenant, and no route scope is checked.',
    }
  }
  const host = tenancy.host ?? 'the host'
  if (tenancy.state === 'tenant') {
    const how = RESOLVERS[tenancy.resolver]
    const found = `is the tenant ${tenancy.tenantId}, found by the ${tenancy.resolver} resolver${how ? ` (${how})` : ''}.`
    return {
      kind: 'tenant',
      tone: 'ok',
      label: 'Tenant',
      text: `${host}${tenancy.pathPrefix ?? ''} ${found}`,
    }
  }
  if (tenancy.state === 'apex') {
    if (tenancy.reserved) {
      return {
        kind: 'reserved',
        tone: 'warn',
        label: 'Reserved subdomain',
        text: `${host} is in reservedSubdomains. It has no tenant and no resolver is asked about it. It is not the apex either: it gets routes with no scope, and none that are scoped to 'tenant' or to 'apex'.`,
      }
    }
    return {
      kind: 'apex',
      tone: 'ok',
      label: 'Apex',
      text: tenancy.subdomain
        ? `${host} is in apexSubdomains of ${tenancy.rootDomain}, so it is the apex like the root domain itself. It has no tenant.`
        : `${host} is a root domain. It is the apex, which has no tenant.`,
    }
  }
  return {
    kind: 'unknown',
    tone: 'bad',
    label: 'Unknown host',
    text: tenancy.reason === 'malformed-host'
      ? 'The request had no host, or one that is not a valid hostname, so no resolver was asked.'
      : `No resolver found a tenant for ${host}, and it is not a root domain. It gets a 404 for every page, or with unknownHost: 'continue' only routes with no scope.`,
  }
}

/** The development override of the resolution, as a sentence, or `null` without one. */
export function describeOverride(snapshot: DevtoolsSnapshot): string | null {
  const tenancy = snapshot.state?.tenancy
  if (!tenancy?.overridden)
    return null
  return `Development override: the request was made to ${tenancy.overridden.host ?? 'a malformed host'} and resolved as shown here.`
}

/** The resolution, field by field. Empty while the host is not resolved. */
export function getResolutionRows(snapshot: DevtoolsSnapshot): Row[] {
  const tenancy = snapshot.state?.tenancy
  if (!tenancy)
    return []
  const tenant = tenancy.state === 'tenant' ? tenancy : null
  const rows: Row[] = [
    { key: 'state', label: 'State', value: tenancy.state },
    { key: 'tenant', label: 'Tenant', value: tenancy.tenantId },
    { key: 'resolver', label: 'Resolver', value: tenant?.resolver ?? null },
    { key: 'host', label: 'Host', value: tenancy.host },
    { key: 'rootDomain', label: 'Root domain', value: ('rootDomain' in tenancy ? tenancy.rootDomain : undefined) ?? null },
    { key: 'subdomain', label: 'Subdomain', value: ('subdomain' in tenancy ? tenancy.subdomain : undefined) ?? null },
    { key: 'pathPrefix', label: 'Path prefix', value: tenant?.pathPrefix ?? null },
  ]
  if (tenancy.state === 'unknown')
    rows.push({ key: 'reason', label: 'Reason', value: tenancy.reason })
  if (tenancy.overridden)
    rows.push({ key: 'overridden', label: 'Requested host', value: tenancy.overridden.host })
  return rows
}

const SOURCES: Record<string, { label: string, hint: string }> = {
  rule: { label: 'Route rule', hint: 'tenancy in routeRules' },
  page: { label: 'Page meta', hint: 'tenancy in definePageMeta' },
}

function describeSource(source: string): { label: string, hint: string } {
  return SOURCES[source] ?? { label: source, hint: '' }
}

/** What the host is, for a scope that leaves it out. */
function describeHost(tenancy: Tenancy): string {
  if (tenancy.state === 'tenant')
    return 'a tenant'
  if (tenancy.state === 'unknown')
    return 'an unknown host'
  return tenancy.reserved ? 'a reserved subdomain' : 'the apex'
}

/** A source of a route's scope as a line: what it sets, and what that does to the host. */
export function toScopeRow(source: string, scope: DevtoolsScopeSource | undefined): ScopeRow {
  const base = { source, ...describeSource(source) }
  if (!scope)
    return { ...base, scope: null, tone: 'muted', result: 'Not set' }
  if (!scope.valid)
    return { ...base, scope: scope.scope, tone: 'bad', result: 'Not a scope, so no host gets the route' }
  if (scope.inScope === null)
    return { ...base, scope: scope.scope, tone: 'muted', result: 'Not checked' }
  return scope.inScope
    ? { ...base, scope: scope.scope, tone: 'ok', result: 'Includes this host' }
    : { ...base, scope: scope.scope, tone: 'bad', result: 'Excludes this host' }
}

/** A list in words: "a", "a and b". */
function join(parts: string[]): string {
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? ''
}

/** The route of the page, the scope from each source, and which one excludes the host. */
export function describeRoute(snapshot: DevtoolsSnapshot): RouteSummary {
  const { route, error } = snapshot
  const tenancy = snapshot.state?.tenancy ?? null
  if (!route) {
    return {
      kind: 'unavailable',
      tone: 'muted',
      label: 'Unavailable',
      text: error
        ? `A ${error.status} error page is up, and the error does not name a path, so the route behind it is not known.`
        : 'The app has no route yet.',
      path: null,
      note: null,
      rows: [],
    }
  }

  // Every known source, set or not, then any source this tab does not know yet.
  const names = [...DEVTOOLS_SCOPE_SOURCES, ...route.scopes.map(scope => scope.source).filter(source => !(DEVTOOLS_SCOPE_SOURCES as readonly string[]).includes(source))]
  const rows = names.map(source => toScopeRow(source, route.scopes.find(scope => scope.source === source)))
  const summary = { path: route.path, rows }

  let verdict: Pick<RouteSummary, 'kind' | 'tone' | 'label' | 'text'>
  const excluding = route.scopes.filter(scope => scope.inScope === false)
  if (!route.scopes.length) {
    verdict = { kind: 'open', tone: 'ok', label: 'No scope', text: 'No source sets a scope, so every host gets this route.' }
  }
  else if (!tenancy) {
    verdict = { kind: 'unchecked', tone: 'muted', label: 'Not checked', text: 'The scopes are checked once the host is resolved.' }
  }
  else if (!excluding.length) {
    verdict = { kind: 'in', tone: 'ok', label: 'In scope', text: `This host is ${describeHost(tenancy)}, which every scope of the route includes.` }
  }
  else {
    const reasons = excluding.map((scope) => {
      const label = describeSource(scope.source).label.toLowerCase()
      return scope.valid ? `the ${label} scopes the route to '${scope.scope}'` : `the ${label} sets ${scope.scope}, which is not a scope`
    })
    verdict = { kind: 'out', tone: 'bad', label: 'Out of scope', text: `This host is ${describeHost(tenancy)}, and ${join(reasons)}. The host gets a 404.` }
  }

  let note: string | null = null
  if (error) {
    const what = `A ${error.status} error page is up. This is the route that the path of the error matches`
    if (!route.matched)
      note = `${what}: no page does, which is a 404 on every host.`
    else if (verdict.kind === 'out')
      note = `${what}.`
    else
      note = `${what}. Its scopes do not explain the error, so it comes from the page or the app.`
  }
  return { ...verdict, ...summary, note }
}

/** A value of the tenant's public data as text. Text is shown as it is, anything else as JSON. */
export function formatValue(value: unknown): string {
  if (typeof value === 'string')
    return value
  try {
    return JSON.stringify(value) ?? String(value)
  }
  catch {
    return String(value)
  }
}

/** The public data of the tenant, field by field, or `null` when the page has no tenant. */
export function getPublicRows(snapshot: DevtoolsSnapshot): Row[] | null {
  const tenant = snapshot.state?.tenant
  if (!tenant)
    return null
  return Object.entries(tenant.public ?? {}).map(([key, value]) => ({ key, label: key, value: formatValue(value) }))
}
