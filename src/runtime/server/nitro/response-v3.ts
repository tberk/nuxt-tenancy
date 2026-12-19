import type { RequestEvent, ServerHookable } from 'nuxt/server'
import { mergeVary } from '../../shared/cache'
import { getPublicVary } from '../cache'

// h3 v2 applies route-rule headers after middleware returns, including to
// error responses. Restore no-store for bootstrap, admission and verification failures.
const uncached = new WeakSet<object>()
const verified = new WeakMap<object, Set<string>>()

export function markNoStore(event: Pick<RequestEvent, 'context'>): void {
  uncached.add(event.context)
}

export function protectPrimaryRedirect(event: Pick<RequestEvent, 'context'>, url: string): void {
  // Only a matching rule can overwrite the app's no-store. Without staged
  // headers h3 can pass an immutable Response.redirect() to the hook.
  const rules = event.context.routeRules as { headers?: Record<string, string> } | undefined
  if (!rules?.headers || !Object.keys(rules.headers).some(key => key.toLowerCase() === 'cache-control'))
    return
  let urls = verified.get(event.context)
  if (!urls) {
    urls = new Set()
    verified.set(event.context, urls)
  }
  urls.add(url)
}

function isPrimaryRedirect(response: Response, event: RequestEvent) {
  const urls = verified.get(event.context)
  return urls && [301, 302, 303, 307, 308].includes(response.status) && urls.has(response.headers.get('location') ?? '')
}

type Hooks = ServerHookable<{ response: (response: Response, event: RequestEvent) => void }>

export default function ({ hooks }: { hooks: Hooks }) {
  hooks.hook('response', (response, event) => {
    if (uncached.has(event.context) || isPrimaryRedirect(response, event))
      response.headers.set('cache-control', 'no-store')
    // Nitro lists a cached rule's own headers. Add those of this request.
    const vary = getPublicVary(event)
    if (vary)
      response.headers.set('vary', mergeVary(response.headers.get('vary'), vary))
  })
}
