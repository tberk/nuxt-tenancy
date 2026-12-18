import { afterEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { mockTenant } from 'nuxt-tenancy/test-utils/runtime'
import { useRequiredTenant, useTenancy, useTenant } from '#imports'
import TenantBadge from '../fixtures/runtime/components/TenantBadge.vue'
import TenantRequired from '../fixtures/runtime/components/TenantRequired.vue'

describe('mockTenant', () => {
  let restore: (() => void) | undefined
  afterEach(() => {
    restore?.()
    restore = undefined
  })

  it('starts without a tenant, as the environment has no server', async () => {
    const badge = await mountSuspended(TenantBadge)
    expect(badge.text()).toBe('No tenant')
    expect(badge.find('p').attributes('data-state')).toBe('none')
  })

  it('gives a component the tenant and its public data', async () => {
    restore = mockTenant({ id: 'acme', public: { name: 'Acme Corp' } })
    const badge = await mountSuspended(TenantBadge)
    expect(badge.text()).toBe('Acme Corp')
    expect(badge.find('p').attributes('data-state')).toBe('tenant')
    expect(badge.find('p').attributes('data-host')).toBe('acme.localhost')
  })

  it('freezes only the public snapshot and leaves the input alone', () => {
    const input = { id: 'acme', public: { name: 'Before' }, private: { secret: 'private-plan' } }
    restore = mockTenant(input)
    input.public.name = 'After'
    expect(useTenant().value).toEqual({ id: 'acme', public: { name: 'Before' } })
    expect(Object.isFrozen(useTenant().value?.public)).toBe(true)
    expect(Object.isFrozen(useTenancy().value)).toBe(true)
  })

  it('switches between two tenants', async () => {
    restore = mockTenant({ id: 'acme', public: { name: 'Acme Corp' } })
    expect((await mountSuspended(TenantBadge)).text()).toBe('Acme Corp')
    mockTenant('globex')
    expect((await mountSuspended(TenantBadge)).text()).toBe('globex')
  })

  it('updates a mounted component', async () => {
    restore = mockTenant('acme')
    const badge = await mountSuspended(TenantBadge)
    mockTenant('globex')
    await badge.vm.$nextTick()
    expect(badge.text()).toBe('globex')
  })

  it('serves the composables outside a component', () => {
    restore = mockTenant('acme', { address: { domain: 'acme.test' } })
    expect(useTenant().value).toEqual({ id: 'acme', public: {} })
    expect(useTenancy().value).toEqual({ state: 'tenant', tenantId: 'acme', host: 'acme.test', source: 'static', address: { domain: 'acme.test' }, isPrimary: true })
  })

  it('mocks the apex', async () => {
    restore = mockTenant(null)
    const badge = await mountSuspended(TenantBadge)
    expect(badge.text()).toBe('No tenant')
    expect(badge.find('p').attributes('data-state')).toBe('apex')
    expect(badge.find('p').attributes('data-host')).toBe('localhost')
  })

  it('lets useRequiredTenant() find the tenant', async () => {
    restore = mockTenant('acme')
    expect((await mountSuspended(TenantRequired)).text()).toBe('acme')
  })

  it('lets useRequiredTenant() throw without a tenant', async () => {
    restore = mockTenant(null)
    expect(() => useRequiredTenant()).toThrow(expect.objectContaining({ status: 404, fatal: true }))
  })

  it('puts back the state from before', async () => {
    const outer = mockTenant('acme')
    const inner = mockTenant('globex')
    inner()
    expect(useTenant().value?.id).toBe('acme')
    outer()
    expect(useTenancy().value).toBeNull()
    expect((await mountSuspended(TenantBadge)).text()).toBe('No tenant')
  })

  it('leaves the state alone when its arguments are invalid', () => {
    restore = mockTenant('acme')
    expect(() => mockTenant('globex', { state: 'apex' })).toThrow(TypeError)
    expect(() => mockTenant(null, { state: 'reserved', host: 'admin' })).toThrow(TypeError)
    expect(useTenant().value?.id).toBe('acme')
  })
})
