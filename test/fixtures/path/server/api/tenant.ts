import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler((event) => {
  const tenancy = getTenancy(event)
  return {
    tenant: getTenant(event)?.id ?? null,
    prefix: tenancy?.state === 'tenant' ? tenancy.pathPrefix ?? null : null,
    path: event.url?.pathname,
    hooked: event.context.hooked ?? null,
  }
})
