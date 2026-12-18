import nitro from '#nuxt-tenancy/nitro'
import { trace } from '../state'

// Record each time Nitro asks the module for a key, without holding any
// request in the wrapper the rule keeps.
export default ({ hooks }) => {
  hooks.hook('error', (_error, context) => {
    if (context?.tags?.includes('response'))
      trace.push('response-error')
  })
  const { setCacheKey } = nitro
  nitro.setCacheKey = (event, cache, getKey) => setCacheKey(event, cache, (cached) => {
    trace.push('key')
    return getKey(cached)
  })
}
