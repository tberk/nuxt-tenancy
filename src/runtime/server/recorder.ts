import { DEVTOOLS_REPORT_KEY, DEVTOOLS_REQUESTS_ENDPOINT, DEVTOOLS_REQUESTS_LIMIT, DEVTOOLS_TENANTS_ENDPOINT } from '../shared/devtools'
import type { DevtoolsOutcome, DevtoolsRequest, DevtoolsScopeReport, DevtoolsScopeSource, DevtoolsSeenTenant } from '../shared/devtools'
import { isInScope, isTenancyScope } from '../shared/scope'
import type { Tenancy, TenantResolverName } from '../shared/types'
import type { LookedUpTenant, TenantLookupSource } from './lookup'

/**
 * What a resolution tells its recording: each resolver that was asked, in
 * order, and what it answered.
 */
export interface ResolutionTrace {
  /**
   * A resolver that answers without waiting: the tenant id it found, `null`
   * when it found none, or `undefined` when it was not asked.
   */
  step: (resolver: TenantResolverName, tenantId?: string | null) => void
  /**
   * Makes a call of the lookup resolver, and notes where its answer came from
   * and how long the request waited for it. `run` gets the function that the
   * lookup reports its source to.
   */
  lookup: (resolver: TenantResolverName, run: (report: (source: TenantLookupSource) => void) => Promise<LookedUpTenant | null>) => Promise<LookedUpTenant | null>
}

/** The recording of one request, which the server middleware fills in as it goes. */
export interface RequestRecording extends ResolutionTrace {
  /**
   * Keeps the request with its resolution. A request of a tenant in the path
   * is handled a second time without its prefix, which goes on with this
   * recording: see `carried()` of the recorder.
   */
  resolved: (tenancy: Tenancy) => void
  /** Keeps the request as one whose resolution failed. */
  failed: () => void
  /** The scope that the route rules of the path set, if any, checked against the resolution. */
  rule: (scope: unknown, tenancy: Tenancy) => void
  /** What the module did with the request, when it did not let it through. */
  outcome: (outcome: Exclude<DevtoolsOutcome, 'served'>) => void
  /**
   * Leaves a function on the context of the request, which the app calls
   * with the scopes of the route it renders.
   */
  attach: (context: object) => void
}

/** What is known of a request when it arrives. */
export interface RecordedRequest {
  method: string
  /** The pathname, below the app's base URL. Never the query string. */
  path: string
  /** The host the request was made to, normalised, or `null` for a malformed one. */
  host: string | null
}

/**
 * The recording of the dev server's recent resolutions, for the Requests view
 * of the Tenancy tab of Nuxt DevTools. The module builds this file into the
 * server in `nuxt dev` with DevTools v4 only, so no other build holds any of
 * it or records anything.
 */
export interface Recorder {
  /** Whether a path below the app's base URL is an endpoint of the tab: of its Requests or its Tenants view. */
  isEndpoint: (path: string) => boolean
  /** Starts the recording of a request that is about to be resolved. */
  start: (request: RecordedRequest) => RequestRecording
  /**
   * The recording of a request that came from inside the server with its
   * tenant: the one of the request it was dispatched from, the first time, or
   * a new one for a request the server fetched from itself.
   */
  carried: (tenancy: Tenancy, request: RecordedRequest) => RequestRecording
  /** The requests that are kept, newest first, and how many were recorded in all. */
  list: () => { recorderId: string, requests: DevtoolsRequest[], total: number, limit: number }
  /**
   * The tenants of the requests that are kept, newest first, each once by
   * its id, resolver, host and path prefix.
   */
  tenants: () => DevtoolsSeenTenant[]
}

export interface RecorderOptions {
  /** How many requests are kept. */
  limit?: number
  /** The wall clock, in milliseconds since the epoch. For tests. */
  now?: () => number
  /** A clock for durations, in milliseconds. For tests. */
  elapsed?: () => number
}

/** A duration in milliseconds, to a tenth. */
function round(duration: number): number {
  return Math.round(duration * 10) / 10
}

/** Any value as text: a route rule can hold what is not a scope. */
function toScopeText(scope: unknown): string {
  if (typeof scope === 'string')
    return scope
  try {
    return JSON.stringify(scope) ?? String(scope)
  }
  catch {
    return String(scope)
  }
}

export function createRecorder(options: RecorderOptions = {}): Recorder {
  const recorderId = crypto.randomUUID()
  const limit = options.limit ?? DEVTOOLS_REQUESTS_LIMIT
  const now = options.now ?? Date.now
  const elapsed = options.elapsed ?? (() => performance.now())
  // Oldest first. A request stays the same object once it is kept, so what
  // the app reports while it renders the page still lands on it.
  const requests: DevtoolsRequest[] = []
  let total = 0
  // The recordings of requests that are dispatched again without the prefix
  // of their tenant, by the resolution they carry there, which is an object
  // of that one request.
  const dispatched = new WeakMap<Tenancy, RequestRecording>()

  function keep(request: DevtoolsRequest): void {
    request.id = ++total
    requests.push(request)
    if (requests.length > limit)
      requests.splice(0, requests.length - limit)
  }

  function record({ method, path, host }: RecordedRequest, carried: boolean): { request: DevtoolsRequest, recording: RequestRecording } {
    const started = elapsed()
    const request: DevtoolsRequest = { id: 0, time: now(), method, path, tenancy: null, host, steps: [], carried, duration: 0, scopes: [], outcome: 'served' }

    const recording: RequestRecording = {
      step(resolver, tenantId) {
        if (tenantId === undefined)
          request.steps.push({ resolver, result: 'skipped' })
        else if (tenantId === null)
          request.steps.push({ resolver, result: 'none' })
        else
          request.steps.push({ resolver, result: 'tenant', tenantId })
      },
      async lookup(resolver, run) {
        const asked = elapsed()
        // A call that fails before the lookup says so made a call of its own.
        let source: TenantLookupSource = 'resolver'
        const lookup = () => ({ source, duration: round(elapsed() - asked) })
        try {
          const found = await run((value) => {
            source = value
          })
          if (found === null)
            request.steps.push({ resolver, result: 'none', lookup: lookup() })
          else
            request.steps.push({ resolver, result: 'tenant', tenantId: typeof found === 'string' ? found : found.id, lookup: lookup() })
          return found
        }
        catch (error) {
          request.steps.push({ resolver, result: 'failed', lookup: lookup() })
          throw error
        }
      },
      resolved(tenancy) {
        request.tenancy = tenancy
        request.duration = round(elapsed() - started)
        if (tenancy.state === 'tenant' && tenancy.pathPrefix)
          dispatched.set(tenancy, recording)
        keep(request)
      },
      failed() {
        request.duration = round(elapsed() - started)
        request.outcome = 'error'
        keep(request)
      },
      rule(scope, tenancy) {
        if (scope === undefined || scope === null)
          return
        const inScope = isInScope(scope, tenancy)
        setScope({ source: 'rule', scope: toScopeText(scope), valid: isTenancyScope(scope), inScope })
        if (!inScope)
          request.outcome = 'out-of-scope'
      },
      outcome(outcome) {
        request.outcome = outcome
      },
      attach(context) {
        const report: DevtoolsScopeReport = (scopes) => {
          // The route rules are the server's to check, which it has done by
          // now. The app adds what only it knows: the scope of the page.
          for (const scope of scopes) {
            if (scope.source === 'rule')
              continue
            setScope({ source: scope.source, scope: String(scope.scope), valid: scope.valid === true, inScope: scope.inScope === null ? null : scope.inScope === true })
            if (scope.inScope === false && request.outcome === 'served')
              request.outcome = 'out-of-scope'
          }
        }
        // Not enumerable: the context of a request is sometimes copied.
        Object.defineProperty(context, DEVTOOLS_REPORT_KEY, { value: report, configurable: true, writable: true })
      },
    }

    function setScope(scope: DevtoolsScopeSource): void {
      const index = request.scopes.findIndex(item => item.source === scope.source)
      if (index === -1)
        request.scopes.push(scope)
      else
        request.scopes[index] = scope
    }

    return { request, recording }
  }

  return {
    isEndpoint: path => path === DEVTOOLS_REQUESTS_ENDPOINT || path === DEVTOOLS_TENANTS_ENDPOINT,
    start: request => record(request, false).recording,
    carried(tenancy, request) {
      const known = dispatched.get(tenancy)
      if (known) {
        // Only the dispatched request itself. What the page then fetches
        // from the server carries the same resolution.
        dispatched.delete(tenancy)
        return known
      }
      const { request: entry, recording } = record(request, true)
      entry.tenancy = tenancy
      keep(entry)
      return recording
    },
    list: () => ({ recorderId, requests: requests.toReversed(), total, limit }),
    tenants() {
      const seen = new Map<string, DevtoolsSeenTenant>()
      for (let index = requests.length - 1; index >= 0; index--) {
        const tenancy = requests[index]!.tenancy
        if (tenancy?.state !== 'tenant' || !tenancy.host)
          continue
        const tenant: DevtoolsSeenTenant = { tenantId: tenancy.tenantId, resolver: tenancy.resolver, host: tenancy.host, pathPrefix: tenancy.pathPrefix ?? null }
        const key = JSON.stringify([tenant.tenantId, tenant.resolver, tenant.host, tenant.pathPrefix])
        if (!seen.has(key))
          seen.set(key, tenant)
      }
      return [...seen.values()]
    },
  }
}

export default createRecorder()
