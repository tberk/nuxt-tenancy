import type { DevtoolsCacheStats, DevtoolsLookupSource, DevtoolsRequest, DevtoolsRequestsResponse, DevtoolsResolverStep } from '../../src/runtime/shared/devtools'
import { describeState, toScopeRow } from './inspect'
import type { Row, ScopeRow, Tone } from './inspect'

/** A word or two with a tone, for a badge. */
export interface Label {
  tone: Tone
  label: string
}

/** One directory decision or lookup. */
export interface StepRow {
  resolver: string
  tone: Tone
  /** What it answered, in a word or two. */
  result: string
  /** Where a lookup's answer came from and how long it took. */
  detail: string | null
}

/** A request of the dev server, as the Requests view shows it. */
export interface RequestRow {
  id: number
  /** The time of day it arrived, as `14:03:07`. */
  time: string
  /** The same moment in full, for a tooltip. */
  timestamp: string
  method: string
  /** The host the request was made to, or `null` for a malformed one. */
  host: string | null
  path: string
  /** The host the request resolved as under the development override, or `null` without one. */
  overriddenAs: string | null
  /** How the host resolved: the kind for styling, and a badge. */
  kind: string
  state: Label
  /** The tenant and its source, or `null` without a tenant. */
  tenant: { id: string, source: string } | null
  /** The call of the lookup resolver in a few words, or `null` when the resolver was not asked. */
  lookup: string | null
  outcome: Label & { kind: DevtoolsRequest['outcome'] }
  /** The resolution in a sentence, as the inspector words it. */
  text: string
  /** What else there is to say: the override, a request from inside the server, the duration. */
  notes: string[]
  steps: StepRow[]
  scopes: ScopeRow[]
  /** What to say of a request without a scope, or `null` when its scope was never checked. */
  scopeNote: string | null
  /** What the filter matches, in lowercase. */
  search: string
}

const OUTCOMES: Record<DevtoolsRequest['outcome'], Label> = {
  'served': { tone: 'muted', label: 'Let through' },
  'unknown-host': { tone: 'bad', label: '404 Unknown host' },
  'out-of-scope': { tone: 'bad', label: '404 Out of scope' },
  'error': { tone: 'bad', label: '500 Resolution failed' },
}

const SOURCES: Record<DevtoolsLookupSource, string> = {
  memory: 'From the in-memory cache',
  shared: 'Shared the call of a concurrent request',
  rejected: 'Pending lookup limit reached',
  resolver: 'Called the resolver',
}

/** Only show a wait time in the request line for a new or shared resolver call. */
function lookupSummary({ source, duration }: NonNullable<DevtoolsResolverStep['lookup']>): string {
  if (source === 'memory')
    return 'cached lookup'
  if (source === 'rejected')
    return 'lookup rejected'
  return `${source === 'shared' ? 'shared lookup' : 'lookup'}, ${formatDuration(duration)}`
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** The time of day, in the time zone of the browser, as `14:03:07`. */
export function formatTime(time: number): string {
  const date = new Date(time)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** A duration as text: `204 ms`, `0.3 ms`, `under 0.1 ms`. */
export function formatDuration(duration: number): string {
  if (duration < 0.1)
    return 'under 0.1 ms'
  return `${duration >= 10 ? Math.round(duration) : duration} ms`
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function describeLookup(step: DevtoolsResolverStep): string | null {
  return step.lookup ? `${SOURCES[step.lookup.source] ?? step.lookup.source}, ${formatDuration(step.lookup.duration)}` : null
}

function toStepRow(step: DevtoolsResolverStep): StepRow {
  const detail = describeLookup(step)
  if (step.result === 'tenant')
    return { resolver: step.resolver, tone: 'ok', result: `Found ${step.tenantId}`, detail }
  if (step.result === 'failed')
    return { resolver: step.resolver, tone: 'bad', result: 'Failed', detail: detail ? `${detail}. The terminal of nuxt dev has the error.` : 'The terminal of nuxt dev has the error.' }
  return { resolver: step.resolver, tone: 'muted', result: 'No tenant', detail }
}

export function getStepRows(request: DevtoolsRequest): StepRow[] {
  return request.steps.map(toStepRow)
}

/** A request as the view shows it: a line, and what opens below it. */
export function describeRequest(request: DevtoolsRequest): RequestRow {
  const { tenancy } = request
  const summary = tenancy
    ? describeState({ bootstrap: 'resolved', state: { tenant: null, tenancy }, route: null, error: null })
    : { kind: 'failed', tone: 'bad' as const, label: 'Failed', text: 'Tenant resolution failed and the request got a 500. The terminal of nuxt dev has the error.' }
  const tenant = tenancy?.state === 'tenant' ? { id: tenancy.tenantId, source: tenancy.source } : null
  const called = request.steps.find(step => step.lookup)

  const notes: string[] = []
  const overriddenAs = request.simulatedHost ?? (tenancy?.overridden ? tenancy.host : null)
  if (overriddenAs)
    notes.push(`The request to ${request.host} simulated ${overriddenAs}.`)
  if (request.pinned)
    notes.push('tenantFetch reused the caller’s snapshot without another lookup.')
  else
    notes.push(`Resolved in ${formatDuration(request.duration)}.`)

  const outcome = { kind: request.outcome, ...(OUTCOMES[request.outcome] ?? { tone: 'muted' as const, label: request.outcome }) }
  return {
    id: request.id,
    time: formatTime(request.time),
    timestamp: new Date(request.time).toISOString(),
    method: request.method,
    host: request.host,
    path: request.path,
    overriddenAs,
    kind: summary.kind,
    state: { tone: summary.tone, label: summary.label },
    tenant,
    lookup: request.pinned ? 'tenantFetch' : called?.lookup ? lookupSummary(called.lookup) : null,
    outcome,
    text: summary.text,
    notes,
    steps: getStepRows(request),
    scopes: request.scopes.map(scope => toScopeRow(scope.source, scope)),
    // The module answers these before the scope of a route is looked at.
    scopeNote: request.outcome === 'unknown-host' || request.outcome === 'error'
      ? null
      : 'No route rule scopes this path, and no page with a scope was rendered for it.',
    search: [request.method, request.host, request.path, overriddenAs, request.pinned && 'tenantFetch', tenancy?.host, tenancy?.tenantId, tenant?.source, summary.label, outcome.label].filter(Boolean).join(' ').toLowerCase(),
  }
}

/**
 * The requests to show, newest first: those after the one the list was
 * cleared at, which match every word of the filter in their method, host,
 * path, tenant, source, state or outcome.
 */
export function filterRequests(rows: RequestRow[], filter: string, clearedAt = 0): RequestRow[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter(row => row.id > clearedAt && words.every(word => row.search.includes(word)))
}

/** The part of the options that decides how a host resolves, line by line. */
export function getSetupRows(options: DevtoolsRequestsResponse['options']): Row[] {
  return [
    { key: 'rootDomains', label: 'Root domains', value: options.rootDomains.length ? options.rootDomains.join(', ') : null },
    { key: 'unknownHost', label: 'Unknown hosts', value: options.unknownHost === 'continue' ? 'Let through with no tenant (\'continue\')' : 'Answered with a 404' },
  ]
}

/** The lookup resolver's cache: what it keeps, and where its answers came from. */
export interface CacheSummary {
  /** How much of the lookups the cache answered, in a sentence. */
  text: string
  rows: Row[]
}

/** The numbers of the lookup resolver's cache, line by line. */
export function describeCache(cache: DevtoolsCacheStats): CacheSummary {
  const { entries, lookups } = cache
  const answered = lookups.memory + lookups.shared
  const all = answered + lookups.resolver + lookups.failed + lookups.rejected + cache.pending
  const off = cache.maxEntries <= 0
  let text: string
  if (!all)
    text = 'The lookup resolver has not been asked yet.'
  else if (off)
    text = 'The cache is off. Each lookup calls the resolver independently.'
  else
    text = `${answered} of ${plural(all, 'lookup')} reused an answer or joined a pending call.`
  return {
    text,
    rows: [
      { key: 'found', label: 'With a tenant', value: plural(entries.hosts, 'host') },
      { key: 'unknown', label: 'Without a tenant', value: plural(entries.unknownHosts, 'host') },
      { key: 'limits', label: 'Kept', value: off ? 'Nothing: the cache is off' : `Up to ${cache.maxEntries} of each, for ${cache.maxAge} s with a tenant and ${cache.unknownMaxAge} s without` },
      { key: 'pending', label: 'Pending calls', value: off ? String(cache.pending) : `${cache.pending} of ${cache.maxPending}` },
      { key: 'memory', label: 'From memory', value: String(lookups.memory) },
      { key: 'shared', label: 'Shared calls', value: String(lookups.shared) },
      { key: 'rejected', label: 'Rejected at capacity', value: String(lookups.rejected) },
      { key: 'resolver', label: 'Successful calls', value: String(lookups.resolver) },
      { key: 'failed', label: 'Failed calls', value: String(lookups.failed) },
    ],
  }
}
