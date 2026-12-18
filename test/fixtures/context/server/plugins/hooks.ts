import { useServerHooks } from 'nuxt/server'

// Records what the tenancy hooks are called with, as an app would set up
// per-tenant services there.
export const unknownHosts: (string | null)[] = []

export default () => {
  useServerHooks().hook('tenancy:resolved', async ({ event, tenant, tenancy }) => {
    // Async work in the hook finishes before the request goes on.
    await new Promise(resolve => setTimeout(resolve, 5))
    event.context.hooked = tenancy.state === 'tenant' ? `tenant:${tenant?.id}` : `${tenancy.state}:${tenancy.subdomain ?? ''}`
  })
  useServerHooks().hook('tenancy:unknown', ({ tenancy }) => {
    unknownHosts.push(tenancy.host)
  })
}
