import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import TenantsView from '../../client/src/TenantsView.vue'
import { DEVTOOLS_VERSION } from '../../src/runtime/shared/devtools'
import type { DevtoolsSnapshot, DevtoolsTenantsResponse } from '../../src/runtime/shared/devtools'

const host = 'storefront.localhost'
const snapshot: DevtoolsSnapshot = {
  bootstrap: 'resolved',
  state: {
    tenant: { id: 'first', public: {} },
    tenancy: { state: 'tenant', tenantId: 'first', host, source: 'lookup', address: { domain: host }, isPrimary: true },
  },
  route: null,
  error: null,
}

function response(tenantId: string): DevtoolsTenantsResponse {
  return {
    version: DEVTOOLS_VERSION,
    baseURL: '/',
    host,
    options: { rootDomains: ['localhost'], apexSubdomains: [], reservedSubdomains: [] },
    tenants: null,
    seen: [{ tenantId, host, source: 'lookup' }],
    override: { enabled: true, current: null },
  }
}

describe('the Tenants view', () => {
  it.each(['unreachable', 'version'])('hides the mismatch after a failed refresh (%s) and shows the new owner on recovery', async (problem) => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(response('second')))
      .mockResolvedValueOnce(problem === 'unreachable'
        ? new Response(null, { status: 503 })
        : Response.json({ ...response('second'), version: DEVTOOLS_VERSION + 1 }))
      .mockResolvedValueOnce(Response.json(response('third')))
    const connection = { url: `http://${host}/__tenancy/tenants`, fetch }
    const wrapper = mount(TenantsView, { props: { snapshot, connection } })
    await flushPromises()
    const notice = '[data-testid="tenant-mismatch"]'
    const error = '[data-testid="tenants-problem"]'
    const refresh = wrapper.get('[data-testid="tenants-refresh"]')
    expect(wrapper.get(notice).text()).toContain('second')

    await refresh.trigger('click')
    await flushPromises()
    expect(wrapper.find(notice).exists()).toBe(false)
    expect(wrapper.get(error).text()).toContain(problem === 'unreachable' ? 'did not answer' : 'another version')

    await refresh.trigger('click')
    await flushPromises()
    expect(wrapper.find(error).exists()).toBe(false)
    expect(wrapper.get(notice).text()).toContain('third')
    wrapper.unmount()
  })
})
