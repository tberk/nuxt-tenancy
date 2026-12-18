import nitro from '#nuxt-tenancy/nitro'
import { rows } from '../db'

type Event = Parameters<typeof getTenant>[0]
let fills = 0

async function load(event: Event, key: string) {
  const fill = ++fills
  await new Promise(resolve => setTimeout(resolve, 10))
  return { tenant: requireTenant(event).id, key, fill }
}

const standard = defineTenantCachedFunction(load, { name: 'standard', maxAge: 60 })
const custom = defineTenantCachedFunction(load, { name: 'custom', maxAge: 60, getKey: async (_, key) => key })

export default defineEventHandler(async (event) => {
  const { as, action, key = 'report' } = getQuery(event) as Record<string, string>
  const base = '/data//isolation:'
  const item = '/history//2026::entry?version'
  const request = useTenantStorage(event, base)
  const name = tenantStorageKey(event, base, item)
  const id = requireTenant(event).id
  if (action === 'write') {
    // Write the transaction key directly, then read it through tenant storage.
    await nitro.useStorage().setItem(name, id)
    await nitro.useStorage().setItem(name + '$', { owner: id })
    await request.setItem('history2:keep', id)
    await request.setItem('remove', id)
  }
  if (action === 'remove')
    await request.removeItem('remove')
  if (action === 'partial')
    await request.clear('history')
  if (action === 'clear')
    await request.clear()
  if (as) {
    return runWithTenant(rows[as]!, async () => {
      const job = useTenantStorage(base)
      const [eventDefault, jobDefault, eventCustom, jobCustom] = await Promise.all([
        standard(event, key), standard(undefined, key), custom(event, key), custom(undefined, key),
      ])
      return {
        names: [tenantStorageKey(event, base, item), tenantStorageKey(base, item)],
        values: [await useTenantStorage(event, base).getItem(item), await job.getItem(item)],
        standard: [eventDefault, jobDefault],
        custom: [eventCustom, jobCustom],
      }
    })
  }
  return {
    name,
    has: await request.hasItem(item),
    value: await request.getItem(item),
    meta: (await request.getMeta(item)).owner ?? null,
    keys: (await request.getKeys()).sort(),
    history: await request.getKeys('history'),
    keep: await request.getItem('history2:keep'),
    remove: await request.getItem('remove'),
  }
})
