import { defineEventHandler, getRequestHeader, getRequestProtocol, getRequestURL } from 'nuxt/server'

export default defineEventHandler(event => ({
  tenant: getTenant(event)?.id ?? null,
  scheme: getRequestHeader(event, 'x-forwarded-proto'),
  protocol: getRequestProtocol(event),
  origin: getRequestURL(event).origin,
  render: Math.random().toString(36).slice(2),
}))
