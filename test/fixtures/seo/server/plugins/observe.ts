import { randomUUID } from 'node:crypto'
import { useServerHooks } from 'nuxt/server'

export default () => {
  const hooks = useServerHooks()
  hooks.hook('site-config:init', ({ event, siteConfig }) => {
    if (event.context.tenant || event.context.tenancy)
      throw new Error('Parent tenancy visible at Site Config initialization')
    if (new URL(event.req.url, 'http://localhost').searchParams.has('custom-preview'))
      event.context.siteConfigNitroOrigin = 'https://preview.test/'
    event.context.initial = { id: randomUUID(), origin: event.context.siteConfigNitroOrigin, name: siteConfig.get().name }
  })
  hooks.hook('tenancy:resolved', ({ event }) => {
    event.context.atHook = getSiteConfig(event).name
  })
}
