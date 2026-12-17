import { useServerHooks } from 'nuxt/server'
import { counts } from '../state'

export default () => {
  const hooks = useServerHooks()
  hooks.hook('tenancy:resolved', () => {
    counts.resolved++
  })
  hooks.hook('tenancy:unknown', () => {
    counts.unknown++
  })
  hooks.hook('render:html', () => {
    counts.renders++
  })
}
