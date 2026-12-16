import { defineEventHandler, getRequestHeader } from 'nuxt/server'

// What an internal call sees: its tenant and the host it arrived with.
export default defineEventHandler(event => ({
  tenant: getTenant(event)?.id ?? null,
  state: getTenancy(event)?.state ?? null,
  host: getRequestHeader(event, 'host') ?? null,
  proto: getRequestHeader(event, 'x-forwarded-proto') ?? undefined,
}))
