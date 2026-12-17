import { defineEventHandler } from 'nuxt/server'
import { getOptions } from '../../../../src/runtime/server/options'
import { resolveRequest } from '../../../../src/runtime/server/resolver'
import { stripBase } from '../../../../src/runtime/shared/scope'
import { admit } from './admission'
import { trace } from './state'

export default defineEventHandler(async (event) => {
  event.context.recordSetup = (name: string) => trace.push('setup:' + name)
  if (stripBase(new URL(event.req.url).pathname, '/app/') === '/__nuxt_error') {
    // Nuxt renders a normal page error in a separate event.
    const { tenancy, tenant } = await resolveRequest(event, getOptions(), null)
    event.context.tenancy = tenancy
    event.context.tenant = tenant
    return
  }
  return admit(event)
})
