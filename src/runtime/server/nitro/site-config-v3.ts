import type { RequestEvent, ServerHookable } from 'nuxt/server'

type Hooks = ServerHookable<{ request: (event: RequestEvent) => void }>

// A v3 subrequest can inherit the parent's mutable stack and initialization
// flag. Clear both before Site Config's request hook, even with injection off.
export default function ({ hooks }: { hooks: Hooks }) {
  hooks.hook('request', (event) => {
    const context = event.context as Record<string, unknown>
    delete context.siteConfig
    delete context._initedSiteConfig
    delete context.siteConfigNitroOrigin
    delete context._siteConfigInPayload
    delete context.tenant
    delete context.tenancy
  })
}
