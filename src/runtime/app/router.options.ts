import type { RouterConfig } from 'nuxt/schema'
import { createMemoryHistory } from '#vue-router'
import { useRequestEvent } from '#app'
import { joinPath } from '../shared/resolve'
import type { Tenancy } from '../shared/types'

/**
 * On the server, the router of a tenant in the path works below the tenant's
 * prefix, so the links it renders keep the prefix: `/pricing` is rendered as
 * `/acme/pricing`. The browser reads the prefix from the app's base URL,
 * which the page carries, so it uses the default history.
 */
export default {
  history: (base) => {
    if (import.meta.client)
      return null
    const tenancy = useRequestEvent()?.context.tenancy as Tenancy | undefined
    const prefix = tenancy?.state === 'tenant' ? tenancy.pathPrefix : undefined
    return prefix ? createMemoryHistory(`${joinPath(base ?? '/', prefix)}/`) : null
  },
} satisfies RouterConfig
