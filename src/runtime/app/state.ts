import { useNuxtApp } from '#app'
import { computed } from 'vue'
import type { ComputedRef, ShallowRef } from 'vue'
import type { RouteLocationNormalized } from 'vue-router'
import type { TenancyState } from '../shared/types'

export type Bootstrap
  = | { status: 'pending' | 'skipped' | 'failed' }
    | { status: 'resolved', state: TenancyState }

export interface DocumentTenancy {
  mock: boolean
  bootstrap: ShallowRef<Bootstrap>
  current: ComputedRef<Bootstrap>
  ignored: (path: string) => boolean
  enter: (to: RouteLocationNormalized) => void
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
  const { current } = useDocumentTenancy()
  return computed(() => current.value.status === 'resolved' ? current.value.state : null)
}
