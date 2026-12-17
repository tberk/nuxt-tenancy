import { useServerHooks } from 'nuxt/server'

// A v3 subrequest can inherit the parent's mutable stack and initialization
// flag. Clear both before Site Config's request hook, even with injection off.
export default () => {
  useServerHooks().hook('request', ({ context }) => {
    delete context.siteConfig
    delete context._initedSiteConfig
    delete context.siteConfigNitroOrigin
    delete context._siteConfigInPayload
    delete context.tenant
    delete context.tenancy
  })
}
