import { rows } from '../db'

// Change a row, then drop it from the resolver cache as an app would.
export default defineEventHandler(async (event) => {
  const { key, row, invalidate } = await readBody<{ key: string, row: null | { id: string, public: { name: string } }, invalidate?: { id: string } | { host: string } }>(event)
  rows[key] = row
  if (invalidate)
    await invalidateTenantLookup(invalidate)
  return { ok: true }
})
