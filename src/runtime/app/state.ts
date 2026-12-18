import { useNuxtApp } from '#app'
import { computed } from 'vue'
import type { ComputedRef, ShallowRef } from 'vue'
import type { TenancyState } from '../shared/types'

export type Bootstrap
  = | { status: 'pending' | 'skipped' | 'failed' }
    | { status: 'resolved', state: TenancyState }

export interface DocumentTenancy {
  mock: boolean
  bootstrap: ShallowRef<Bootstrap>
  current: ComputedRef<Bootstrap>
  ignored: (path: string) => boolean
  ready: () => Promise<void> | undefined
}

// One binding per Nuxt app, also shared by the separately built test helper.
// Only the public snapshot crosses the wire. Neither clearing Nuxt state nor
// loading a route payload may replace a document's owner.
export const documentKey = Symbol.for('nuxt-tenancy:document')

export function useDocumentTenancy(): DocumentTenancy {
  return (useNuxtApp() as unknown as { [documentKey]: DocumentTenancy })[documentKey]
}

export function useTenancyState() {
  const { current, bootstrap, ignored } = useDocumentTenancy()
  // Both Nuxt routers set _middlewareTo while running the route middleware.
  // Only readers created there should see the destination before it commits.
  // The minimal router runs no afterEach on cancellation.
  const app = useNuxtApp()
  const to = import.meta.client && app._processingMiddleware ? app._middlewareTo : undefined
  return computed(() => {
    let value = current.value
    if (to && app._middlewareTo === to && 'path' in to && typeof to.path === 'string')
      value = ignored(to.path) ? { status: 'skipped' } : bootstrap.value
    return value.status === 'resolved' ? value.state : null
  })
}
