import type { RequestEvent } from 'nuxt/server'

let fills = 0
const reports = {
  'report?daily'(event: RequestEvent) {
    return { tenant: requireTenant(event).id, fill: ++fills }
  },
}
const load = reports['report?daily']
const omitted = defineTenantCachedFunction(load, { group: 'omitted', maxAge: 60 })
const optional = defineTenantCachedFunction(load, { group: 'optional', name: undefined, maxAge: 60 })
const named = defineTenantCachedFunction(load, { group: 'named', name: 'daily', maxAge: 60 })

export default defineEventHandler(event => Promise.all([omitted(event), optional(event), named(event)]))
