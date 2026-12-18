import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import InspectorView from '../../client/src/InspectorView.vue'
import type { DevtoolsSnapshot } from '../../src/runtime/shared/devtools'

const acme: DevtoolsSnapshot = {
  bootstrap: 'resolved',
  state: {
    tenant: { id: 'acme', public: { name: 'Acme Corp', color: '#e11d48' } as never },
    tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', source: 'static', address: { subdomain: 'acme' }, isPrimary: true, rootDomain: 'localhost', subdomain: 'acme' },
  },
  route: {
    path: '/dashboard',
    matched: true,
    scopes: [{ source: 'page', scope: 'tenant', valid: true, inScope: true }],
    inScope: true,
  },
  error: null,
}

const apex: DevtoolsSnapshot = {
  bootstrap: 'resolved',
  state: { tenant: null, tenancy: { state: 'apex', tenantId: null, host: 'localhost', rootDomain: 'localhost' } },
  route: { path: '/', matched: true, scopes: [], inScope: true },
  error: null,
}

const row = (key: string) => `[data-testid="resolution"] [data-row="${key}"] dd`

describe('the inspector', () => {
  it('shows the resolution, the route scope and the public data', () => {
    const wrapper = mount(InspectorView, { props: { snapshot: acme } })
    expect(wrapper.get('[data-testid="state-label"]').text()).toBe('Tenant')
    expect(wrapper.get(row('tenant')).text()).toBe('acme')
    expect(wrapper.get(row('source')).text()).toBe('static')
    expect(wrapper.get(row('host')).text()).toBe('acme.localhost')
    expect(wrapper.get(row('rootDomain')).text()).toBe('localhost')
    expect(wrapper.get(row('subdomain')).text()).toBe('acme')
    expect(wrapper.get('[data-testid="route-path"]').text()).toBe('/dashboard')
    expect(wrapper.get('[data-testid="route-label"]').text()).toBe('In scope')
    expect(wrapper.get('[data-source="page"]').text()).toContain('Includes this host')
    expect(wrapper.get('[data-source="rule"]').text()).toContain('Not set')
    expect(wrapper.get('[data-testid="public-data"] [data-row="name"] dd').text()).toBe('Acme Corp')
    expect(wrapper.get('[data-testid="public-data"] [data-row="color"] dd').text()).toBe('#e11d48')
  })

  it('keeps nothing of a tenant when the state changes', async () => {
    const wrapper = mount(InspectorView, { props: { snapshot: acme } })
    await wrapper.setProps({ snapshot: apex })
    expect(wrapper.get('[data-testid="state-label"]').text()).toBe('Apex')
    expect(wrapper.get(row('tenant')).text()).toBe('None')
    expect(wrapper.get('[data-testid="public-data"]').text()).toContain('This page has no tenant.')
    for (const stale of ['acme', 'Acme Corp', '#e11d48', 'acme (static)', '/dashboard'])
      expect(wrapper.text(), stale).not.toContain(stale)

    await wrapper.setProps({ snapshot: { bootstrap: 'pending', state: null, route: null, error: null } })
    expect(wrapper.get('[data-testid="state-label"]').text()).toBe('Pending')
    expect(wrapper.get('[data-testid="resolution"]').text()).toContain('Nothing to show until the host is resolved.')
    expect(wrapper.find('[data-testid="route-path"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('localhost')
  })

  it('renders tenant data as text, never as HTML', () => {
    const snapshot: DevtoolsSnapshot = {
      ...acme,
      state: { ...acme.state!, tenant: { id: 'acme', public: { name: '<img src=x onerror="alert(1)">', theme: { dark: true } } as never } },
    }
    const wrapper = mount(InspectorView, { props: { snapshot } })
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.get('[data-testid="public-data"] [data-row="name"] dd').text()).toBe('<img src=x onerror="alert(1)">')
    expect(wrapper.get('[data-testid="public-data"] [data-row="theme"] dd').text()).toBe('{"dark":true}')
  })

  it('names the source that excludes the host behind a 404', () => {
    const snapshot: DevtoolsSnapshot = {
      bootstrap: 'resolved',
      state: acme.state,
      route: { path: '/pricing', matched: true, scopes: [{ source: 'rule', scope: 'apex', valid: true, inScope: false }], inScope: false },
      error: { status: 404 },
    }
    const wrapper = mount(InspectorView, { props: { snapshot } })
    expect(wrapper.get('[data-testid="route"]').attributes('data-route')).toBe('out')
    expect(wrapper.get('[data-testid="route-text"]').text()).toContain('the route rule scopes the route to \'apex\'')
    expect(wrapper.get('[data-source="rule"]').text()).toContain('Excludes this host')
    expect(wrapper.get('[data-testid="route-note"]').text()).toContain('A 404 error page is up')
  })

  it('shows the override', () => {
    const snapshot: DevtoolsSnapshot = {
      ...acme,
      state: { ...acme.state!, tenancy: { state: 'tenant', tenantId: 'umbrella', host: 'umbrella.test', source: 'lookup', address: { domain: 'umbrella.test' }, isPrimary: true, overridden: { host: 'localhost' } } },
    }
    const wrapper = mount(InspectorView, { props: { snapshot } })
    expect(wrapper.get('[data-testid="override"]').text()).toContain('the request was made to localhost')
    expect(wrapper.get(row('overridden')).text()).toBe('localhost')
    expect(mount(InspectorView, { props: { snapshot: acme } }).find('[data-testid="override"]').exists()).toBe(false)
  })
})
