import { counts, gate, trace } from '../state'

export default defineEventHandler(async (event) => {
  const tenant = getTenant(event)?.id
  const run = ++counts.handlers
  trace.push('handler')
  if (gate.holdNext) {
    gate.holdNext = false
    await new Promise<void>((resolve) => {
      gate.release = resolve
    })
  }
  return { tenant, run }
})
