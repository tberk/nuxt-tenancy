// @vitest-environment happy-dom
// The view asks the dev server from a page, so the file runs with a DOM.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { getRequestsURL, isOnScreen, REQUESTS_INTERVAL, useRequests } from '../../client/src/poll'
import { describeCache, describeRequest, filterRequests, formatDuration, formatTime, getSetupRows, getStepRows } from '../../client/src/requests'
import type { DevtoolsCacheStats, DevtoolsRequest, DevtoolsRequestsResponse } from '../../src/runtime/shared/devtools'

const RESOLVERS = ['customDomain', 'subdomain', 'lookup']

function request(rest: Partial<DevtoolsRequest> = {}): DevtoolsRequest {
  return {
    id: 1,
    time: new Date(2026, 11, 15, 14, 3, 7).getTime(),
    method: 'GET',
    path: '/dashboard',
    host: 'acme.localhost',
    tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', resolver: 'subdomain', rootDomain: 'localhost', subdomain: 'acme' },
    steps: [{ resolver: 'customDomain', result: 'none' }, { resolver: 'subdomain', result: 'tenant', tenantId: 'acme' }],
    carried: false,
    duration: 0.3,
    scopes: [],
    outcome: 'served',
    ...rest,
  }
}

const unknown = request({
  id: 2,
  path: '/',
  host: 'nope.localhost',
  tenancy: { state: 'unknown', tenantId: null, host: 'nope.localhost', reason: 'no-match' },
  steps: [{ resolver: 'customDomain', result: 'none' }, { resolver: 'subdomain', result: 'none' }, { resolver: 'lookup', result: 'none', lookup: { source: 'resolver', duration: 204.4 } }],
  duration: 204.6,
  outcome: 'unknown-host',
})

const cache: DevtoolsCacheStats = {
  entries: { hosts: 1, unknownHosts: 3 },
  maxEntries: 1000,
  pending: 0,
  maxPending: 1000,
  maxAge: 60,
  unknownMaxAge: 10,
  lookups: { memory: 18, shared: 1, rejected: 0, resolver: 4, failed: 1 },
}

function response(requests: DevtoolsRequest[] = [unknown, request()], rest: Partial<DevtoolsRequestsResponse> = {}): DevtoolsRequestsResponse {
  return { version: 4, recorderId: 'first', requests, total: requests.length, limit: 100, cache, options: { resolvers: ['customDomain', 'subdomain', 'lookup'], rootDomains: ['localhost'], unknownHost: '404' }, ...rest }
}

describe('formatTime and formatDuration', () => {
  it('gives the time of day', () => {
    expect(formatTime(new Date(2026, 11, 15, 4, 3, 7).getTime())).toBe('04:03:07')
  })

  it('gives a duration no more digits than it needs', () => {
    expect(formatDuration(0)).toBe('under 0.1 ms')
    expect(formatDuration(0.3)).toBe('0.3 ms')
    expect(formatDuration(9.9)).toBe('9.9 ms')
    expect(formatDuration(204.4)).toBe('204 ms')
  })
})

describe('describeRequest', () => {
  it('describes a request of a tenant', () => {
    expect(describeRequest(request(), RESOLVERS)).toMatchObject({
      id: 1,
      time: '14:03:07',
      method: 'GET',
      host: 'acme.localhost',
      path: '/dashboard',
      kind: 'tenant',
      state: { tone: 'ok', label: 'Tenant' },
      tenant: { id: 'acme', resolver: 'subdomain' },
      lookup: null,
      outcome: { kind: 'served', tone: 'muted', label: 'Let through' },
      text: 'acme.localhost is the tenant acme, found by the subdomain resolver (a subdomain of a root domain).',
      notes: ['Resolved in 0.3 ms.'],
    })
  })

  it('describes the 404 of an unknown host, with the lookup it waited for', () => {
    const row = describeRequest(unknown, RESOLVERS)
    expect(row).toMatchObject({
      kind: 'unknown',
      state: { tone: 'bad', label: 'Unknown host' },
      tenant: null,
      lookup: 'lookup, 204 ms',
      outcome: { kind: 'unknown-host', tone: 'bad', label: '404 Unknown host' },
      notes: ['Resolved in 205 ms.'],
      // The host got its 404 before the scope of any route was looked at.
      scopeNote: null,
    })
    expect(row.text).toContain('No resolver found a tenant for nope.localhost')
  })

  it('says of a lookup from memory only that it was cached', () => {
    const row = describeRequest(request({ steps: [{ resolver: 'lookup', result: 'tenant', tenantId: 'hooli', lookup: { source: 'memory', duration: 0 } }] }), RESOLVERS)
    expect(row.lookup).toBe('cached lookup')
    expect(describeRequest(request({ steps: [{ resolver: 'lookup', result: 'none', lookup: { source: 'shared', duration: 80 } }] }), RESOLVERS).lookup).toBe('shared lookup, 80 ms')
  })

  it('keeps the elapsed time for a rejected lookup in the expanded details only', () => {
    const row = describeRequest(request({ steps: [{ resolver: 'lookup', result: 'failed', lookup: { source: 'rejected', duration: 3.2 } }] }), RESOLVERS)
    expect(row.lookup).toBe('lookup rejected')
    expect(row.steps[0]!.detail).toContain('Pending lookup limit reached, 3.2 ms')
  })

  it('describes each outcome', () => {
    const label = (outcome: DevtoolsRequest['outcome']) => describeRequest(request({ outcome }), RESOLVERS).outcome
    expect(label('out-of-scope')).toEqual({ kind: 'out-of-scope', tone: 'bad', label: '404 Out of scope' })
    expect(label('redirect')).toEqual({ kind: 'redirect', tone: 'warn', label: 'Redirect to primary host' })
    expect(label('error')).toEqual({ kind: 'error', tone: 'bad', label: '500 Resolution failed' })
    expect(describeRequest(request({ outcome: 'redirect' }), RESOLVERS).notes.at(-1)).toContain('redirectToPrimaryHost')
  })

  it('describes a resolution that failed', () => {
    const row = describeRequest(request({ tenancy: null, host: 'broken.test', steps: [{ resolver: 'lookup', result: 'failed', lookup: { source: 'resolver', duration: 100 } }], outcome: 'error' }), RESOLVERS)
    expect(row).toMatchObject({ kind: 'failed', state: { tone: 'bad', label: 'Failed' }, tenant: null, host: 'broken.test', scopeNote: null })
    expect(row.text).toContain('Tenant resolution failed')
    expect(row.steps.find(step => step.resolver === 'lookup')).toEqual({ resolver: 'lookup', tone: 'bad', result: 'Failed', detail: 'Called the resolver, 100 ms. The terminal of nuxt dev has the error.' })
  })

  it('names the override and both hosts', () => {
    const row = describeRequest(request({ host: 'localhost', tenancy: { state: 'tenant', tenantId: 'umbrella', host: 'umbrella.test', resolver: 'lookup', overridden: { host: 'localhost' } } }), RESOLVERS)
    expect(row.host).toBe('localhost')
    expect(row.overriddenAs).toBe('umbrella.test')
    expect(describeRequest(request(), RESOLVERS).overriddenAs).toBeNull()
    expect(row.notes[0]).toBe('Development override: the request was made to localhost and resolved as umbrella.test.')
    expect(row.search).toContain('umbrella.test')
  })

  it('explains a request the server made to itself', () => {
    const row = describeRequest(request({ carried: true, steps: [] }), RESOLVERS)
    expect(row.steps).toEqual([])
    expect(row.notes).toEqual(['The server made this request to itself while it handled another, and gave it that request\'s tenant, so no resolver was asked.'])
  })

  it('lists the scopes that were set, and says so when none was', () => {
    const scoped = describeRequest(request({ scopes: [{ source: 'rule', scope: 'tenant', valid: true, inScope: true }, { source: 'page', scope: 'apex', valid: true, inScope: false }], outcome: 'out-of-scope' }), RESOLVERS)
    expect(scoped.scopes).toMatchObject([
      { source: 'rule', label: 'Route rule', scope: 'tenant', tone: 'ok', result: 'Includes this host' },
      { source: 'page', label: 'Page meta', scope: 'apex', tone: 'bad', result: 'Excludes this host' },
    ])
    expect(describeRequest(request(), RESOLVERS)).toMatchObject({ scopes: [], scopeNote: 'No route rule scopes this path, and no page with a scope was rendered for it.' })
  })

  it('shows a malformed host as none', () => {
    const row = describeRequest(request({ host: null, tenancy: { state: 'unknown', tenantId: null, host: null, reason: 'malformed-host' }, steps: [] }), RESOLVERS)
    expect(row.host).toBeNull()
    expect(row.steps.map(step => step.result)).toEqual(['Not asked', 'Not asked', 'Not asked'])
  })
})

describe('getStepRows', () => {
  it('marks resolvers after a lookup miss as unreachable', () => {
    expect(getStepRows(unknown, [...RESOLVERS, 'header']).at(-1)).toMatchObject({ resolver: 'header', result: 'Not reached' })
  })

  it('lists the resolvers that were asked, then those the resolution never reached', () => {
    expect(getStepRows(request(), RESOLVERS)).toEqual([
      { resolver: 'customDomain', tone: 'muted', result: 'No tenant', detail: null },
      { resolver: 'subdomain', tone: 'ok', result: 'Found acme', detail: null },
      { resolver: 'lookup', tone: 'muted', result: 'Not reached', detail: null },
    ])
  })

  it('says why a resolver was not asked, and how a lookup was answered', () => {
    expect(getStepRows(request({ steps: [{ resolver: 'lookup', result: 'skipped' }, { resolver: 'path', result: 'skipped' }] }), ['lookup', 'path'])).toEqual([
      { resolver: 'lookup', tone: 'muted', result: 'Not asked', detail: 'Skipped for configured addresses, roots, apex aliases and reserved hosts' },
      { resolver: 'path', tone: 'muted', result: 'Not asked', detail: 'Only asked about a first path segment on the apex' },
    ])
    expect(getStepRows(unknown, RESOLVERS).at(-1)).toEqual({ resolver: 'lookup', tone: 'muted', result: 'No tenant', detail: 'Called the resolver, 204 ms' })
  })
})

describe('filterRequests', () => {
  const rows = [unknown, request()].map(item => describeRequest(item, RESOLVERS))

  it('keeps every request without a filter', () => {
    expect(filterRequests(rows, '  ')).toHaveLength(2)
  })

  it('matches the host, the path, the tenant, the state and the outcome, whatever the case', () => {
    expect(filterRequests(rows, 'NOPE').map(row => row.id)).toEqual([2])
    expect(filterRequests(rows, '/dashboard').map(row => row.id)).toEqual([1])
    expect(filterRequests(rows, 'acme subdomain').map(row => row.id)).toEqual([1])
    expect(filterRequests(rows, '404').map(row => row.id)).toEqual([2])
    expect(filterRequests(rows, 'unknown host').map(row => row.id)).toEqual([2])
    expect(filterRequests(rows, 'acme 404')).toEqual([])
  })

  it('hides the requests from before the list was cleared', () => {
    expect(filterRequests(rows, '', 1).map(row => row.id)).toEqual([2])
    expect(filterRequests(rows, '', 2)).toEqual([])
  })
})

describe('getSetupRows', () => {
  it('lists the root domains and what an unknown host gets', () => {
    expect(getSetupRows({ resolvers: [], rootDomains: ['example.com', 'localhost'], unknownHost: '404' })).toEqual([
      { key: 'rootDomains', label: 'Root domains', value: 'example.com, localhost' },
      { key: 'unknownHost', label: 'Unknown hosts', value: 'Answered with a 404' },
    ])
    expect(getSetupRows({ resolvers: [], rootDomains: [], unknownHost: 'continue' }).map(row => row.value)).toEqual([null, 'Let through with no tenant (\'continue\')'])
  })
})

describe('describeCache', () => {
  const values = (stats: DevtoolsCacheStats) => Object.fromEntries(describeCache(stats).rows.map(row => [row.key, row.value]))

  it('says how many lookups the cache answered', () => {
    expect(describeCache(cache).text).toBe('19 of 24 lookups reused an answer or joined a pending call.')
    expect(values(cache)).toEqual({
      found: '1 host',
      unknown: '3 hosts',
      limits: 'Up to 1000 of each, for 60 s with a tenant and 10 s without',
      pending: '0 of 1000',
      memory: '18',
      shared: '1',
      rejected: '0',
      resolver: '4',
      failed: '1',
    })
  })

  it('says so before the first lookup, and with the cache off', () => {
    const idle = { ...cache, lookups: { memory: 0, shared: 0, rejected: 0, resolver: 0, failed: 0 } }
    expect(describeCache(idle).text).toBe('The lookup resolver has not been asked yet.')
    expect(describeCache({ ...idle, pending: 1 }).text).toBe('0 of 1 lookup reused an answer or joined a pending call.')
    expect(describeCache({ ...cache, pending: 2, lookups: { ...cache.lookups, rejected: 1 } }).text).toContain('19 of 27 lookups')
    const off = describeCache({ ...cache, maxEntries: 0, lookups: { memory: 0, shared: 0, rejected: 0, resolver: 1, failed: 0 } })
    expect(off.text).toContain('The cache is off. Each lookup calls the resolver independently.')
    expect(off.rows.find(row => row.key === 'limits')!.value).toBe('Nothing: the cache is off')
  })
})

describe('getRequestsURL', () => {
  it('is next to the tab, below the base URL of the app', () => {
    expect(getRequestsURL('http://acme.localhost:3000/__tenancy/devtools/')).toBe('http://acme.localhost:3000/__tenancy/requests')
    expect(getRequestsURL('http://localhost:3000/app/__tenancy/devtools/')).toBe('http://localhost:3000/app/__tenancy/requests')
  })
})

describe('isOnScreen', () => {
  afterEach(() => vi.restoreAllMocks())

  it('is true for a page of its own that is visible', () => {
    expect(isOnScreen()).toBe(true)
  })

  it('is false while the browser tab is hidden', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    expect(isOnScreen()).toBe(false)
  })

  it('is false while DevTools shows the frame of another tab', () => {
    // Stands in for the frame of the tab, in the page of the app.
    const frame = document.createElement('div')
    document.body.append(frame)
    expect(isOnScreen(() => frame)).toBe(true)
    frame.style.pointerEvents = 'none'
    frame.style.opacity = '0.001'
    expect(isOnScreen(() => frame)).toBe(false)
    frame.remove()
  })

  it('is true when the frame cannot be read, as on another origin', () => {
    expect(isOnScreen(() => {
      throw new DOMException('Blocked a frame with origin', 'SecurityError')
    })).toBe(true)
  })
})

describe('useRequests', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  /** A dev server that answers with what the test gives it, and counts. */
  function server(initial: unknown = response(), status = 200) {
    const state = { body: initial, status, calls: 0, fail: false }
    const fetch = vi.fn(async () => {
      state.calls++
      if (state.fail)
        throw new TypeError('Failed to fetch')
      return new Response(JSON.stringify(state.body), { status: state.status })
    }) as unknown as typeof globalThis.fetch
    return { state, fetch }
  }

  function connect(fetch: typeof globalThis.fetch, onScreen = () => true) {
    const scope = effectScope()
    const connection = scope.run(() => useRequests({ url: 'http://localhost/__tenancy/requests', fetch, onScreen }))!
    return { ...connection, scope }
  }

  it('asks the dev server at once, with its URL', async () => {
    const { fetch, state } = server()
    const { data, problem, updatedAt, scope } = connect(fetch)
    expect(data.value).toBeNull()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledWith('http://localhost/__tenancy/requests', expect.objectContaining({ cache: 'no-store' }))
    expect(data.value?.requests).toHaveLength(2)
    expect(problem.value).toBeNull()
    expect(updatedAt.value).not.toBeNull()
    expect(state.calls).toBe(1)
    scope.stop()
  })

  it('asks again at the interval, and takes the new answer', async () => {
    const { fetch, state } = server()
    const { data, scope } = connect(fetch)
    await vi.advanceTimersByTimeAsync(0)
    state.body = response([request({ id: 3, path: '/new' }), unknown, request()])
    await vi.advanceTimersByTimeAsync(REQUESTS_INTERVAL)
    expect(state.calls).toBe(2)
    expect(data.value?.requests[0]?.path).toBe('/new')
    await vi.advanceTimersByTimeAsync(REQUESTS_INTERVAL * 3)
    expect(state.calls).toBe(5)
    scope.stop()
  })

  it.each(['answer', 'failure'])('ignores a late %s from a poll after a refresh', async (result) => {
    const { fetch } = server()
    const { data, problem, refresh, scope } = connect(fetch)
    await vi.advanceTimersByTimeAsync(0)
    let finish!: () => void
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>((resolve, reject) => {
      finish = () => {
        if (result === 'failure')
          reject(new TypeError('Failed to fetch'))
        else
          resolve(Response.json(response([])))
      }
    }))
    await vi.advanceTimersByTimeAsync(REQUESTS_INTERVAL)
    await refresh()
    const refreshed = data.value
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(data.value).toBe(refreshed)
    expect(problem.value).toBeNull()
    scope.stop()
  })

  it('does not ask while it is paused, unless told to', async () => {
    const { fetch, state } = server()
    const { paused, refresh, scope } = connect(fetch)
    await vi.advanceTimersByTimeAsync(0)
    paused.value = true
    await vi.advanceTimersByTimeAsync(REQUESTS_INTERVAL * 3)
    expect(state.calls).toBe(1)
    await refresh()
    expect(state.calls).toBe(2)
    paused.value = false
    await vi.advanceTimersByTimeAsync(REQUESTS_INTERVAL)
    expect(state.calls).toBe(3)
    scope.stop()
  })

  it('does not ask while the tab is off screen', async () => {
    const { fetch, state } = server()
    let visible = true
    const { scope } = connect(fetch, () => visible)
    await vi.advanceTimersByTimeAsync(0)
    visible = false
    await vi.advanceTimersByTimeAsync(REQUESTS_INTERVAL * 3)
    expect(state.calls).toBe(1)
    visible = true
    await vi.advanceTimersByTimeAsync(REQUESTS_INTERVAL)
    expect(state.calls).toBe(2)
    scope.stop()
  })

  it('reports a dev server that does not answer, keeps what it had, and recovers', async () => {
    const { fetch, state } = server()
    const { data, problem, scope } = connect(fetch)
    await vi.advanceTimersByTimeAsync(0)
    state.fail = true
    await vi.advanceTimersByTimeAsync(REQUESTS_INTERVAL)
    expect(problem.value).toBe('unreachable')
    expect(data.value?.requests).toHaveLength(2)
    state.fail = false
    await vi.advanceTimersByTimeAsync(REQUESTS_INTERVAL)
    expect(problem.value).toBeNull()
    scope.stop()
  })

  it('reports an endpoint that is not there, and an answer that is not the log', async () => {
    const missing = connect(server({}, 404).fetch)
    await vi.advanceTimersByTimeAsync(0)
    expect(missing.problem.value).toBe('unreachable')
    expect(missing.data.value).toBeNull()
    missing.scope.stop()

    const page = connect(server({ tenant: null }).fetch)
    await vi.advanceTimersByTimeAsync(0)
    expect(page.problem.value).toBe('unreachable')
    page.scope.stop()
  })

  it('reports another version of the module', async () => {
    const { problem, data, scope } = connect(server(response([], { version: 0 as never })).fetch)
    await vi.advanceTimersByTimeAsync(0)
    expect(problem.value).toBe('version')
    expect(data.value).toBeNull()
    scope.stop()
  })

  it('stops asking when the view is gone', async () => {
    const { fetch, state } = server()
    const { scope } = connect(fetch)
    await vi.advanceTimersByTimeAsync(0)
    scope.stop()
    await vi.advanceTimersByTimeAsync(REQUESTS_INTERVAL * 3)
    expect(state.calls).toBe(1)
  })
})
