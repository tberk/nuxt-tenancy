import { defineEventHandler, getQuery, matchRouteRules, useRuntimeConfig } from 'nuxt/server'

export default defineEventHandler((event) => {
  const path = String(getQuery(event).path)
  return {
    instance: useRuntimeConfig().instance,
    page: matchRouteRules(path),
    payload: matchRouteRules(path + '/_payload.json'),
  }
})
