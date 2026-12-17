import { useServerHooks } from 'nuxt/server'

export default () => {
  useServerHooks().hook('tenancy:resolved', ({ event, tenant }) => {
    event.context.hooked = tenant?.id ?? 'apex'
  })
}
