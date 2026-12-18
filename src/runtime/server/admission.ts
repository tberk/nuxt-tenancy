import type { RequestEvent } from 'nuxt/server'
import type { Protocol } from '../shared/host'
import type { Resolved } from './resolver'
import type { TenancyEvent } from './types'

export interface Snapshot {
  result: Resolved
  authority: string
  scheme: Protocol
}

const admitted = new WeakMap<object, Snapshot>()

// Context identity survives Nuxt's event wrappers, but not a shallow copy.
export function admitCaller(event: RequestEvent, result: Resolved, scheme: Protocol) {
  if (result.rawHost)
    admitted.set(event.context, { result, authority: result.rawHost, scheme })
}

export function getAdmission(event: TenancyEvent) {
  return admitted.get(event.context)
}
