import { createError, defineEventHandler } from 'nuxt/server'
import { OUT_OF_SCOPE_KEY } from '../shared/scope'

/**
 * Answers a request that is outside the scope of its `tenancy` route rule
 * with a 404. The module's first middleware found that out and left the path
 * on the request. This one is the last server middleware, so the request has
 * passed everything that a request for a URL with no page and no server route
 * passes before Nuxt answers its 404, and it stops here, before the route's
 * own handler.
 *
 * The 404 is worded like that one, so the two answers are alike.
 */
export default defineEventHandler((event) => {
  const context = event.context as Record<string, unknown>
  const path = context[OUT_OF_SCOPE_KEY]
  if (typeof path !== 'string')
    return
  // A request of a tenant in the path is handled a second time with the same
  // context on Nitro v2, and has been answered by then.
  context[OUT_OF_SCOPE_KEY] = undefined
  throw createError({ status: 404, statusText: `Page not found: ${path}`, data: { path } })
})
