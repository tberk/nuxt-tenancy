import { useServerHooks } from 'nuxt/server'
import { counts, trace } from '../state'

export default () => {
  const hooks = useServerHooks()
  hooks.hook('tenancy:resolved', () => {
    counts.resolved++
    trace.push('resolved')
  })
  hooks.hook('tenancy:unknown', () => {
    counts.unknown++
    trace.push('unknown')
  })
  hooks.hook('render:html', () => {
    counts.renders++
    trace.push('render')
  })
}
