import { randomUUID } from 'node:crypto'
import { useServerHooks } from 'nuxt/server'

export default () => {
  const hooks = useServerHooks()
  hooks.hook('site-config:init', ({ event, siteConfig }) => {
    if (event.context.tenant || event.context.tenancy)
      throw new Error('Parent tenancy visible at Site Config initialization')
    event.context.initial = { id: randomUUID(), origin: event.context.siteConfigNitroOrigin, name: siteConfig.get().name }
  })
  hooks.hook('tenancy:resolved', ({ event }) => {
    event.context.atHook = getSiteConfig(event).name
  })
}
