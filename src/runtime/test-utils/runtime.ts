import { useDocumentTenancy } from '../app/state'
import { deepFreeze } from '../shared/directory'
import { createMockState } from './state'
import type { MockTenancyOptions, MockTenantInput } from './state'

export type { MockTenancyOptions, MockTenantInput } from './state'

/**
 * Gives the app a tenant in Vitest's `nuxt` environment, for components and
 * composables under test with `mountSuspended`. `useTenant()`, `useTenancy()`
 * and `useRequiredTenant()` then read it as they do in the app.
 *
 * A tenant defaults to a static subdomain of `localhost`, such as
 * `acme.localhost`. Pass `null` for the apex on `localhost`, or specify
 * `state: 'reserved'` for `admin.localhost`. Only `unknown` accepts a null host.
 *
 * An apex `host` is the root unless you supply its `subdomain` or parent
 * `rootDomain`. A reserved host always has one label before the root.
 * For tenants and unknown hosts, a `host` alone supplies neither field.
 * Inconsistent apex or reserved fields throw a `TypeError` before state changes.
 *
 * Nothing is requested from a server, and the `tenancy:resolved` hook is not
 * called. The state lasts until it is restored or set again, also across
 * tests: call the returned function, such as in `afterEach`, to put back the
 * state from before the call.
 *
 * @param tenant The tenant's id, the tenant with its public data, or `null`
 * for none.
 * @param tenancy Fields of the resolution that differ from the default.
 *
 * @example
 * ```ts
 * const restore = mockTenant({ id: 'acme', public: { name: 'Acme' } })
 * const wrapper = await mountSuspended(TenantName)
 * expect(wrapper.text()).toBe('Acme')
 * restore()
 * ```
 */
export function mockTenant(tenant: MockTenantInput | null, tenancy: MockTenancyOptions = {}): () => void {
  const next = deepFreeze(structuredClone(createMockState(tenant, tenancy)))
  const { bootstrap: state } = useDocumentTenancy()
  const previous = state.value
  state.value = { status: 'resolved', state: next }
  return () => {
    state.value = previous
  }
}
