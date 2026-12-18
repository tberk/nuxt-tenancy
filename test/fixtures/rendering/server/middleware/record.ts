import { defineEventHandler } from 'nuxt/server'
import { trace } from '../state'

export default defineEventHandler((event) => {
  if (!import.meta.prerender)
    event.context.recordSetup = (name: string) => trace.push('setup:' + name)
})
