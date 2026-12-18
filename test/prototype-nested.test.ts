import { randomUUID } from 'node:crypto'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'
import { control, fixture } from './prototype'

const shop = 'shop.localhost'

async function parent(query: Record<string, string> = {}, host = shop, headers: Record<string, string> = {}) {
  const res = await fetchWithHost('/app/api/parent?' + new URLSearchParams(query), host, { headers })
  expect(res.status, res.body.slice(0, 500)).toBe(200)
  expect(res.headers['x-child']).toBeUndefined()
  const result = JSON.parse(res.body)
  expect(result.after).toEqual(result.before)
  return result
}

function credentials(id: string) {
  return { cookie: `session=${id}`, authorization: `Bearer ${id}` }
}

async function probe(phase: string) {
  const { major } = await control('instance')
  const scanned = phase === 'rescan' ? ['rescan', 'middleware'] : ['middleware']
  const admitted = ['resolved', ...scanned]
  const caller = ['lookup', ...admitted]
  const target = [...admitted, 'target']
  async function check(label: string, ...expected: string[]) {
    expect(await control('trace'), `${phase} ${label}`).toEqual(expected)
  }

  await control('reset')
  for (const owner of ['acme', 'globex']) {
    const host = `${owner}.localhost`
    const page = await fetchWithHost('/app/', host, { headers: { accept: 'text/html', ...credentials('ssr') } })
    expect(page.status).toBe(200)
    const summary = page.body.match(/<p>(.*?)<\/p>/)?.[1]?.replaceAll('&quot;', '"')
    expect(JSON.parse(summary!)).toEqual({
      owners: [owner, owner, owner],
      independent: true,
      services: 3,
      forwarded: [true, true, true, true],
      skipped: [null, null, null],
      plain: [false, false, major === 2 ? 'localhost' : null],
      intact: true,
    })
    expect(page.body).not.toContain('Bearer ssr')
    await check('SSR', 'lookup', ...admitted, 'lookup', ...target, 'lookup', ...target,
      ...scanned, 'target', ...scanned, 'target', 'render')

    const auth = credentials(owner)
    const ordinary = await parent({ mode: 'ordinary' }, host, auth)
    expect(ordinary.body).toMatchObject({ id: owner, ...auth, visitor: null })
    expect(ordinary.body.snapshot).not.toBe(ordinary.before.snapshot)
    expect(ordinary.body.service).not.toBe(ordinary.before.service)
    await check('serverFetch', ...caller, 'lookup', ...target)

    const unbound = await parent({ mode: 'unbound' }, host, auth)
    if (major === 2) {
      expect(unbound.body).toMatchObject({ state: 'apex', host: 'localhost', ...auth })
      await check('default host', ...caller, ...admitted, 'target')
    }
    else {
      expect(unbound).toMatchObject({ status: 404, body: 'Not Found' })
      await check('absent host', ...caller, 'unknown')
    }

    for (const mode of ['default', 'strip']) {
      const result = await parent({ mode }, 'proxy.localhost', {
        ...auth,
        'x-forwarded-host': `other.localhost, ${host}:8443`,
        'x-forwarded-proto': 'https',
        'x-tenant': 'forged',
      })
      expect(result.before).toMatchObject({ id: owner, host, authority: `${host}:8443`, scheme: 'https', ...auth })
      expect(result.body).toEqual({
        ...result.before, visitor: null, service: expect.any(String), explicit: 'explicit',
        ...(mode === 'strip' ? { cookie: null, authorization: null } : auth),
      })
      expect(result.body.service).not.toBe(result.before.service)
      expect(result.scanned).toBe(phase === 'rescan' ? 'yes' : null)
      await check(mode, ...caller, 'dispatch', ...target)
    }

    const explicit = await parent({ mode: 'explicit' }, host, auth)
    expect(explicit.body).toMatchObject({
      id: owner, snapshot: explicit.before.snapshot, authorization: 'Bearer app',
      cookie: 'nuxt-tenancy-override=host%3Dother.localhost',
    })
    await check('explicit credentials', ...caller, 'dispatch', ...target)

    const denied = await parent({ path: '/api/apex' }, host)
    expect(denied).toMatchObject({ status: 404, cache: 'no-store', body: 'Not Found', scanned: null })
    await check('scope', ...caller, 'dispatch')

    const redirect = await parent({ path: '/api/redirect' }, host, auth)
    expect(redirect).toMatchObject({ status: 307, location: '/app/api/target' })
    await check('manual redirect', ...caller, 'dispatch', ...admitted, 'redirect')
  }

  const simulated = await parent({ mode: 'strip' }, shop, { cookie: 'nuxt-tenancy-override=host%3Dglobex.localhost' })
  const effective = phase === 'build' ? 'acme' : 'globex'
  expect(simulated.body).toMatchObject({
    id: effective, authority: shop, real: phase === 'build' ? null : shop,
    cookie: null, snapshot: simulated.before.snapshot,
  })
  await check('simulation', ...caller, 'dispatch', ...target)
  for (const mode of ['method', 'body', 'list', 'redirect', 'signal', 'query', 'array']) {
    const invalid = await parent({ mode })
    expect(invalid.rejected).toContain('tenantFetch()')
    await check(mode, ...caller)
  }

  for (const [host, state] of [['localhost', 'apex'], ['admin.localhost', 'reserved']] as const) {
    const allowed = await parent({ path: '/api/target' }, host)
    expect(allowed.body).toMatchObject({ state, id: null, snapshot: allowed.before.snapshot })
    await check(state, ...admitted, 'dispatch', ...admitted, 'target')
    const denied = await parent({ path: '/api/cached' }, host)
    expect(denied.status).toBe(404)
    await check('tenant only', ...admitted, 'dispatch')
  }

  const excluded = await fetchWithHost('/app/api/skip/parent', shop)
  expect(JSON.parse(excluded.body)).toMatchObject({
    before: { id: null, state: null, service: null }, rejected: expect.stringContaining('requires an admitted'),
  })
  await check('excluded caller', ...scanned)
  const unknown = await fetchWithHost('/app/api/parent', 'unknown.localhost')
  expect(unknown.status).toBe(404)
  await check('unknown caller', 'lookup', 'unknown')

  // Prove both rules intercept real requests before testing refusal.
  const proxy = await fetchWithHost('/app/api/proxy/target', shop)
  expect(JSON.parse(proxy.body).id).toBe('acme')
  await check('proxy', 'lookup', ...admitted, 'target')
  const early = await fetchWithHost('/app/api/early', shop)
  expect(early.status).toBe(307)
  await check('early redirect')
  const asset = await fetchWithHost('/app/public.txt', shop)
  expect(asset.body).toBe('public')
  await check('public file')
  for (const path of [
    '/api/early', '/api/proxy/target', '/api/skip', '/api/skip/parent', '/public.txt', '/api/control',
    '/app/api/tenant', '/api/missing', '/api/file', '/api/write', '/api/dynamic/id', 'https://other.localhost',
    '//other.localhost', '/api/../target', '/api/%2ftarget', '/api/target#hash', '/api//target',
    '/api/target/', '/api/target?x=%2F', '/api/target?x=1?y=2', '/api/target?x=1#hash', '/api/target\\foo',
  ]) {
    const result = await parent({ path }, shop, credentials('acme'))
    expect(result.rejected, path).toContain('tenantFetch()')
    await check(path, ...caller)
  }

  // Compare a real fill and hit. The hook must still bind a fresh service
  // before Nitro even reads the entry. Corrupt handoffs against the warm URL.
  const path = `/api/cached?phase=${phase}`
  const hit = [...caller, 'dispatch', ...admitted, 'key', 'read']
  const fill = await parent({ path })
  expect(fill.body).toEqual({ tenant: 'acme', run: 1 })
  await check('fill', ...hit, 'handler', 'write')
  expect((await parent({ path })).body).toEqual(fill.body)
  await check('hit', ...hit)
  const forged = await fetchWithHost('/app' + path, shop, { headers: { 'x-nuxt-tenancy-require-pin': '1' } })
  expect(forged.status).toBe(404)
  expect(forged.headers['cache-control']).toBe('no-store')
  await check('forged marker')
  const bypass = await parent({ path, fault: 'bypass' })
  expect(bypass).toMatchObject({ status: 404, cache: 'no-store', body: 'Not Found' })
  await check('bypass', ...caller)
  for (const fault of ['forwarded', 'lost', 'unmarked', 'missing', 'orphan', 'different', 'path', 'query', 'method', 'host', 'scheme', 'protocol', 'replay']) {
    const failed = await parent({ path, fault })
    expect(failed, fault).toMatchObject({ status: 404, cache: 'no-store', body: 'Not Found', scanned: null })
    await check(fault, ...(fault === 'replay' ? hit : caller), 'dispatch')
  }

  await control('move')
  const moved = await parent({ path })
  expect(moved.body).toEqual({ tenant: 'globex', run: 2 })
  await check('new owner fill', ...caller, 'dispatch', ...admitted, 'key', 'read', 'handler', 'write')
  expect((await parent({ path })).body).toEqual(moved.body)
  await check('new owner hit', ...hit)

  // Keep the first same-host lookup pending while B finishes two ordinary
  // lookups. Then pause inside a pinned target, change owners and have that
  // target issue both kinds of grandchild dispatch.
  for (const pending of ['lookup', 'target']) {
    await control('reset')
    if (pending === 'lookup')
      await control('hold')
    const first = parent({ path: pending === 'lookup' ? '/api/tenant' : '/api/chain' }, shop, credentials('acme'))
    try {
      await expect.poll(async () => (await control()).pending, { timeout: 5000 }).toBe(true)
      await check(pending, ...(pending === 'lookup' ? ['lookup'] : [...caller, 'dispatch', ...admitted]))
      await control('move')
      const mode = pending === 'lookup' ? 'ordinary' : 'default'
      const second = await parent({ mode }, shop, credentials('globex'))
      expect(second.body).toMatchObject({ id: 'globex', ...credentials('globex') })
      expect(second.body.snapshot === second.before.snapshot).toBe(mode === 'default')
      await check('concurrent owner', ...caller, mode === 'ordinary' ? 'lookup' : 'dispatch', ...target)
    }
    finally {
      await control('release')
    }
    const { before, body } = await first
    expect(before).toMatchObject({ id: 'acme', ...credentials('acme') })
    const same = { id: 'acme', snapshot: before.snapshot, record: before.record, ...credentials('acme'), visitor: null }
    if (pending === 'lookup') {
      expect(body).toMatchObject(same)
      await check('original lookup', ...admitted, 'dispatch', ...target)
    }
    else {
      expect(body.before).toMatchObject(same)
      expect(body.after).toEqual(body.before)
      expect(body.pinned).toMatchObject(same)
      expect(body.ordinary).toMatchObject({ id: 'globex', ...credentials('acme') })
      expect(body.ordinary.snapshot).not.toBe(before.snapshot)
      expect(new Set([before.service, body.before.service, body.pinned.service, body.ordinary.service]).size).toBe(4)
      await check('grandchildren', 'dispatch', ...target, 'lookup', ...target)
    }
  }
}

for (const dev of [false, true]) {
  describe(`nested requests in ${dev ? 'development' : 'a Node build'}`, async () => {
    const rootDir = fileURLToPath(new URL(`./.tmp/nested-${randomUUID()}`, import.meta.url))
    beforeAll(async () => {
      for (const dir of [fixture, join(fixture, '../nested')]) {
        await cp(dir, rootDir, {
          recursive: true,
          filter: path => !['.nuxt', '.output', 'node_modules'].includes(basename(path)),
        })
      }
      await mkdir(join(rootDir, 'server/public'))
      await mkdir(join(rootDir, 'public/api'), { recursive: true })
      await writeFile(join(rootDir, 'public/api/file'), 'public')
      await mkdir(join(rootDir, 'server/api/dynamic'))
      await mkdir(join(rootDir, 'server/api/proxy'))
      for (const path of ['file', 'early', 'proxy/target', 'write.post', 'dynamic/[id]'])
        await writeFile(join(rootDir, 'server/api', path + '.ts'), 'export default defineEventHandler(() => ({ unexpected: true }))')
      await writeFile(join(rootDir, 'public/public.txt'), 'public')
      await cp(join(fixture, '../isolation/server/plugins/observe-key.ts'), join(rootDir, 'server/plugins/observe-key.ts'))
    })
    afterAll(() => rm(rootDir, { recursive: true, force: true }))
    await setup({ rootDir, dev, nuxtConfig: { app: { baseURL: dev ? '/app/' : '/app' } } })

    it('separates ordinary events from single-use pinned dispatches', async () => {
      const nuxt = useTestContext().nuxt!
      if (!dev) {
        await assertBuild(nuxt.options.nitro.output!.dir!)
        return probe('build')
      }
      await nuxt.close()
      const instance = await control('instance')
      expect(instance.id).toBeTruthy()
      if (process.env.EXPECTED_NITRO_VERSION)
        expect(instance.major).toBe(Number(process.env.EXPECTED_NITRO_VERSION.split('.')[0]))
      await probe('dev')
      await writeFile(join(rootDir, 'server/api/added.get.ts'), 'export { default } from \'./target\'')
      await writeFile(join(rootDir, 'server/middleware/00-rescan.ts'), `
        import { defineEventHandler } from 'nuxt/server'
        import { trace } from '../state'
        export default defineEventHandler((event) => {
          if (new URL(event.req.url).pathname !== '/app/api/control')
            trace.push('rescan')
          event.res.headers.set('x-rescan', 'yes')
        })
      `)
      await expect.poll(async () => (await fetchWithHost('/app/api/live', shop)).headers['x-rescan'], { timeout: 20_000 }).toBe('yes')
      expect(await control('instance')).toEqual(instance)
      await probe('rescan')
      const added = await parent({ path: '/api/added?tag=a&tag=b' }, 'globex.localhost')
      expect(added.body).toMatchObject({ id: 'globex', snapshot: added.before.snapshot })
    }, 60_000)
  })
}
