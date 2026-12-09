// Work outside a request, as a Nitro task or queue worker runs it: several
// tenants at once, each awaiting between reads.
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

async function work(id: string, delay: number) {
  const seen: (string | null)[] = []
  seen.push(getTenant()?.id ?? null)
  await sleep(delay)
  seen.push(requireTenant().id)
  const storage = useTenantStorage('data')
  await storage.setItem('job', `job of ${id}`)
  await sleep(delay)
  seen.push(getTenant()?.id ?? null)
  // Nested: the inner tenant wins, the outer one comes back after.
  const inner = await runWithTenant('initech', async () => {
    await sleep(1)
    return getTenant()?.id
  })
  const report = await getReport(undefined, 'monthly')
  setTimeout(() => {}, 0)
  return { id, seen, inner, after: getTenant()?.id, job: await storage.getItem('job'), report: report.tenant }
}

export default defineEventHandler(async () => {
  const results = await Promise.all([
    runWithTenant({ id: 'acme', public: { name: 'Acme' } }, () => work('acme', 30)),
    runWithTenant({ id: 'globex', public: { name: 'Globex' } }, () => work('globex', 5)),
    runWithTenant({ id: 'Acme:Corp', public: {} }, () => work('Acme:Corp', 15)),
  ])
  let outside: string | null = null
  try {
    useTenantStorage('data')
  }
  catch (error) {
    outside = (error as Error).message
  }
  return { results, outside, after: getTenant()?.id ?? null }
})
