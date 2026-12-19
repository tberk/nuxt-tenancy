import { defineEventHandler, useRuntimeConfig } from 'nuxt/server'
import devOverride from '#nuxt-tenancy/override'
import recorder from '#nuxt-tenancy/recorder'
import { DEVTOOLS_VERSION } from '../../shared/devtools'
import type { DevtoolsTenantsResponse } from '../../shared/devtools'
import { normalizeHost } from '../../shared/host'
import { overrideBase } from '../../shared/override'
import { getOptions } from '../options'
import { readRequestHost } from '../resolver'

/**
 * The endpoint of the Tenants view of the Tenancy tab of Nuxt DevTools,
 * registered in `nuxt dev` with DevTools v4 only: the tenants the module
 * options name, those the dev server resolved without them, and the
 * development override of this browser on this host.
 *
 * The server middleware does not resolve requests to this path, so asking
 * calls no resolver and is answered on a host that has no tenant. The answer
 * holds tenant ids and hosts, and no tenant data.
 */
export default defineEventHandler((event): DevtoolsTenantsResponse => {
  event.res.headers.set('cache-control', 'no-store')
  const options = getOptions()
  const tenants = options.tenants?.map(({ id, addresses }) => ({ id, addresses })) ?? null

  return {
    version: DEVTOOLS_VERSION,
    baseURL: overrideBase(useRuntimeConfig().app.baseURL),
    host: normalizeHost(readRequestHost(event, options)),
    options: {
      rootDomains: options.rootDomains,
      apexSubdomains: options.apexSubdomains,
      reservedSubdomains: options.reservedSubdomains,
    },
    tenants,
    seen: recorder!.tenants().filter(tenant => !options.index.byId.has(tenant.tenantId)),
    override: { enabled: devOverride !== null, current: devOverride?.read(event) ?? null },
  }
})
