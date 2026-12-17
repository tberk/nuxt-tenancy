import { counts, gate } from '../state'

export default defineEventHandler(async (event) => {
  const tenant = getTenant(event)?.id
  const run = ++counts.handlers
  if (gate.holdNext) {
    gate.holdNext = false
    await new Promise<void>((resolve) => {
      gate.release = resolve
    })
  }
  return { tenant, run }
})
