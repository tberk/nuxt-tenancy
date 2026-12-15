import { defineEventHandler, getCookie } from 'nuxt/server'
import dispatcher from '#nuxt-tenancy/dispatch'
import devOverride from '#nuxt-tenancy/override'
import recorder from '#nuxt-tenancy/recorder'
import { DEVTOOLS_VERSION } from '../../shared/devtools'
import type { DevtoolsTenantsResponse } from '../../shared/devtools'
import { normalizeHost } from '../../shared/host'
import { deserializeOverride, OVERRIDE_COOKIE } from '../../shared/override'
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
  const tenants = options.tenants?.map(tenant => tenant.id) ?? null
  const customDomains = Object.entries(options.customDomains).map(([host, tenantId]) => ({ host, tenantId }))
  const configured = new Set([...tenants ?? [], ...customDomains.map(entry => entry.tenantId)])

  let current: DevtoolsTenantsResponse['override']['current'] = null
  if (devOverride) {
    try {
      current = deserializeOverride(getCookie(event, OVERRIDE_COOKIE))
    }
    catch {
      // A malformed cookie header carries no override.
    }
  }

  const base = dispatcher.getAppConfig().baseURL || '/'
  return {
    version: DEVTOOLS_VERSION,
    baseURL: base.endsWith('/') ? base : `${base}/`,
    host: normalizeHost(readRequestHost(event, options)),
    options: {
      resolvers: options.resolvers,
      rootDomains: options.rootDomains,
      apexSubdomains: options.apexSubdomains,
      reservedSubdomains: options.reservedSubdomains,
      tenantHeader: options.tenantHeader,
    },
    tenants,
    customDomains,
    seen: recorder!.tenants().filter(tenant => !configured.has(tenant.tenantId)),
    override: { enabled: devOverride !== null, current },
  }
})
