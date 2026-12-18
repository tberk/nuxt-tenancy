import { useServerHooks } from 'nuxt/server'
import { snapshots, state } from '../state'

export default () => {
  const hooks = useServerHooks()
  // Reading from Nitro's earlier request hook must never start resolution.
  hooks.hook('request', (event) => {
    event.context.emptyAtEntry = getTenant(event) === null && getTenancy(event) === null
  })
  hooks.hook('tenancy:resolved', ({ event, tenant, tenancy }) => {
    state.hooks++
    snapshots.set(event.context, { tenant, tenancy })
  })
  hooks.hook('tenancy:unknown', ({ event, tenancy }) => {
    state.hooks++
    snapshots.set(event.context, { tenant: null, tenancy })
  })
}
