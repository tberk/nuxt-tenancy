import { describe, expect, it } from 'vitest'
import { createRecorder } from '../../src/runtime/server/recorder'
import { DEVTOOLS_REPORT_KEY, DEVTOOLS_REQUESTS_LIMIT } from '../../src/runtime/shared/devtools'
import type { DevtoolsScopeReport } from '../../src/runtime/shared/devtools'
import type { Tenancy } from '../../src/runtime/shared/types'

const acme = (): Tenancy => ({ state: 'tenant', tenantId: 'acme', host: 'acme.localhost', source: 'static', address: { subdomain: 'acme' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'acme' })
const apex = (): Tenancy => ({ state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' })
const unknown = (): Tenancy => ({ state: 'unknown', tenantId: null, host: 'nope.localhost', reason: 'no-match' })

/** A recorder with clocks that the test moves. */
function setup(limit?: number) {
  const clock = { now: 1000, elapsed: 0 }
  const recorder = createRecorder({ limit, now: () => clock.now, elapsed: () => clock.elapsed })
  return { recorder, clock }
}

const request = (path = '/', host: string | null = 'acme.localhost') => ({ method: 'GET', path, host })

describe('the recorder of the Requests view', () => {
  it('keeps the same ID until the recorder restarts', () => {
    const { recorder } = setup()
    const { recorderId } = recorder.list()
    recorder.start(request()).resolved(acme())
    expect(recorder.list().recorderId).toBe(recorderId)
    expect(setup().recorder.list().recorderId).not.toBe(recorderId)
  })

  it('knows the endpoints of the tab', () => {
    const { recorder } = setup()
    expect(recorder.isEndpoint('/__tenancy/requests')).toBe(true)
    expect(recorder.isEndpoint('/__tenancy/tenants')).toBe(true)
    expect(recorder.isEndpoint('/__tenancy/tenants/more')).toBe(false)
    expect(recorder.isEndpoint('/__tenancy')).toBe(false)
    expect(recorder.isEndpoint('/__tenancy/requests/more')).toBe(false)
  })

  it('keeps nothing of a request until it is resolved', () => {
    const { recorder } = setup()
    recorder.start(request())
    expect(recorder.list()).toEqual({ recorderId: expect.any(String), requests: [], total: 0, limit: DEVTOOLS_REQUESTS_LIMIT })
  })

  it('records a request with its resolution, its resolvers and how long it took', () => {
    const { recorder, clock } = setup()
    const recording = recorder.start(request('/dashboard'))
    recording.step('directory', 'acme')
    clock.elapsed = 0.34
    recording.resolved(acme())
    expect(recorder.list().requests).toEqual([{
      id: 1,
      time: 1000,
      method: 'GET',
      path: '/dashboard',
      host: 'acme.localhost',
      tenancy: acme(),
      steps: [{ resolver: 'directory', result: 'tenant', tenantId: 'acme' }],
      duration: 0.3,
      scopes: [],
      outcome: 'served',
    }])
  })

  it('times a lookup and notes where its answer came from', async () => {
    const { recorder, clock } = setup()
    const recording = recorder.start(request('/', 'hooli.localhost'))
    const found = await recording.lookup(async (report) => {
      report('shared')
      clock.elapsed += 42.26
      return { id: 'hooli', public: {}, private: {} }
    })
    expect(found).toEqual({ id: 'hooli', public: {}, private: {} })
    const none = await recording.lookup(async (report) => {
      report('memory')
      return null
    })
    expect(none).toBeNull()
    const id = await recording.lookup(async () => found)
    expect(id).toBe(found)
    recording.resolved(acme())
    expect(recorder.list().requests[0]!.steps).toEqual([
      { resolver: 'lookup', result: 'tenant', tenantId: 'hooli', lookup: { source: 'shared', duration: 42.3 } },
      { resolver: 'lookup', result: 'none', lookup: { source: 'memory', duration: 0 } },
      { resolver: 'lookup', result: 'tenant', tenantId: 'hooli', lookup: { source: 'resolver', duration: 0 } },
    ])
  })

  it('records a lookup that failed, and passes the error on', async () => {
    const { recorder, clock } = setup()
    const recording = recorder.start(request('/', 'broken.test'))
    await expect(recording.lookup(async () => {
      clock.elapsed = 100
      throw new Error('database down')
    })).rejects.toThrow('database down')
    recording.failed()
    expect(recorder.list().requests[0]).toMatchObject({
      host: 'broken.test',
      tenancy: null,
      steps: [{ resolver: 'lookup', result: 'failed', lookup: { source: 'resolver', duration: 100 } }],
      duration: 100,
      outcome: 'error',
    })
  })

  it('records the scope of a route rule, and the 404 of a host outside it', () => {
    const { recorder } = setup()
    const inside = recorder.start(request('/dashboard'))
    inside.resolved(acme())
    inside.rule('tenant', acme())
    const outside = recorder.start(request('/dashboard', 'localhost'))
    outside.resolved(apex())
    outside.rule('tenant', apex())
    const open = recorder.start(request('/'))
    open.resolved(acme())
    open.rule(undefined, acme())
    const [third, second, first] = recorder.list().requests
    expect(first).toMatchObject({ scopes: [{ source: 'rule', scope: 'tenant', valid: true, inScope: true }], outcome: 'served' })
    expect(second).toMatchObject({ scopes: [{ source: 'rule', scope: 'tenant', valid: true, inScope: false }], outcome: 'out-of-scope' })
    expect(third).toMatchObject({ scopes: [], outcome: 'served' })
  })

  it('records a rule that is not a scope as one that no host is inside', () => {
    const { recorder } = setup()
    const recording = recorder.start(request())
    recording.resolved(acme())
    recording.rule({ tenant: true }, acme())
    expect(recorder.list().requests[0]).toMatchObject({ scopes: [{ source: 'rule', scope: '{"tenant":true}', valid: false, inScope: false }], outcome: 'out-of-scope' })
  })

  it('records what the module answered itself', () => {
    const { recorder } = setup()
    const rejected = recorder.start(request('/', 'nope.localhost'))
    rejected.resolved(unknown())
    rejected.outcome('unknown-host')
    expect(recorder.list().requests.map(item => item.outcome)).toEqual(['unknown-host'])
  })

  describe('what the app reports', () => {
    /** The function the recording left on the context of the request. */
    const reporter = (context: object) => (context as Record<string, DevtoolsScopeReport>)[DEVTOOLS_REPORT_KEY]!

    it('adds the scope of the page to the request, after it was kept', () => {
      const { recorder } = setup()
      const recording = recorder.start(request('/dashboard'))
      recording.resolved(acme())
      recording.rule('tenant', acme())
      const context = {}
      recording.attach(context)
      reporter(context)([
        { source: 'rule', scope: 'tenant', valid: true, inScope: true },
        { source: 'page', scope: 'tenant', valid: true, inScope: true },
      ])
      expect(recorder.list().requests[0]).toMatchObject({
        scopes: [{ source: 'rule', scope: 'tenant', valid: true, inScope: true }, { source: 'page', scope: 'tenant', valid: true, inScope: true }],
        outcome: 'served',
      })
    })

    it('turns the outcome into the 404 of a page outside its scope', () => {
      const { recorder } = setup()
      const recording = recorder.start(request('/pricing'))
      recording.resolved(acme())
      const context = {}
      recording.attach(context)
      reporter(context)([{ source: 'page', scope: 'apex', valid: true, inScope: false }])
      expect(recorder.list().requests[0]).toMatchObject({ scopes: [{ source: 'page', scope: 'apex', inScope: false }], outcome: 'out-of-scope' })
    })

    it('leaves the route rule to the server, which sees an \'any\' rule that the app does not', () => {
      const { recorder } = setup()
      const recording = recorder.start(request('/settings/help'))
      recording.resolved(acme())
      recording.rule('any', acme())
      const context = {}
      recording.attach(context)
      reporter(context)([{ source: 'rule', scope: 'tenant', valid: true, inScope: false }])
      expect(recorder.list().requests[0]).toMatchObject({ scopes: [{ source: 'rule', scope: 'any', valid: true, inScope: true }], outcome: 'served' })
    })

    it('replaces the scope of a page that is reported twice', () => {
      const { recorder } = setup()
      const recording = recorder.start(request())
      recording.resolved(acme())
      const context = {}
      recording.attach(context)
      reporter(context)([{ source: 'page', scope: 'tenant', valid: true, inScope: true }])
      reporter(context)([{ source: 'page', scope: 'any', valid: true, inScope: true }])
      expect(recorder.list().requests[0]!.scopes).toEqual([{ source: 'page', scope: 'any', valid: true, inScope: true }])
    })

    it('is not copied with the context', () => {
      const { recorder } = setup()
      const recording = recorder.start(request())
      recording.resolved(acme())
      const context = { tenant: null }
      recording.attach(context)
      expect(Object.keys(context)).toEqual(['tenant'])
      expect(JSON.stringify(context)).toBe('{"tenant":null}')
    })
  })

  it('lists the newest request first and drops the oldest past the limit', () => {
    const { recorder } = setup(3)
    for (const path of ['/a', '/b', '/c', '/d', '/e'])
      recorder.start(request(path)).resolved(acme())
    const { requests, total, limit } = recorder.list()
    expect(requests.map(item => [item.id, item.path])).toEqual([[5, '/e'], [4, '/d'], [3, '/c']])
    expect({ total, limit }).toEqual({ total: 5, limit: 3 })
  })

  describe('the tenants it saw', () => {
    const host = 'shop.test'
    const owner = (tenantId: string): Tenancy => ({ state: 'tenant', tenantId, host, source: 'lookup', address: { domain: host }, isPrimary: true })

    it('lists each tenant of the kept requests once, newest first', () => {
      const { recorder } = setup()
      const hooli: Tenancy = { state: 'tenant', tenantId: 'hooli', host: 'hooli.localhost', source: 'lookup', address: { domain: 'hooli.localhost' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'hooli' }
      recorder.start(request('/a')).resolved(acme())
      recorder.start(request('/b', 'hooli.localhost')).resolved(hooli)
      recorder.start(request('/c')).resolved(acme())
      recorder.start(request('/d', 'shop.test')).resolved({ state: 'tenant', tenantId: 'acme', host: 'shop.test', source: 'static', address: { domain: 'shop.test' }, isPrimary: true })
      expect(recorder.tenants()).toEqual([
        { tenantId: 'acme', source: 'static', host: 'shop.test' },
        { tenantId: 'acme', source: 'static', host: 'acme.localhost' },
        { tenantId: 'hooli', source: 'lookup', host: 'hooli.localhost' },
      ])
    })

    it('uses the newest independent request per host across reassignment, failure and removal', () => {
      const { recorder } = setup()
      const slow = recorder.start(request('/', host))
      recorder.start(request('/', host)).resolved(owner('globex'))
      slow.resolved(owner('acme'))
      recorder.start({ ...request('/', host), pinned: true }).resolved(owner('acme'))
      expect(recorder.tenants()).toEqual([{ tenantId: 'globex', host, source: 'lookup' }])
      recorder.start({ ...request('/', 'localhost'), simulatedHost: host }).failed()
      expect(recorder.tenants()).toEqual([])
      recorder.start(request('/', host)).resolved(owner('acme'))
      recorder.start(request('/', host)).resolved({ ...unknown(), host })
      expect(recorder.tenants()).toEqual([])
      expect(recorder.list().requests).toHaveLength(6)
    })

    it.each(['reassignment', 'miss', 'failure'])('never restores an older owner after eviction of a %s', (outcome) => {
      for (const finishLate of [false, true]) {
        const { recorder } = setup(2)
        const slow = recorder.start(request('/slow', host))
        const newer = recorder.start({ ...request('/', 'localhost'), simulatedHost: host })
        if (outcome === 'failure')
          newer.failed()
        else
          newer.resolved(outcome === 'miss' ? { ...unknown(), host } : owner('globex'))
        if (!finishLate)
          slow.resolved(owner('acme'))
        expect(recorder.tenants().map(t => t.tenantId)).toEqual(outcome === 'reassignment' ? ['globex'] : [])

        // Evict the newer observation before or after the old lookup completes.
        recorder.start(request('/', 'localhost')).resolved(apex())
        if (finishLate) {
          recorder.start(request('/', 'localhost')).resolved(apex())
          slow.resolved(owner('acme'))
        }
        expect(recorder.list().requests.map(r => r.path)).toContain('/slow')
        expect(recorder.tenants()).toEqual([])
        recorder.start(request('/', host)).resolved(owner('globex'))
        expect(recorder.tenants().map(t => t.tenantId)).toEqual(['globex'])
      }
    })

    it('leaves out the apex, unknown hosts, failed resolutions and dropped requests', () => {
      const { recorder } = setup(2)
      recorder.start(request('/a')).resolved(acme())
      recorder.start(request('/b', 'localhost')).resolved(apex())
      recorder.start(request('/c', 'nope.localhost')).resolved(unknown())
      recorder.start(request('/d')).failed()
      expect(recorder.tenants()).toEqual([])
    })

    it('names the host a request resolved as under the development override', () => {
      const { recorder } = setup()
      recorder.start(request('/', 'localhost')).resolved({ state: 'tenant', tenantId: 'umbrella', host: 'umbrella.test', source: 'lookup', address: { domain: 'umbrella.test' }, isPrimary: true, overridden: { host: 'localhost' } })
      expect(recorder.tenants()).toEqual([{ tenantId: 'umbrella', source: 'lookup', host: 'umbrella.test' }])
    })
  })
})
