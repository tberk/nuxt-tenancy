import { defineEventHandler, getQuery, serverFetch } from 'nuxt/server'
import { inspect } from '../inspect'

export default defineEventHandler(async (event) => {
  const { path = '/api/tenant', mode, fault } = getQuery(event)
  event.context.visitor = 'parent'
  const before = inspect(event)
  const headers = {
    'host': 'other.localhost',
    'x-forwarded-host': 'other.localhost',
    'x-forwarded-proto': 'ftp',
    'forwarded': 'host=other.localhost',
    'x-nuxt-tenancy-override': 'host=other.localhost',
    'x-app': 'explicit',
    'x-fault': String(fault ?? ''),
  }
  let response: Response
  try {
    if (mode === 'ordinary')
      response = await serverFetch(event, '/api/tenant', { headers: { host: before.authority! } })
    else if (mode === 'unbound')
      response = await serverFetch(event, '/api/target')
    else {
      const init = { headers, forwardHeaders: mode !== 'strip' && mode !== 'explicit' }
      if (mode === 'explicit')
        Object.assign(headers, { cookie: 'nuxt-tenancy-override=host%3Dother.localhost', authorization: 'Bearer app' })
      if (mode === 'method')
        Object.assign(init, { method: 'POST' })
      if (mode === 'body')
        Object.assign(init, { body: 'data' })
      if (mode === 'list')
        Object.assign(init, { forwardHeaders: ['cookie'] })
      if (mode === 'redirect')
        Object.assign(init, { redirect: 'follow' })
      if (mode === 'signal')
        Object.assign(init, { signal: AbortSignal.abort() })
      if (mode === 'query')
        Object.assign(init, { query: { page: 1 } })
      response = await tenantFetch(event, String(path), mode === 'array' ? [] : init)
    }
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
