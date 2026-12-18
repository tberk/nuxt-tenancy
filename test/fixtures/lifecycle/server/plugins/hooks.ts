import { useServerHooks } from 'nuxt/server'
import { snapshots, state } from '../state'

export default () => {
  const hooks = useServerHooks()
  hooks.hook('tenancy:resolved', ({ event, tenant, tenancy }) => {
    state.hooks++
    snapshots.set(event.context, { tenant, tenancy })
  })
  hooks.hook('tenancy:unknown', ({ event, tenancy }) => {
    state.hooks++
    snapshots.set(event.context, { tenant: null, tenancy })
  })
}
