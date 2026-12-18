import { rows } from '../db'

type Event = Parameters<typeof getTenant>[0]

export default defineEventHandler(async (event) => {
  const calls: string[] = []
  const bypass = defineTenantCachedFunction((_event: Event) => calls.push('body'), {
    name: 'bypass',
    shouldBypassCache: () => {
      calls.push('bypass')
      return true
    },
    getKey: () => String(calls.push('key')),
  })
  async function failure(fn: () => unknown) {
    try {
      await fn()
      return null
    }
    catch (error) {
      const e = error as Error & { status?: number, statusCode?: number }
      return e.status ?? e.statusCode ?? e.message
    }
  }

  const outside = await Promise.all([
    failure(() => requireTenant()),
    failure(() => tenantStorageKey('data', 'key')),
    failure(() => useTenantStorage('data')),
    failure(() => bypass(undefined)),
    failure(() => runWithTenant('acme', () => calls.push('job'))),
  ])
  const explicit = await runWithTenant(rows.acme!, () => Promise.all([
    failure(() => requireTenant(event)),
    failure(() => tenantStorageKey(event, 'data', 'key')),
    failure(() => useTenantStorage(event, 'data')),
    failure(() => bypass(event)),
  ]))
  return { outside, explicit, calls }
})
