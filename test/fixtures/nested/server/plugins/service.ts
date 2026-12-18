import { randomUUID } from 'node:crypto'
import { useServerHooks } from 'nuxt/server'
import { trace } from '../state'

export default () => {
  const hooks = useServerHooks()
  // Ordinary requests can shallow-copy application fields on v3.
  hooks.hook('request', (event) => {
    if (event.req.headers.has('x-nuxt-tenancy-require-pin') && (event.context.service || event.context.visitor))
      trace.push('copied parent context')
    delete event.context.service
  })
  hooks.hook('tenancy:resolved', ({ event, tenancy, tenant }) => {
    if (event.req.headers.has('x-nuxt-tenancy-require-pin'))
      throw new Error('Leaked dispatch marker')
    if (event.req.headers.has('x-app') && ['forwarded', 'x-forwarded-host', 'x-nuxt-tenancy-override'].some(name => event.req.headers.has(name)))
      throw new Error('Leaked identity headers')
    if (getTenant(event) !== tenant || getTenancy(event) !== tenancy || event.context.service)
      throw new Error('Wrong hook binding')
    event.context.service = { id: randomUUID(), tenant, tenancy }
  })
}
