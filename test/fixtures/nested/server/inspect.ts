import { randomUUID } from 'node:crypto'
import type { RequestEvent } from 'nuxt/server'
import { admitted } from './pin'

const ids = new WeakMap<object, string>()

export function inspect(event: RequestEvent) {
  const snapshot = admitted.get(event.context)
  const tenant = getTenant(event)
  const tenancy = getTenancy(event)
  const service = event.context.service
  if (snapshot) {
    if (snapshot.tenant !== tenant || snapshot.tenancy !== tenancy || service.snapshot !== snapshot
      || ![snapshot, tenancy, tenant, tenant?.public, tenant?.private].every(Object.isFrozen))
      throw new Error('Changed or mutable snapshot')
    if (!ids.has(snapshot))
      ids.set(snapshot, randomUUID())
  }
  const headers = event.req.headers
  return {
    id: tenant?.id ?? null,
    state: tenancy?.reserved ? 'reserved' : tenancy?.state ?? null,
    host: tenancy?.host ?? null,
    real: tenancy?.overridden?.host ?? null,
    authority: snapshot?.authority,
    scheme: snapshot?.scheme,
    snapshot: snapshot && ids.get(snapshot),
    service: service?.id ?? null,
    visitor: event.context.visitor ?? null,
    cookie: headers.get('cookie'),
    authorization: headers.get('authorization'),
    explicit: headers.get('x-app'),
  }
}
