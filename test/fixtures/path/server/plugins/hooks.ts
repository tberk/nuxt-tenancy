import { useServerHooks } from 'nuxt/server'

// The hook runs on the request the app handles, which on Nitro v3 is a new
// request without the prefix, so what it sets reaches the app's routes.
export default () => {
  useServerHooks().hook('tenancy:resolved', ({ event, tenant }) => {
    event.context.hooked = tenant?.id ?? 'apex'
  })
}
