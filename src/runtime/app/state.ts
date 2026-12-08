import { useState } from '#app'
import type { Ref } from 'vue'
import type { TenancyState } from '../shared/types'

/**
 * The tenant state shared by the server render and the browser. `null` until
 * the tenant is resolved: on the server by the middleware, in the browser by
 * the hydrated payload or a request to the tenant endpoint.
 */
export function useTenancyState(): Ref<TenancyState | null> {
  return useState<TenancyState | null>('nuxt-tenancy', () => null)
}
