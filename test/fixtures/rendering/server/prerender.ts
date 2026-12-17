import { appendFileSync } from 'node:fs'
import { defineEventHandler, matchRouteRules, useRuntimeConfig } from 'nuxt/server'
import { getScopePath, stripBase } from '../../../../src/runtime/shared/scope'

export default defineEventHandler((event) => {
  const path = stripBase(new URL(event.req.url).pathname, '/app/')
  const page = getScopePath(path.replace(/\/$/, '') || '/')
  const scope = matchRouteRules(page, 'GET').tenancy
  const { pageScopes: pages, setupLog } = useRuntimeConfig(event)
  event.context.recordSetup = (name: string) => appendFileSync(setupLog, path + '|' + name + '\n')
  if (pages[page] !== 'any' || (scope !== undefined && scope !== 'any')) {
    return new Response('Scoped or unverified page', { status: 403, statusText: 'Scoped or unverified page' })
  }
})
