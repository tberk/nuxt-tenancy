import { DEVTOOLS_REPORT_KEY, DEVTOOLS_REQUESTS_ENDPOINT, DEVTOOLS_REQUESTS_LIMIT, DEVTOOLS_TENANTS_ENDPOINT } from '../shared/devtools'
import type { DevtoolsOutcome, DevtoolsRequest, DevtoolsScopeReport, DevtoolsScopeSource, DevtoolsSeenTenant } from '../shared/devtools'
import { isInScope, isTenancyScope } from '../shared/scope'
import type { Tenancy } from '../shared/types'
import type { LookedUpTenant, TenantLookupSource } from './lookup'

/**
 * What a resolution tells its recording: each resolver that was asked, in
 * order, and what it answered.
 */
export interface ResolutionTrace {
  step: (resolver: 'directory', tenantId: string | null) => void
  /**
   * Makes a call of the lookup resolver, and notes where its answer came from
   * and how long the request waited for it. `run` gets the function that the
   * lookup reports its source to.
   */
  lookup: (run: (report: (source: TenantLookupSource) => void) => Promise<LookedUpTenant | null>) => Promise<LookedUpTenant | null>
}

/** The recording of one request, which the server middleware fills in as it goes. */
export interface RequestRecording extends ResolutionTrace {
  /** Keeps the request with its resolution. */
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
  pinned?: boolean
  simulatedHost?: string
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
  /** The requests that are kept, newest first, and how many were recorded in all. */
  list: () => { recorderId: string, requests: DevtoolsRequest[], total: number, limit: number }
  /**
   * The latest independent observation of each host in the log.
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
  // The log evicts by completion, but Tenants follows arrival order. Keep
  // the latest arrival number while an older lookup could still finish.
  const observations = new Map<string, { pending: number, arrival: number, latest?: DevtoolsRequest }>()
  let sequence = 0
  let total = 0

  function evict(request: DevtoolsRequest) {
    const target = request.simulatedHost ?? request.host
    if (!target)
      return
    const observation = observations.get(target)
    if (observation?.latest !== request)
      return
    observation.latest = undefined
    if (!observation.pending)
      observations.delete(target)
  }

  function start({ method, path, host, pinned, simulatedHost }: RecordedRequest): RequestRecording {
    const started = elapsed()
    const request: DevtoolsRequest = { id: 0, time: now(), method, path, tenancy: null, host, steps: [], duration: 0, scopes: [], outcome: 'served' }
    const arrival = ++sequence
    const target = pinned ? null : simulatedHost ?? host
    if (target) {
      const observation = observations.get(target) ?? { pending: 0, arrival: 0 }
      observation.pending++
      observations.set(target, observation)
    }
    if (pinned)
      request.pinned = true
    if (simulatedHost)
      request.simulatedHost = simulatedHost

    function keep() {
      request.id = ++total
      request.duration = round(elapsed() - started)
      requests.push(request)
      if (target) {
        const observation = observations.get(target)!
        observation.pending--
        if (arrival > observation.arrival) {
          // A miss or failure supersedes a previous owner too.
          observation.arrival = arrival
          observation.latest = request.tenancy?.state === 'tenant' ? request : undefined
        }
        if (!observation.pending && !observation.latest)
          observations.delete(target)
      }
      if (requests.length > limit)
        evict(requests.shift()!)
    }

    return {
      step(resolver, tenantId) {
        if (tenantId === null)
          request.steps.push({ resolver, result: 'none' })
        else
          request.steps.push({ resolver, result: 'tenant', tenantId })
      },
      async lookup(run) {
        const resolver = 'lookup'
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
            request.steps.push({ resolver, result: 'tenant', tenantId: found.id, lookup: lookup() })
          return found
        }
        catch (error) {
          request.steps.push({ resolver, result: 'failed', lookup: lookup() })
          throw error
        }
      },
      resolved(tenancy) {
        request.tenancy = tenancy
        keep()
      },
      failed() {
        request.outcome = 'error'
        keep()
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
  }

  return {
    isEndpoint: path => path === DEVTOOLS_REQUESTS_ENDPOINT || path === DEVTOOLS_TENANTS_ENDPOINT,
    start,
    list: () => ({ recorderId, requests: requests.toReversed(), total, limit }),
    tenants() {
      const tenants: DevtoolsSeenTenant[] = []
      for (const { latest } of [...observations.values()].sort((a, b) => b.arrival - a.arrival)) {
        const tenancy = latest?.tenancy
        if (tenancy?.state === 'tenant')
          tenants.push({ tenantId: tenancy.tenantId, source: tenancy.source, host: tenancy.host })
      }
      return tenants
    },
  }
}

export default createRecorder()
