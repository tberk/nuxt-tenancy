import { DEVTOOLS_SCOPE_SOURCES } from '../../src/runtime/shared/devtools'
import type { DevtoolsScopeSource, DevtoolsSnapshot } from '../../src/runtime/shared/devtools'
import type { Tenancy } from '../../src/runtime/shared/types'

/** How a part of the inspector reads: fine, to look at, wrong, or nothing to say. */
export type Tone = 'ok' | 'warn' | 'bad' | 'muted'

/** What the inspector says first: how the host of the page resolved, in a sentence. */
export interface StateSummary {
  kind: 'pending' | 'skipped' | 'failed' | Tenancy['state']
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

/** How the host of the page resolved, as a sentence. */
export function describeState(snapshot: DevtoolsSnapshot): StateSummary {
  const tenancy = snapshot.state?.tenancy
  if (snapshot.bootstrap === 'failed') {
    return {
      kind: 'failed',
      tone: 'bad',
      label: 'Failed',
      text: 'The app could not load a valid public tenant snapshot. Reload the page to retry.',
    }
  }
  if (snapshot.bootstrap === 'skipped') {
    return {
      kind: 'skipped',
      tone: 'muted',
      label: 'Skipped',
      text: 'This path is in ignorePaths. Both tenant readers stay empty here.',
    }
  }
  if (!tenancy) {
    return {
      kind: 'pending',
      tone: 'muted',
      label: 'Pending',
      text: 'The app is waiting for the server to resolve the host.',
    }
  }
  const host = tenancy.host ?? 'the host'
  if (tenancy.state === 'tenant') {
    return {
      kind: 'tenant',
      tone: 'ok',
      label: 'Tenant',
      text: `${host} belongs to ${tenancy.tenantId} (${tenancy.source}).`,
    }
  }
  if (tenancy.state === 'reserved') {
    return {
      kind: 'reserved',
      tone: 'warn',
      label: 'Reserved subdomain',
      text: `${host} is in reservedSubdomains. It has no tenant and can only open unscoped routes and routes with scope 'any'.`,
    }
  }
  if (tenancy.state === 'apex') {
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
      ? 'The host is missing or invalid, or the trusted X-Forwarded-Proto value is invalid. The request skips lookup and gets a 404 even with unknownHost: \'continue\'.'
      : `No tenant matches ${host}. It gets a 404 by default. With unknownHost: 'continue', it can only open unscoped routes and routes with scope 'any'.`,
  }
}

/** The development override of the resolution, as a sentence, or `null` without one. */
export function describeOverride(snapshot: DevtoolsSnapshot): string | null {
  const tenancy = snapshot.state?.tenancy
  if (!tenancy?.overridden)
    return null
  return `The development override simulates ${tenancy.host} on ${tenancy.overridden.host}.`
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
    { key: 'source', label: 'Source', value: tenant?.source ?? null },
    { key: 'address', label: 'Matched address', value: tenant ? JSON.stringify(tenant.address) : null },
    { key: 'isPrimary', label: 'Primary', value: tenant ? tenant.isPrimary === null ? 'Ambiguous' : tenant.isPrimary ? 'Yes' : 'No' : null },
    { key: 'host', label: 'Host', value: tenancy.host },
    { key: 'rootDomain', label: 'Root domain', value: tenancy.rootDomain ?? null },
    { key: 'subdomain', label: 'Subdomain', value: tenancy.subdomain ?? null },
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
  return tenancy.state === 'reserved' ? 'a reserved subdomain' : 'the apex'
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
  if (snapshot.bootstrap === 'failed') {
    verdict = { kind: 'unchecked', tone: 'bad', label: 'Not checked', text: 'Bootstrap failed before the app could check this route.' }
  }
  else if (snapshot.bootstrap === 'skipped') {
    verdict = { kind: 'unchecked', tone: 'muted', label: 'Skipped', text: 'Excluded routes have no tenant context. Only public pages can render here.' }
  }
  else if (!route.scopes.length) {
    verdict = { kind: 'open', tone: 'ok', label: 'No scope', text: 'Neither a route rule nor page meta restricts this route.' }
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
