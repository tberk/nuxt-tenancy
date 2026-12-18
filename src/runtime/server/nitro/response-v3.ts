import type { RequestEvent, ServerHookable } from 'nuxt/server'
import { mergeVary } from '../../shared/cache'
import { getPublicVary } from '../cache'

// h3 v2 applies route-rule headers after middleware returns, including to
// error responses. Restore no-store for bootstrap, admission and verification failures.
const uncached = new WeakSet<object>()

export function markNoStore(event: Pick<RequestEvent, 'context'>): void {
  uncached.add(event.context)
}

type Hooks = ServerHookable<{ response: (response: Response, event: RequestEvent) => void }>

export default function ({ hooks }: { hooks: Hooks }) {
  hooks.hook('response', (response, event) => {
    if (uncached.has(event.context))
      response.headers.set('cache-control', 'no-store')
    // Nitro lists a cached rule's own headers. Add those of this request.
    const vary = getPublicVary(event)
    if (vary)
      response.headers.set('vary', mergeVary(response.headers.get('vary'), vary))
  })
}
