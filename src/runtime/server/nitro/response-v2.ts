import { mergeVary } from '../../shared/cache'
import { getPublicVary } from '../cache'

interface NodeEvent {
  context: object
  node: { res: {
    headersSent: boolean
    getHeader: (name: string) => number | string | string[] | undefined
    setHeader: (name: string, value: string) => void
  } }
}

interface Hooks {
  hook: (name: 'beforeResponse', handler: (event: NodeEvent) => void) => void
}

// Nitro v2 keys a cached route by `varies` without telling other caches.
// Name every request header the selected response depends on.
export default function ({ hooks }: { hooks: Hooks }) {
  hooks.hook('beforeResponse', (event) => {
    const vary = getPublicVary(event)
    const { res } = event.node
    if (vary && !res.headersSent)
      res.setHeader('vary', mergeVary([res.getHeader('vary')].flat().filter(value => value !== undefined).join(', '), vary))
  })
}
