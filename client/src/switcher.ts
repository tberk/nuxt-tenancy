import { DEVTOOLS_VERSION } from '../../src/runtime/shared/devtools'
import type { DevtoolsSeenTenant, DevtoolsSnapshot, DevtoolsTenantsResponse } from '../../src/runtime/shared/devtools'
import { isValidLabel, normalizeHost } from '../../src/runtime/shared/host'
import { resolveOptions } from '../../src/runtime/shared/options'
import { getPathRoot, getPathSegment, resolveTenant, runResolver } from '../../src/runtime/shared/resolve'
import { OVERRIDE_ENDPOINT, parseOverride } from '../../src/runtime/shared/override'
import type { ResolvedTenancyOptions, Tenancy } from '../../src/runtime/shared/types'

/** Where the app is open: the tab's own location, which is on the same origin. */
export interface AppLocation {
  protocol: string
  hostname: string
  port: string
}

/** How a way opens its tenant: a link to a host of this machine, or the development override on this host. */
export type WayVia = 'link' | 'override'

/** One way to open a tenant, or the apex: a host, a host and a path prefix, or a value of the tenant header. */
export interface Way {
  key: string
  kind: 'apex' | 'subdomain' | 'path' | 'customDomain' | 'header' | 'host'
  /** What it opens, as `acme.localhost`, `localhost/acme` or `x-tenant-id: acme`. */
  label: string
  /** How it opens, or `null` when it cannot: the host is not on this machine and the override is off. */
  via: WayVia | null
  /** The URL that opens it, or `null` when it cannot be opened from here. */
  href: string | null
  /** Whether keeping the page path would select a path tenant. */
  opensHome: boolean
  /** Whether the page is on it now. */
  current: boolean
}

/** A tenant, or the apex, with the ways to open it. */
export interface SwitchRow {
  key: string
  /** The tenant id, or `null` for the apex. */
  id: string | null
  /** Where the tab knows it from. */
  source: 'apex' | 'tenants' | 'customDomains' | 'seen'
  /** Whether the page is on it now. */
  current: boolean
  ways: Way[]
}

/** The Tenants view, worked out from the dev server's answer, the app's location and its snapshot. */
export interface SwitchModel {
  rows: SwitchRow[]
  /** The development override of this host, in a sentence with a link that clears it, or `null` without one. */
  override: { text: string, clearHref: string } | null
  /** The page path below the base URL and a tenant's prefix. */
  path: string
  /** Whether the path is that of the page, which the tab has only with a snapshot. */
  keepsPath: boolean
  /** Whether the development override is on. */
  overrideEnabled: boolean
  /** Whether the `header` resolver is on, so the free field takes a header value too. */
  headerResolver: boolean
  tenantHeader: string
}

/** The input of {@link describeSwitcher}. */
export interface SwitchInput {
  data: DevtoolsTenantsResponse
  location: AppLocation
  /** The app's snapshot, or `null` without one, as on a host whose pages are all a 404. */
  snapshot: DevtoolsSnapshot | null
}

const IPV4_LOOPBACK_RE = /^127(?:\.\d{1,3}){3}$/

/**
 * Whether a host is on this machine for any browser: `localhost`, a name
 * below it, which browsers resolve to the loopback address, or a loopback
 * address. Any other host needs a hosts-file entry or DNS, which the tab
 * cannot see.
 */
export function isLocalHost(host: string): boolean {
  return host === 'localhost' || host.endsWith('.localhost') || IPV4_LOOPBACK_RE.test(host) || host === '[::1]'
}

function getOrigin(location: AppLocation, host: string): string {
  return `${location.protocol}//${host}${location.port ? `:${location.port}` : ''}`
}

/**
 * A path below the base URL and the prefix of a tenant in the path:
 * `/base/acme/dashboard` for `/dashboard`, and `/base/acme` for `/`.
 */
export function joinTargetPath(base: string, prefix: string | null | undefined, path: string): string {
  const rest = path.replace(/^\/+/, '')
  const below = prefix ? `${prefix.replace(/^\/+/, '')}${rest ? `/${rest}` : ''}` : rest
  return `${base}${below}`
}

/**
 * The root domain that subdomain and path tenants open on: the one the page
 * is on when it is on this machine, else the first on this machine, else the
 * one the page is on, else the first.
 */
export function pickRootDomain(rootDomains: string[], hostname: string): string | null {
  const reachable = (host: string) => isLocalHost(host) || host === hostname
  // Longest first, as the module sorts them, so a nested root domain wins.
  const current = rootDomains.find(root => hostname === root || hostname.endsWith(`.${root}`))
  if (current && reachable(current))
    return current
  return rootDomains.find(reachable) ?? current ?? rootDomains[0] ?? null
}

interface Target {
  kind: Way['kind']
  label: string
  /** The host to open, or under a header value, to resolve as. */
  host: string | null
  prefix?: string | null
  header?: string
}

/**
 * The tenant and the ways of the page, which the view marks: the snapshot's
 * resolution, or `null` without one.
 */
function getCurrent(snapshot: DevtoolsSnapshot | null): Tenancy | null {
  return snapshot?.state?.tenancy ?? null
}

/** Reuse the synchronous resolvers with only the public routing options and ids. */
function routingOptions(data: DevtoolsTenantsResponse): ResolvedTenancyOptions {
  return resolveOptions({
    ...data.options,
    tenants: data.tenants ?? undefined,
    customDomains: Object.fromEntries(data.customDomains.map(({ host, tenantId }) => [host, tenantId])),
  })
}

/** Without a tenant list, only the server lookup can rule out a path tenant. */
function maySelectPathTenant(options: ResolvedTenancyOptions, host: string, header: string | undefined, path: string): boolean {
  const segment = getPathSegment(path)
  if (!segment || !options.resolvers.includes('path') || !getPathRoot(host, options))
    return false
  for (const name of options.resolvers) {
    if (name === 'lookup')
      continue
    const match = runResolver(name, host, options, { header, path: segment })
    if (name === 'path')
      return !options.tenants || match !== null
    if (match !== null)
      return false
  }
  return false
}

/**
 * Works out the Tenants view. A way to a host on this machine is a link to
 * it, which goes through the override endpoint of that host to clear an
 * override left there, so the host opens as itself. A way to any other host,
 * and a value of the tenant header, is the development override on the host
 * the tab is open on, which keeps the browser on its origin.
 */
export function describeSwitcher({ data, location, snapshot }: SwitchInput): SwitchModel {
  const { baseURL: base, options } = data
  const overrideEnabled = data.override.enabled
  const routing = routingOptions(data)
  const current = getCurrent(snapshot)
  const keepsPath = Boolean(snapshot?.route)
  const path = snapshot?.route?.path ?? '/'
  const root = pickRootDomain(options.rootDomains, location.hostname)
  const uses = (resolver: string) => options.resolvers.includes(resolver as never)

  function overrideURL(query: Record<string, string>, to: string): string {
    const params = new URLSearchParams({ ...query, to })
    return `${getOrigin(location, location.hostname)}${base}${OVERRIDE_ENDPOINT.slice(1)}?${params.toString().replace(/^clear=&/, 'clear&')}`
  }

  function matchesDestination(target: Target, tenantId: string | null): boolean {
    const result = resolveTenant(target.host ?? location.hostname, routing, { header: target.header, path: target.prefix?.slice(1) })
    if (target.kind === 'apex')
      return result.state === 'apex'
    return result.state === 'tenant' && result.tenantId === tenantId && result.resolver === target.kind
  }

  function toWay(target: Target, tenantId: string | null): Way {
    const host = target.host ?? location.hostname
    const opensHome = !target.prefix && maySelectPathTenant(routing, host, target.header, path)
    const to = joinTargetPath(base, target.prefix, opensHome ? '/' : path)
    const key = JSON.stringify([target.kind, target.host, target.prefix ?? null, target.header ?? null])
    let via: WayVia | null = null
    let href: string | null = null
    if (target.header) {
      if (overrideEnabled) {
        via = 'override'
        href = overrideURL(target.host ? { host: target.host, header: target.header } : { header: target.header }, to)
      }
    }
    else if (target.host && (isLocalHost(target.host) || target.host === location.hostname)) {
      via = 'link'
      href = overrideEnabled
        ? `${getOrigin(location, target.host)}${base}${OVERRIDE_ENDPOINT.slice(1)}?clear&to=${encodeURIComponent(to)}`
        : `${getOrigin(location, target.host)}${to}`
    }
    else if (target.host && overrideEnabled) {
      via = 'override'
      href = overrideURL({ host: target.host }, to)
    }
    return { key, kind: target.kind, label: target.label, via, href, opensHome, current: isCurrentWay(target, tenantId) }
  }

  function isCurrentWay(target: Target, tenantId: string | null): boolean {
    if (!current || current.tenantId !== tenantId)
      return false
    if (tenantId === null)
      return current.state === 'apex' && current.host === target.host
    if (current.state !== 'tenant')
      return false
    if (target.header)
      return current.resolver === 'header'
    return current.resolver !== 'header' && current.host === target.host && (current.pathPrefix ?? null) === (target.prefix ?? null)
  }

  function byId(id: string): Target[] {
    const targets: Target[] = []
    if (uses('subdomain') && root && isValidLabel(id))
      targets.push({ kind: 'subdomain', label: `${id}.${root}`, host: `${id}.${root}` })
    if (uses('path') && routing.tenants && root && isValidLabel(id))
      targets.push({ kind: 'path', label: `${root}/${id}`, host: root, prefix: `/${id}` })
    if (uses('customDomain')) {
      for (const entry of data.customDomains) {
        if (entry.tenantId === id)
          targets.push({ kind: 'customDomain', label: entry.host, host: entry.host })
      }
    }
    if (uses('header'))
      targets.push(headerTarget(id))
    return targets
  }

  function headerTarget(id: string): Target {
    // On the apex, so no resolver before `header` finds the host itself.
    return { kind: 'header', label: `${options.tenantHeader}: ${id}`, host: root, header: id }
  }

  function seenTarget(tenant: DevtoolsSeenTenant): Target {
    if (tenant.resolver === 'header')
      return headerTarget(tenant.tenantId)
    if (tenant.pathPrefix)
      return { kind: 'path', label: `${tenant.host}${tenant.pathPrefix}`, host: tenant.host, prefix: tenant.pathPrefix }
    return { kind: 'host', label: tenant.host, host: tenant.host }
  }

  function toRow(id: string | null, source: SwitchRow['source'], targets: Target[]): SwitchRow {
    const ways = new Map<string, Way>()
    for (const target of targets) {
      // Recorded hosts and path aliases may only be known to the server lookup.
      if ((source !== 'seen' || target.kind === 'header') && !matchesDestination(target, id))
        continue
      const way = toWay(target, id)
      if (!ways.has(way.key))
        ways.set(way.key, way)
    }
    const isCurrent = id === null ? current?.state === 'apex' : current?.state === 'tenant' && current.tenantId === id
    return { key: `${source}:${id ?? ''}`, id, source, current: isCurrent, ways: [...ways.values()] }
  }

  const rows: SwitchRow[] = []
  if (options.rootDomains.length) {
    // The one tenants open on first, then the others.
    const roots = root ? [root, ...options.rootDomains.filter(item => item !== root)] : options.rootDomains
    rows.push(toRow(null, 'apex', roots.map(host => ({ kind: 'apex', label: host, host }))))
  }
  const listed = new Set<string>()
  for (const id of data.tenants ?? []) {
    listed.add(id)
    rows.push(toRow(id, 'tenants', byId(id)))
  }
  for (const { tenantId } of data.customDomains) {
    if (listed.has(tenantId))
      continue
    listed.add(tenantId)
    rows.push(toRow(tenantId, 'customDomains', byId(tenantId)))
  }
  const seen = new Map<string, Target[]>()
  for (const tenant of data.seen) {
    if (listed.has(tenant.tenantId))
      continue
    const targets = seen.get(tenant.tenantId) ?? []
    targets.push(seenTarget(tenant))
    seen.set(tenant.tenantId, targets)
  }
  for (const [id, targets] of seen)
    rows.push(toRow(id, 'seen', targets))

  let override: SwitchModel['override'] = null
  if (data.override.current) {
    const { host, header } = data.override.current
    const as = [host && `as ${host}`, header && `with ${options.tenantHeader}: ${header}`].filter(Boolean).join(' ')
    override = {
      text: `This browser resolves ${location.hostname} ${as}, through the development override.`,
      clearHref: overrideURL({ clear: '' }, joinTargetPath(base, current?.state === 'tenant' ? current.pathPrefix : null, path)),
    }
  }

  return { rows, override, path, keepsPath, overrideEnabled, headerResolver: uses('header'), tenantHeader: options.tenantHeader }
}

/** What the free field opens: a URL, or why it cannot. */
export type FreeTarget = { href: string, via: WayVia } | { error: string }

/**
 * The URL that opens a host typed in the free field, with the path of the
 * view, and a value of the tenant header when the `header` resolver is on. A
 * host of this machine opens by its link; any other, and a header value,
 * through the development override on this host.
 */
export function openFreeHost(model: SwitchModel, input: { host: string, header?: string }, data: DevtoolsTenantsResponse, location: AppLocation): FreeTarget {
  const raw = input.host.trim()
  const header = input.header?.trim() ?? ''
  if (!raw && !header)
    return { error: model.headerResolver ? 'Type a host, a header value or both.' : 'Type a host, such as acme.localhost or acme.io.' }
  let host: string | null = null
  if (raw) {
    host = /[/?#@\s]/.test(raw) ? null : normalizeHost(raw)
    if (!host)
      return { error: `"${raw}" is not a host name. Type one without a scheme or path, such as acme.io.` }
  }
  if (header) {
    const override = parseOverride({ header })
    if (typeof override === 'string')
      return { error: override }
  }
  const opensHome = maySelectPathTenant(routingOptions(data), host ?? location.hostname, header, model.path)
  const to = joinTargetPath(data.baseURL, null, opensHome ? '/' : model.path)
  const endpoint = (origin: string) => `${origin}${data.baseURL}${OVERRIDE_ENDPOINT.slice(1)}`
  const reachable = host !== null && (isLocalHost(host) || host === location.hostname)
  if (!header && reachable) {
    const origin = getOrigin(location, host!)
    return { via: 'link', href: model.overrideEnabled ? `${endpoint(origin)}?clear&to=${encodeURIComponent(to)}` : `${origin}${to}` }
  }
  if (!model.overrideEnabled)
    return { error: `${host} is not a host of this machine, and the development override is off: devOverride is false.` }
  const params = new URLSearchParams()
  if (host)
    params.set('host', host)
  if (header)
    params.set('header', header)
  params.set('to', to)
  return { via: 'override', href: `${endpoint(getOrigin(location, location.hostname))}?${params}` }
}

/** Why the view has no data: the dev server did not answer, or runs another version of the module. */
export type TenantsProblem = 'unreachable' | 'version'

/**
 * The endpoint of the Tenants view, which is one level above the tab's own
 * URL, `/__tenancy/devtools/`, below the app's base URL.
 */
export function getTenantsURL(base: string = document.baseURI): string {
  return new URL('../tenants', base).href
}

/** Asks the dev server for the tenants to switch to. */
export async function loadTenants(url: string = getTenantsURL(), fetcher: typeof fetch = fetch): Promise<DevtoolsTenantsResponse | TenantsProblem> {
  try {
    const response = await fetcher(url, { headers: { accept: 'application/json' }, cache: 'no-store' })
    const body = response.ok ? await response.json() as DevtoolsTenantsResponse : null
    if (!body || !Array.isArray(body.seen))
      return 'unreachable'
    if (body.version !== DEVTOOLS_VERSION)
      return 'version'
    return body
  }
  catch {
    return 'unreachable'
  }
}
