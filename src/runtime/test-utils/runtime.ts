import { useTenancyState } from '../app/state'
import { createMockState } from './state'
import type { MockTenancyOptions, MockTenantInput } from './state'

export type { MockTenancyOptions, MockTenantInput } from './state'

/**
 * Gives the app a tenant in Vitest's `nuxt` environment, for components and
 * composables under test with `mountSuspended`. `useTenant()`, `useTenancy()`
 * and `useRequiredTenant()` then read it as they do in the app.
 *
 * By default a tenant resolves as a subdomain of `localhost`, such as
 * `acme.localhost`, and no tenant as the apex on `localhost`. Another
 * `resolver` moves the tenant: to `localhost` below the prefix `/acme` for
 * `path`, to `localhost` for `header`, and to `acme.test` for `customDomain`.
 * A given `host` leaves out the root domain and subdomain unless they are
 * given too.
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
  const next = createMockState(tenant, tenancy)
  const state = useTenancyState()
  const previous = state.value
  state.value = next
  return () => {
    state.value = previous
  }
}
