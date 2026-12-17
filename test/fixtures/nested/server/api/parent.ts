import { defineEventHandler, getQuery, serverFetch } from 'nuxt/server'
import { tenantFetch } from '../pin'
import type { Fault } from '../pin'
import { inspect } from '../inspect'

export default defineEventHandler(async (event) => {
  const { path = '/api/tenant', mode, fault } = getQuery(event)
  event.context.visitor = 'parent'
  const before = inspect(event)
  const headers = {
    'host': 'other.localhost',
    'x-forwarded-host': 'other.localhost',
    'x-forwarded-proto': 'ftp',
    'x-app': 'explicit',
  }
  let response: Response
  try {
    if (mode === 'ordinary')
      response = await serverFetch(event, '/api/tenant', { headers: { host: before.authority! } })
    else if (mode === 'unbound')
      response = await serverFetch(event, '/api/target')
    else
      response = await tenantFetch(event, String(path), { headers, forwardHeaders: mode !== 'strip' }, fault as Fault)
  }
  catch (error) {
    if (!(error instanceof TypeError))
      throw error
    return { before, after: inspect(event), rejected: error.message }
  }
  const body = await response.text()
  return {
    before, after: inspect(event),
    status: response.status,
    location: response.headers.get('location'),
    cache: response.headers.get('cache-control'),
    scanned: response.headers.get('x-rescan'),
    body: response.ok ? JSON.parse(body) : body,
  }
})
