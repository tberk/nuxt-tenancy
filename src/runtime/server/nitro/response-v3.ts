import type { RequestEvent, ServerHookable } from 'nuxt/server'

// h3 v2 applies route-rule headers after middleware returns, including to
// error responses. Restore no-store for bootstrap and admission failures.
const uncached = new WeakSet<object>()

export function markNoStore(event: RequestEvent): void {
  uncached.add(event.context)
}

type Hooks = ServerHookable<{ response: (response: Response, event: RequestEvent) => void }>

export default function ({ hooks }: { hooks: Hooks }) {
  hooks.hook('response', (response, event) => {
    if (uncached.has(event.context))
      response.headers.set('cache-control', 'no-store')
  })
}
