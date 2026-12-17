import { randomUUID } from 'node:crypto'
import { useServerHooks } from 'nuxt/server'
import { admitted } from '../pin'

export default () => {
  useServerHooks().hook('tenancy:resolved', ({ event, tenancy, tenant }) => {
    if (event.req.headers.has('x-prototype-require-pin'))
      throw new Error('Leaked dispatch marker')
    const snapshot = admitted.get(event.context)
    if (snapshot?.tenant !== tenant || snapshot.tenancy !== tenancy || event.context.service)
      throw new Error('Wrong hook binding')
    event.context.service = { id: randomUUID(), snapshot }
  })
}
