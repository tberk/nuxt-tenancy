import { trace } from './state'

export type Address = { domain: string } | { subdomain: string }
export interface Row { id: string, primary?: Address }

// Replace entire rows so an outstanding read retains its original answer.
export const rows = new Map<string, Row | 'failure' | null>()
export const policy = { enabled: true, path: null as string | null }
export class ResolverFailure extends Error {}
export const holds = new Set<string>()
export const waiting = new Map<string, () => void>()

export async function checkpoint(name: string) {
  if (holds.delete(name))
    await new Promise<void>(resolve => waiting.set(name, resolve))
}

export async function resolve({ host }: { host: string }) {
  trace.push('lookup:' + host)
  const row = rows.get(host)
  await checkpoint(host)
  if (row === 'failure')
    throw new ResolverFailure('private resolver diagnostic')
  return row ?? null
}

// Adapt only ordinary admission to 0.6's positional resolver and cache.
export default defineTenantResolver({
  cache: { maxAge: 300, unknownMaxAge: 300 },
  resolve: host => resolve({ host }),
})
