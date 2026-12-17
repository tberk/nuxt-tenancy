import { appendFileSync } from 'node:fs'
import { defineEventHandler, useRuntimeConfig } from 'nuxt/server'
import { stripBase } from '../../../../src/runtime/shared/scope'

export default defineEventHandler((event) => {
  const path = stripBase(new URL(event.req.url).pathname, '/app/')
  const { setupLog } = useRuntimeConfig(event)
  event.context.recordSetup = (name: string) => appendFileSync(setupLog, path + '|' + name + '\n')
})
