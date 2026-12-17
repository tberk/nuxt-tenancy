import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import RequestsView from '../../client/src/RequestsView.vue'
import type { DevtoolsRequest, DevtoolsRequestsResponse } from '../../src/runtime/shared/devtools'

const acme: DevtoolsRequest = {
  id: 1,
  time: new Date(2026, 11, 15, 14, 3, 7).getTime(),
  method: 'GET',
  path: '/dashboard',
  host: 'acme.localhost',
  tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', resolver: 'subdomain', rootDomain: 'localhost', subdomain: 'acme' },
  steps: [{ resolver: 'subdomain', result: 'tenant', tenantId: 'acme' }],
  carried: false,
  duration: 0.2,
  scopes: [{ source: 'rule', scope: 'tenant', valid: true, inScope: true }, { source: 'page', scope: 'tenant', valid: true, inScope: true }],
  outcome: 'served',
}

const unknown: DevtoolsRequest = {
  id: 2,
  time: new Date(2026, 11, 15, 14, 3, 9).getTime(),
  method: 'GET',
  path: '/',
  host: 'initech.localhost',
  tenancy: { state: 'unknown', tenantId: null, host: 'initech.localhost', reason: 'no-match' },
  steps: [{ resolver: 'subdomain', result: 'none' }, { resolver: 'lookup', result: 'none', lookup: { source: 'resolver', duration: 204 } }],
  carried: false,
  duration: 204.2,
  scopes: [],
  outcome: 'unknown-host',
}

function response(rest: Partial<DevtoolsRequestsResponse> = {}): DevtoolsRequestsResponse {
  return {
    version: 4,
    recorderId: 'first',
    requests: [unknown, acme],
    total: 2,
    limit: 100,
    cache: { entries: { hosts: 1, unknownHosts: 1 }, maxEntries: 1000, pending: 0, maxPending: 1000, maxAge: 60, unknownMaxAge: 10, lookups: { memory: 3, shared: 0, rejected: 0, resolver: 2, failed: 0 } },
    options: { resolvers: ['subdomain', 'lookup'], rootDomains: ['localhost'], unknownHost: '404' },
    ...rest,
  }
}

/** The view with a dev server that answers `body`, which the test can change. */
async function open(body: unknown = response(), status = 200) {
  const server = { body, status }
  const fetch = vi.fn(async () => new Response(JSON.stringify(server.body), { status: server.status })) as unknown as typeof globalThis.fetch
  const wrapper = mount(RequestsView, { props: { connection: { url: 'http://localhost/__tenancy/requests', fetch, interval: 60_000 } } })
  await flushPromises()
  return { wrapper, server, fetch }
}

const line = (request: string) => `details[data-request="${request}"]`

describe('the Requests view', () => {
  it('lists the requests of every host, newest first', async () => {
    const { wrapper } = await open()
    const requests = wrapper.findAll('details.request')
    expect(requests.map(item => item.attributes('data-request'))).toEqual(['initech.localhost/', 'acme.localhost/dashboard'])
    expect(wrapper.get('[data-testid="requests-status"]').text()).toMatch(/^2 requests, up to 100 kept\. Updated \d\d:\d\d:\d\d\.$/)

    const tenant = wrapper.get(line('acme.localhost/dashboard'))
    expect(tenant.get('time').text()).toBe('14:03:07')
    expect(tenant.get('[data-part="state"]').text()).toBe('Tenant')
    expect(tenant.get('[data-part="tenant"]').text()).toBe('acme by subdomain')
    expect(tenant.get('[data-part="outcome"]').text()).toBe('Let through')
    expect(tenant.find('[data-part="lookup"]').exists()).toBe(false)
  })

  it('shows the 404 of an unknown host, with the resolvers it asked', async () => {
    const { wrapper } = await open()
    const request = wrapper.get(line('initech.localhost/'))
    expect(request.attributes('data-outcome')).toBe('unknown-host')
    expect(request.get('[data-part="state"]').text()).toBe('Unknown host')
    expect(request.get('[data-part="outcome"]').text()).toBe('404 Unknown host')
    expect(request.get('[data-part="lookup"]').text()).toBe('lookup, 204 ms')
    expect(request.get('[data-part="text"]').text()).toContain('No resolver found a tenant for initech.localhost')
    expect(request.get('[data-resolver="subdomain"]').text()).toContain('No tenant')
    expect(request.get('[data-resolver="lookup"]').text()).toContain('Called the resolver, 204 ms')
    expect(request.find('[data-part="scopes"]').exists()).toBe(false)
    expect(request.find('[data-part="no-scope"]').exists()).toBe(false)
  })

  it('shows the scope of a route from each source', async () => {
    const { wrapper } = await open()
    const scopes = wrapper.get(`${line('acme.localhost/dashboard')} [data-part="scopes"]`)
    expect(scopes.get('[data-source="rule"]').text()).toContain('Includes this host')
    expect(scopes.get('[data-source="page"] code').text()).toBe('tenant')
  })

  it('shows how hosts resolve and the numbers of the lookup cache', async () => {
    const { wrapper } = await open()
    expect(wrapper.get('[data-testid="setup"] [data-row="resolvers"] dd').text().replace(/\s+/g, ' ')).toBe('subdomain, then lookup')
    expect(wrapper.get('[data-testid="setup"] [data-row="rootDomains"] dd').text()).toBe('localhost')
    expect(wrapper.get('[data-testid="setup"] [data-row="unknownHost"] dd').text()).toBe('Answered with a 404')
    expect(wrapper.get('[data-testid="cache-text"]').text()).toBe('3 of 5 lookups reused an answer or joined a pending call.')
    expect(wrapper.get('[data-testid="cache"] [data-row="resolver"] dd').text()).toBe('2')
  })

  it('says so when the app has no lookup resolver', async () => {
    const { wrapper } = await open(response({ cache: null }))
    expect(wrapper.get('[data-testid="cache"]').text()).toContain('The app has no lookup resolver')
    expect(wrapper.find('[data-testid="cache-text"]').exists()).toBe(false)
  })

  it('filters the list', async () => {
    const { wrapper } = await open()
    await wrapper.get('[data-testid="requests-filter"]').setValue('initech')
    expect(wrapper.findAll('details.request').map(item => item.attributes('data-request'))).toEqual(['initech.localhost/'])
    expect(wrapper.get('[data-testid="requests-status"]').text()).toContain('1 of 2 requests')
    await wrapper.get('[data-testid="requests-filter"]').setValue('nothing-like-this')
    expect(wrapper.get('[data-testid="requests-empty"]').text()).toContain('No request matches')
  })

  it('clears the list in the tab, and shows what comes after', async () => {
    const { wrapper, server } = await open()
    await wrapper.get('[data-testid="requests-clear"]').trigger('click')
    expect(wrapper.findAll('details.request')).toHaveLength(0)
    expect(wrapper.get('[data-testid="requests-empty"]').text()).toContain('No request matches')

    server.body = response({ requests: [{ ...acme, id: 3, path: '/settings' }, unknown, acme], total: 3 })
    await wrapper.get('[data-testid="requests-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('details.request').map(item => item.attributes('data-request'))).toEqual(['acme.localhost/settings'])
  })

  it('shows reused request IDs after clearing the previous recorder', async () => {
    const { wrapper, server } = await open()
    await wrapper.get('[data-testid="requests-clear"]').trigger('click')
    server.body = response({ recorderId: 'second', requests: [unknown, { ...acme, path: '/settings' }] })
    await wrapper.get('[data-testid="requests-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('details.request').map(item => item.attributes('data-request'))).toEqual(['initech.localhost/', 'acme.localhost/settings'])
  })

  it('pauses and resumes', async () => {
    const { wrapper } = await open()
    const pause = wrapper.get('[data-testid="requests-pause"]')
    expect(pause.text()).toBe('Pause')
    await pause.trigger('click')
    expect(pause.text()).toBe('Resume')
    expect(pause.attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-testid="requests-status"]').text()).toContain(', paused.')
  })

  it('says how many requests the server dropped', async () => {
    const { wrapper } = await open(response({ total: 250 }))
    expect(wrapper.get('[data-testid="requests-status"]').text()).toContain('the last 2 of 250 requests, up to 100 kept')
  })

  it('says so when the server has resolved nothing', async () => {
    const { wrapper } = await open(response({ requests: [], total: 0 }))
    expect(wrapper.get('[data-testid="requests-empty"]').text()).toBe('The dev server has resolved no request yet.')
  })

  it('reports a dev server without the endpoint', async () => {
    const { wrapper } = await open({}, 404)
    expect(wrapper.get('[data-testid="requests-problem"]').text()).toContain('The dev server did not answer with its requests')
    expect(wrapper.find('.request-list').exists()).toBe(false)
  })

  it('marks a request that the development override resolved as another host', async () => {
    const overridden: DevtoolsRequest = { ...acme, id: 3, host: 'localhost', path: '/', tenancy: { state: 'tenant', tenantId: 'umbrella', host: 'umbrella.test', resolver: 'lookup', overridden: { host: 'localhost' } } }
    const { wrapper } = await open(response({ requests: [overridden, acme], total: 2 }))
    expect(wrapper.get(`${line('localhost/')} [data-part="override"]`).text()).toBe('as umbrella.test')
    expect(wrapper.get(`${line('localhost/')} [data-part="note"]`).text()).toContain('the request was made to localhost and resolved as umbrella.test')
    expect(wrapper.find(`${line('acme.localhost/dashboard')} [data-part="override"]`).exists()).toBe(false)
  })

  it('renders hosts and paths as text, never as HTML', async () => {
    const evil = { ...acme, path: '/<img src=x onerror="alert(1)">', host: '<b>host</b>' }
    const { wrapper } = await open(response({ requests: [evil], total: 1 }))
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('summary b').exists()).toBe(false)
    expect(wrapper.get('.request-path').text()).toBe('/<img src=x onerror="alert(1)">')
  })
})
