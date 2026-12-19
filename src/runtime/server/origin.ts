import { hostOrigin, parseAuthority } from '../shared/host'
import type { Protocol } from '../shared/host'
import { matchHost } from '../shared/resolve'

/** Links and canonical origins share scheme and port only within the same root or host. */
export function destinationOrigin(host: string, roots: string[], snapshot?: { authority: string, scheme: Protocol }) {
  const request = snapshot && parseAuthority(snapshot.authority)
  const root = matchHost(host, roots).rootDomain
  const local = snapshot && request && (request.host === host || (root && matchHost(request.host, roots).rootDomain === root))
  return local ? hostOrigin(host, snapshot.scheme, request.port) : hostOrigin(host, 'https', null)
}
