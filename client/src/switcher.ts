import { DEVTOOLS_VERSION } from '../../src/runtime/shared/devtools'
import type { DevtoolsSnapshot, DevtoolsTenantsResponse } from '../../src/runtime/shared/devtools'
import { normalizeHost } from '../../src/runtime/shared/host'
import { resolveOptions } from '../../src/runtime/shared/options'
import { resolveTenant } from '../../src/runtime/shared/resolve'
import { OVERRIDE_ENDPOINT } from '../../src/runtime/shared/override'
import type { ResolvedTenancyOptions } from '../../src/runtime/shared/types'

/** Where the app is open: the tab's own location, which is on the same origin. */
export interface AppLocation {
  protocol: string
  hostname: string
  port: string
}

/** How a way opens its tenant: a link to a host of this machine, or the development override on this host. */
export type WayVia = 'link' | 'override'

/** One way to open a tenant, or the apex: a host. */
export interface Way {
  key: string
  kind: 'apex' | 'reserved' | 'subdomain' | 'customDomain' | 'host'
  role?: 'primary' | 'alias'
  /** What it opens, as `acme.localhost`. */
  label: string
  /** How it opens, or `null` when it cannot: the host is not on this machine and the override is off. */
  via: WayVia | null
  /** The URL that opens it, or `null` when it cannot be opened from here. */
  href: string | null
  /** Whether the page is on it now. */
  current: boolean
}

/** A tenant, or the apex, with the ways to open it. */
export interface SwitchRow {
  key: string
  /** The tenant id, or `null` for apex and reserved hosts. */
  id: string | null
  /** Where the tab knows it from. */
  source: 'apex' | 'reserved' | 'tenants' | 'seen'
  /** Whether the page is on it now. */
  current: boolean
  ways: Way[]
}

/** The Tenants view, worked out from the dev server's answer, the app's location and its snapshot. */
export interface SwitchModel {
  rows: SwitchRow[]
  /** A different tenant was last observed on the page's effective host. */
  mismatch: { host: string, pageId: string, seenId: string } | null
  /** The development override of this host, in a sentence with a link that clears it, or `null` without one. */
  override: { text: string, clearHref: string } | null
  /** The page path below the base URL. */
  path: string
  /** Whether the path is that of the page, which the tab has only with a snapshot. */
  keepsPath: boolean
  /** Whether the development override is on. */
  overrideEnabled: boolean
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

/** The route below the app base, which always ends with a slash. */
export function joinTargetPath(base: string, path: string): string {
  return base + path.replace(/^\/+/, '')
}

/** Always navigate the document. Clear any simulation on the destination host. */
function destination(host: string, location: AppLocation, base: string, path: string, enabled: boolean) {
  const local = isLocalHost(host) || host === location.hostname
  const to = joinTargetPath(base, path)
  const origin = getOrigin(location, local ? host : location.hostname)
  if (!enabled)
    return local ? { via: 'link' as const, href: origin + to } : null
  const endpoint = origin + base + OVERRIDE_ENDPOINT.slice(1)
  return local
    ? { via: 'link' as const, href: `${endpoint}?clear&to=${encodeURIComponent(to)}` }
    : { via: 'override' as const, href: `${endpoint}?${new URLSearchParams({ host, to })}` }
}

/** Reuse the host directory with only the public routing options and ids. */
function routingOptions(data: DevtoolsTenantsResponse): ResolvedTenancyOptions {
  return resolveOptions({
    ...data.options,
    tenants: data.tenants ?? undefined,
  })
}

/**
 * Works out the Tenants view. A way to a host on this machine is a link to
 * it, which goes through the override endpoint of that host to clear an
 * override left there, so the host opens as itself. A way to any other host
 * uses the development override on the host
 * the tab is open on, which keeps the browser on its origin.
 */
export function describeSwitcher({ data, location, snapshot }: SwitchInput): SwitchModel {
  const { baseURL: base, options } = data
  const overrideEnabled = data.override.enabled
  const routing = routingOptions(data)
  const current = snapshot?.state?.tenancy
  const keepsPath = Boolean(snapshot?.route)
  const path = snapshot?.route?.path ?? '/'
  const rows: SwitchRow[] = []

  function row(id: string | null, source: SwitchRow['source']): SwitchRow {
    const active = id === null ? current?.state === source : current?.tenantId === id
    const entry = { key: `${source}:${id ?? ''}`, id, source, current: active, ways: [] }
    rows.push(entry)
    return entry
  }

  function add(entry: SwitchRow, host: string, kind: Way['kind'], role?: Way['role']) {
    const target = destination(host, location, base, path, overrideEnabled)
    entry.ways.push({
      key: host, kind, label: host, role,
      via: target?.via ?? null, href: target?.href ?? null,
      current: entry.current && current?.host === host,
    })
  }

  // An exact tenant can own a bare root. Its apex aliases remain independent.
  const apex = options.rootDomains.flatMap(root => [root, ...options.apexSubdomains.map(label => `${label}.${root}`)])
    .filter(host => resolveTenant(host, routing).state === 'apex')
  if (apex.length) {
    const entry = row(null, 'apex')
    for (const host of apex)
      add(entry, host, 'apex')
  }

  // Use the directory's own expansions in declaration order. An opaque ID
  // is never a hostname, and a relative address can have several hosts.
  const configured = new Map<string, SwitchRow>()
  for (const [host, { tenant, address }] of routing.index.byHost) {
    const entry = configured.get(tenant.id) ?? row(tenant.id, 'tenants')
    configured.set(tenant.id, entry)
    const result = resolveTenant(host, routing)
    if (result.state === 'tenant')
      add(entry, host, address.domain ? 'customDomain' : 'subdomain', result.isPrimary ? 'primary' : 'alias')
  }

  if (options.rootDomains.length && options.reservedSubdomains.length) {
    const entry = row(null, 'reserved')
    for (const root of options.rootDomains) {
      for (const label of options.reservedSubdomains)
        add(entry, `${label}.${root}`, 'reserved')
    }
  }

  let mismatch: SwitchModel['mismatch'] = null
  const seen = new Map<string, SwitchRow>()
  for (const { tenantId, host } of data.seen) {
    if (configured.has(tenantId) || resolveTenant(host, routing).state !== 'unknown')
      continue
    if (current?.state === 'tenant' && current.host === host && current.tenantId !== tenantId)
      mismatch = { host, pageId: current.tenantId, seenId: tenantId }
    const entry = seen.get(tenantId) ?? row(tenantId, 'seen')
    seen.set(tenantId, entry)
    add(entry, host, 'host')
  }

  let override: SwitchModel['override'] = null
  if (data.override.current) {
    override = {
      text: `This browser resolves ${location.hostname} as ${data.override.current.host}, through the development override.`,
      clearHref: destination(location.hostname, location, base, path, true)!.href,
    }
  }

  return { rows, mismatch, override, path, keepsPath, overrideEnabled }
}

/** What the free field opens: a URL, or why it cannot. */
export type FreeTarget = { href: string, via: WayVia } | { error: string }

export function openFreeHost(model: SwitchModel, input: { host: string }, data: DevtoolsTenantsResponse, location: AppLocation): FreeTarget {
  const raw = input.host.trim()
  if (!raw)
    return { error: 'Type a host, such as acme.localhost or acme.io.' }
  const host = /[/?#@\s]/.test(raw) ? null : normalizeHost(raw)
  if (!host)
    return { error: `"${raw}" is not a host name. Type one without a scheme or path, such as acme.io.` }
  return destination(host, location, data.baseURL, model.path, model.overrideEnabled)
    ?? { error: `${host} needs the development override. It is off because devOverride is false.` }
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
