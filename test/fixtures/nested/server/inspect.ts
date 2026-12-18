import { randomUUID } from 'node:crypto'
import type { RequestEvent } from 'nuxt/server'

const ids = new WeakMap<object, string>()

export function inspect(event: RequestEvent) {
  const tenant = getTenant(event)
  const tenancy = getTenancy(event)
  const service = event.context.service
  if (tenancy) {
    if (service.tenant !== tenant || service.tenancy !== tenancy
      || ![tenancy, tenant, tenant?.public, tenant?.private].every(Object.isFrozen))
      throw new Error('Changed or mutable snapshot')
    if (!ids.has(tenancy))
      ids.set(tenancy, randomUUID())
    if (tenant && !ids.has(tenant))
      ids.set(tenant, randomUUID())
  }
  const headers = event.req.headers
  return {
    id: tenant?.id ?? null,
    state: tenancy?.state ?? null,
    host: tenancy?.host ?? null,
    real: tenancy?.overridden?.host ?? null,
    authority: headers.get('x-forwarded-host')?.split(',').at(-1)?.trim() ?? headers.get('host'),
    scheme: headers.get('x-forwarded-proto'),
    snapshot: tenancy && ids.get(tenancy),
    record: tenant && ids.get(tenant),
    service: service?.id ?? null,
    visitor: event.context.visitor ?? null,
    cookie: headers.get('cookie'),
    authorization: headers.get('authorization'),
    explicit: headers.get('x-app'),
  }
}
