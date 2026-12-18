import { AsyncLocalStorage } from 'node:async_hooks'
import nitro from '#nuxt-tenancy/nitro'
import { trace } from '../state'

// Damage the real transport without replacing admission or the helper.
export default () => {
  const detached = AsyncLocalStorage.snapshot()
  const send = nitro.fetch
  nitro.fetch = (path, init, context, origin) => {
    const headers = new Headers(init.headers)
    const fault = headers.get('x-fault')
    headers.delete('x-fault')
    if (fault === 'bypass')
      return Promise.resolve(new Response('Unexpected early response'))
    if (fault === 'unmarked')
      headers.delete('x-nuxt-tenancy-require-pin')
    if (fault === 'forwarded')
      headers.set('x-forwarded-host', 'globex.localhost')
    if (fault === 'host')
      headers.set('host', 'other.localhost')
    if (fault === 'scheme')
      headers.set('x-forwarded-proto', 'https')
    if (fault === 'protocol')
      origin = { ...origin, scheme: origin.scheme === 'https' ? 'http' : 'https' }
    if (fault === 'path')
      path = '/app/api/target'
    if (fault === 'query')
      path += '&other=1'
    if (fault === 'different')
      context[Object.getOwnPropertySymbols(context)[0]!] = {}
    if (fault === 'missing' || fault === 'lost')
      context = {}
    const dispatch = () => {
      trace.push('dispatch')
      return send(path, { ...init, headers: new Headers(headers), method: fault === 'method' ? 'POST' : init.method }, { ...context }, origin)
    }
    if (!fault)
      return dispatch()
    const result = fault === 'lost' || fault === 'orphan'
      ? detached(dispatch)
      : fault === 'replay' ? dispatch().then(dispatch) : dispatch()
    // Assert the target itself stopped, independently of the caller's
    // fallback for an unconsumed binding.
    return result.then((response) => {
      if (response.status !== 404 || response.headers.get('cache-control') !== 'no-store')
        throw new Error('Target accepted a damaged binding')
      return response
    })
  }
}
