import { randomUUID } from 'node:crypto'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { setup, startServer, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'
import { control, fixture } from './prototype'

const shop = 'shop.localhost'
const acme = 'acme.localhost'
const globex = 'globex.localhost'
const row = { id: 'acme', primary: { subdomain: 'acme' } }
const directory = { [shop]: row, [acme]: { id: 'acme', primary: { domain: acme } }, [globex]: { id: 'globex' } }
const reads = ['lookup:' + shop, 'lookup:' + acme] as const

async function configure(change: {
  rows?: Record<string, unknown>
  policy?: { enabled?: boolean, path?: string | null }
  clear?: boolean
  hold?: string[]
  release?: string[]
}) {
  const res = await fetchWithHost('/app/api/control', 'localhost', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change),
  })
  expect(res.status, res.body.slice(0, 500)).toBe(200)
}

function request(host = shop, path = '/catalog', method = 'GET', headers = {}) {
  return fetchWithHost('/app' + path, host, { method, headers: { accept: 'text/html', ...headers } })
}

function stayed(res: HostResponse, status = 200) {
  expect(res.headers.location).toBeUndefined()
  expect(res.status, res.body.slice(0, 500)).toBe(status)
}

function rejected(res: HostResponse, method = 'GET') {
  stayed(res, 503)
  expect(res.headers['cache-control']).toBe('no-store')
  expect(res.headers['x-fill']).toBeUndefined()
  expect(res.body).toBe(method === 'HEAD' ? '' : 'Verification failed')
}

function moved(res: HostResponse, url: string) {
  expect(res.status, res.body.slice(0, 500)).toBe(302)
  expect(res.headers.location).toBe(url)
  expect(res.headers['cache-control']).toBe('no-store')
  expect(res.headers['x-fill']).toBeUndefined()
}

async function freshVerification(admitted: string[]) {
  const verified = [...admitted, 'verify', ...reads]
  await configure({ clear: true, rows: { [shop]: 'failure' } })
  const failed = await request()
  stayed(failed, 500)
  expect(failed.headers['cache-control']).toBe('no-store')
  expect(failed.body).toBe('Tenant Resolution Failed')
  await check('lookup:' + shop)
  await configure({ rows: { ...directory, [acme]: null } })
  stayed(await request(acme, '/api/live'), 404)
  await check('lookup:' + acme, 'unknown')
  await configure({ rows: directory })
  stayed(await request(acme, '/api/live'), 404)
  await check('unknown')
  moved(await request(), 'http://acme.localhost/app/catalog')
  await check('lookup:' + shop, ...verified)

  await configure({ clear: true })
  // Demonstrate real memory hits for both hosts before changing the
  // directory without invalidating either entry.
  for (const host of [shop, acme]) {
    for (const cold of [true, false]) {
      const res = await request(host, '/api/live')
      expect(JSON.parse(res.body).tenant).toBe('acme')
      await check(...(cold ? ['lookup:' + host] : []), ...admitted, 'handler')
    }
  }
  moved(await request(shop, '/catalog?sort=new&next=//other.test&secret=private'), 'http://acme.localhost/app/catalog?sort=new')
  await check(...verified)

  // Fail closed on misses, exceptions, owner or primary changes, and a loop.
  for (const change of [
    { [shop]: null }, { [acme]: null },
    { [shop]: 'failure' }, { [acme]: 'failure' },
    { [shop]: { ...row, id: 'globex' } }, { [acme]: { ...row, id: 'globex' } },
    { [shop]: { ...row, id: 'Acme' }, [acme]: { ...row, id: 'Acme' } },
    { [shop]: { id: 'acme' } },
    { [shop]: { id: 'acme', primary: { domain: 'other.localhost' } } },
    { [acme]: { id: 'acme', primary: { domain: 'other.localhost' } } },
    { [acme]: { id: 'acme', primary: { domain: shop } } },
    { [acme]: { id: 'acme', primary: { domain: 'other.localhost' } }, 'other.localhost': { id: 'acme', primary: { domain: shop } } },
  ]) {
    await configure({ rows: { ...directory, ...change } })
    rejected(await request())
    await check(...admitted, 'verify', ...(shop in change ? [reads[0]] : reads))
  }

  // A coordinated move to a new owner still cannot redirect an event
  // admitted as the old owner. A new admission can follow the new primary.
  const movedRows = { [shop]: { id: 'globex', primary: { domain: globex } } }
  await configure({ rows: { ...directory, ...movedRows } })
  rejected(await request())
  await check(...admitted, 'verify', reads[0])
  await configure({ clear: true })
  moved(await request(), 'http://globex.localhost/app/catalog')
  await check('lookup:' + shop, ...admitted, 'verify', 'lookup:' + shop, 'lookup:' + globex)
  stayed(await request(globex, '/catalog?after=move'))
  await check('lookup:' + globex, ...admitted, 'verify', 'key', 'read', 'render', 'write')

  // Relative primaries must be evaluated using the destination's root.
  // The regional target agrees there. An unrelated host cannot select a root.
  const target = 'acme.example.test'
  await configure({ clear: true, rows: {
    [shop]: { id: 'acme', primary: { domain: target } },
    [target]: row,
  } })
  moved(await request(shop + ':4000'), 'https://' + target + '/app/catalog')
  await check('lookup:' + shop, ...admitted, 'verify', 'lookup:' + shop, 'lookup:' + target)
  await configure({ clear: true, rows: {
    [shop]: { id: 'acme', primary: { domain: 'acme.test' } },
    'acme.test': row,
  } })
  rejected(await request())
  await check('lookup:' + shop, ...admitted, 'verify', 'lookup:' + shop, 'lookup:acme.test')
}

async function pendingVerification(admitted: string[]) {
  // Pause *after* admission. Evict the alias, then park ordinary reads of
  // both hosts with valid old answers while verification sees a new owner.
  for (const changed of [shop, acme]) {
    await configure({ clear: true, rows: directory, hold: ['policy'] })
    const document = request()
    const pending: Promise<HostResponse>[] = []
    try {
      await expect.poll(() => control('waiting')).toEqual(['policy'])
      await check('lookup:' + shop, ...admitted, 'verify')
      await configure({ clear: true, hold: [shop, acme] })
      pending.push(request(shop, '/api/live'), request(acme, '/api/live'))
      await expect.poll(() => control('waiting')).toEqual([acme, 'policy', shop])
      expect((await control('trace')).sort()).toEqual([...reads].sort())
      await configure({ rows: { [changed]: { ...row, id: 'globex' } }, release: ['policy'] })
      const result = await Promise.race([document, delay(5000, null, { ref: false })])
      expect(result, 'verification waited for ordinary lookups').not.toBeNull()
      rejected(result!)
      expect(await control('waiting')).toEqual([acme, shop])
      await check(...(changed === shop ? [reads[0]] : reads))
    }
    finally {
      await configure({ release: ['policy', shop, acme] })
      await document
    }
    for (const res of await Promise.all(pending))
      expect(JSON.parse(res.body).tenant).toBe('acme')
    await control('trace')
  }
}

async function unsafeDestinations(admitted: string[]) {
  for (const primary of [
    { domain: 'north.localhost' }, { domain: 'localhost' }, { domain: 'www.localhost' },
    { subdomain: 'admin' }, { subdomain: 'brand' }, { subdomain: 'a.b' },
    { domain: 'acme.localhost', subdomain: 'acme' }, { domain: '127.1' },
    { domain: 'acme.localhost:4000' }, { domain: 'acme.localhost@other.test' },
    { domain: 'acme.localhost\r\nLocation: https://other.test' },
  ]) {
    await configure({ clear: true, rows: { [shop]: { id: 'acme', primary } } })
    const result = await request()
    stayed(result, 500)
    expect(result.body).toBe('Tenant Resolution Failed')
    expect(result.headers['cache-control']).toBe('no-store')
    await check('lookup:' + shop)
  }
  await configure({ clear: true, rows: { [shop]: { ...row, id: 'north' } } })
  stayed(await request(), 500)
  await check('lookup:' + shop)
  for (const path of ['//other.test', 'https://other.test', '/\\other.test', '/../outside', '/%2e%2e/outside', '/x\nLocation: bad', '/%252e%252e/outside', '/a?x=%0d', '/catalog#private', '/a/.. ']) {
    await configure({ policy: { path } })
    rejected(await request('old.localhost'))
    await check(...admitted, 'verify')
  }
  await configure({ clear: true, rows: { ...directory, [acme]: 'failure' }, policy: { path: null } })
  for (const accept of ['application/json', 'text/html']) {
    const error = await request(shop, '/api/verify', 'GET', { accept })
    stayed(error, 503)
    expect(error.body).not.toContain('private resolver diagnostic')
    expect(error.headers['cache-control']).toBe('no-store')
  }
}

async function verificationResponses() {
  // Options are only relevant to a move. An unsupported key must stop an
  // alias even if the caller bypassed the TypeScript excess property check.
  for (const host of ['north.localhost', 'localhost']) {
    const res = await request(host, '/api/verify?extra=1')
    stayed(res)
    expect(JSON.parse(res.body)).toEqual({ target: null })
  }
  const alias = 'old.localhost'
  const invalid = await request(alias, '/api/verify?extra=1')
  stayed(invalid, 503)
  expect(invalid.headers['cache-control']).toBe('no-store')

  // Verifying a destination alone must not change the app's cache policy.
  const link = await request(alias, '/api/verify')
  stayed(link)
  expect(JSON.parse(link.body)).toEqual({ target: 'http://north.localhost/app/catalog' })
  expect(link.headers['cache-control']).toBe('public, max-age=60')
  const other = await request(alias, '/api/verify?unrelated=1')
  expect(other.status).toBe(302)
  expect(other.headers.location).toBe('/elsewhere')
  expect(other.headers['cache-control']).toBe('public, max-age=60')

  if ((await control('instance')).major === 2) {
    const late = await request(alias, '/api/late')
    stayed(late)
    expect(late.body).toBe('Primary Verification Failed')
  }
}

async function check(...expected: string[]) {
  expect(await control('trace')).toEqual(expected)
}

async function warmCache(phase: string, admitted: string[]) {
  const { major } = await control('instance')
  // Warm the exact alias URL while the app serves aliases. Changing policy
  // must beat the same cache entry and leave it intact for each owner.
  const routes = ['/catalog', '/offers']
  if (major === 2)
    routes.push('/featured')
  for (const route of routes) {
    for (const method of ['GET', 'HEAD']) {
      const fetch = () => request(shop, route + '?phase=' + phase, method)
      for (const [owner, target, other] of [['acme', acme, 'globex'], ['globex', globex, 'acme']] as const) {
        const rows = { [shop]: { id: owner, primary: { domain: target } }, [target]: { id: owner } }
        const verified = [...admitted, 'verify', 'lookup:' + shop, 'lookup:' + target]
        await configure({ clear: true, rows, policy: { enabled: false } })
        const fill = await fetch()
        stayed(fill)
        const id = fill.headers['x-fill']
        expect(id).toMatch(new RegExp('^' + owner + '-'))
        expect(fill.headers['cache-control']).toContain(route === '/featured' ? 'stale-while-revalidate' : 'max-age=60')
        if (method === 'GET')
          expect(fill.body).toContain(`<p>${id}</p>`)
        await check('lookup:' + shop, ...admitted, 'key', 'read', 'render', 'write')
        async function hit() {
          const res = await fetch()
          stayed(res)
          expect(res.headers['x-fill']).toBe(id)
          expect(res.body).toBe(fill.body)
          await check(...admitted, 'key', 'read')
        }
        await hit()
        await configure({ policy: { enabled: true } })
        moved(await fetch(), 'http://' + target + '/app' + route)
        await check(...verified)
        await configure({ rows: { [target]: { id: other } } })
        rejected(await fetch(), method)
        await check(...verified)
        await configure({ rows, policy: { enabled: false } })
        await hit()
      }
    }
  }
  await configure({ clear: true, rows: directory, policy: { enabled: true } })
}

async function probe(phase: string) {
  const admitted = ['resolved', ...(phase === 'rescan' ? ['rescan'] : []), 'middleware']
  const verified = [...admitted, 'verify', ...reads]

  await configure({ clear: true, rows: directory })
  await control('trace')
  for (const [alias, target] of [
    ['old.localhost:4000', 'http://north.localhost:4000'],
    ['old.example.test', 'http://north.example.test'],
    ['legacy.localhost:4000', 'https://south.test'],
  ] as const) {
    moved(await request(alias, '/catalog?sort=new&secret=private'), target + '/app/catalog?sort=new')
    await check(...admitted, 'verify')
  }

  const headers = { 'x-forwarded-host': 'evil.test, SHOP.localhost.:08443', 'x-forwarded-proto': 'https' }
  const links = await request('localhost', '/api/links', 'GET', headers)
  stayed(links)
  expect(JSON.parse(links.body)).toEqual({
    local: 'https://acme.localhost:8443/app/catalog?sort=new#offers',
    exact: 'https://south.test/app/',
    explicit: 'https://north.example.test/app/',
    invalid: null,
    ambiguous: null,
    job: 'https://north.localhost/app/reports',
  })
  await check(reads[0], ...admitted)
  moved(await request('localhost', '/catalog?secret=private', 'GET', headers), 'https://acme.localhost:8443/app/catalog')
  await check(...verified)

  await warmCache(phase, admitted)
  stayed(await request('admin.localhost', '/featured'), 404)
  await check()

  // These are normal serve-in-place cases, including both kinds of
  // ambiguous relative primary outside the two configured roots.
  await configure({ clear: true, rows: { 'alias.test': row } })
  for (const host of ['north.localhost', 'south.test', 'outside.test', 'alias.test', acme, globex, 'localhost', 'admin.localhost']) {
    stayed(await request(host))
    const lookup = ['alias.test', acme, globex].includes(host) ? ['lookup:' + host] : []
    await check(...lookup, ...admitted, 'verify', 'key', 'read', 'render', 'write')
  }
  stayed(await request('unknown.test'), 404)
  await check('lookup:unknown.test', 'unknown')
  const override = await request(shop, '/catalog', 'GET', { cookie: 'nuxt-tenancy-override=host%3Dold.localhost' })
  if (phase === 'build') {
    moved(override, 'http://acme.localhost/app/catalog')
    await check(reads[0], ...verified)
  }
  else {
    stayed(override)
    expect(override.headers['x-fill']).toMatch(/^north-/)
    await check(...admitted, 'verify', 'key', 'read', 'render', 'write')
  }

  // Neither an HTML Accept header nor an alias makes a request eligible.
  for (const [path, status] of [
    ['/api/live', 200], ['/catalog/_payload.json', 200], ['/catalog/missing', 404],
    ['/__tenancy', 200], ['/ticket?ticket=private', 200], ['/catalog?ticket=private', 200],
  ] as const) {
    const res = await request(shop, path)
    stayed(res, status)
    const trace = await control('trace')
    expect(trace, path).not.toContain('verify')
    expect(trace, path).toContain('resolved')
    if (path === '/api/live')
      expect(JSON.parse(res.body).tenant).toBe('acme')
    if (path === '/catalog/_payload.json')
      expect(JSON.parse(res.body)).toContain(res.headers['x-fill'])
    if (path === '/__tenancy') {
      expect(JSON.parse(res.body).tenant.id).toBe('acme')
      expect(res.headers['cache-control']).toBe('no-store')
    }
    if (path.includes('ticket')) {
      expect(JSON.parse(res.body)).toEqual({ redeemedBy: 'acme' })
      expect(res.headers['cache-control']).toBe('no-store')
      expect(trace).not.toContain('read')
    }
  }
  const post = await request(shop, '/catalog', 'POST')
  expect(post.headers.location).toBeUndefined()
  const trace = await control('trace')
  expect(trace).toContain('middleware')
  expect(trace).not.toContain('verify')

  await freshVerification(admitted)
  await pendingVerification(admitted)
  await unsafeDestinations(admitted)
  await verificationResponses()
}

for (const dev of [false, true]) {
  describe(`primary destinations in ${dev ? 'development' : 'a Node build'}`, async () => {
    const rootDir = fileURLToPath(new URL(`./.tmp/primary-${randomUUID()}`, import.meta.url))
    beforeAll(async () => {
      for (const dir of [fixture, join(fixture, '../primary')]) {
        await cp(dir, rootDir, {
          recursive: true,
          filter: path => !['.nuxt', '.output', 'node_modules'].includes(basename(path)),
        })
      }
      const observer = 'server/plugins/observe-key.ts'
      await cp(join(fixture, '../isolation', observer), join(rootDir, observer))
      await mkdir(join(rootDir, 'public'))
      await mkdir(join(rootDir, 'server/public'))
    })
    afterAll(() => rm(rootDir, { recursive: true, force: true }))
    await setup({ rootDir, dev })

    it('verifies ownership before dispatching cached pages', async () => {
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
      await writeFile(join(rootDir, 'server/middleware/00-rescan.ts'), `
        import { defineEventHandler } from 'nuxt/server'
        import { trace } from '../state'
        export default defineEventHandler((event) => {
          if (new URL(event.req.url).pathname !== '/app/api/control')
            trace.push('rescan')
          event.res.headers.set('x-rescan', 'yes')
        })
      `)
      await expect.poll(async () => (await request('north.localhost', '/api/live')).headers['x-rescan'], { timeout: 20_000 }).toBe('yes')
      expect(await control('instance')).toEqual(instance)
      await probe('rescan')
    }, 60_000)

    if (!dev) {
      it('verifies both owners sequentially with one resolver slot', async () => {
        await startServer({ env: { PRIMARY_SINGLE_SLOT: '1' } })
        expect((await control('stats')).maxPending).toBe(1)
        for (const [id, target] of [['acme', acme], ['globex', globex]] as const) {
          await configure({ clear: true, rows: { [shop]: { id, primary: { domain: target } }, [target]: { id } } })
          await control('trace')
          moved(await request(), 'http://' + target + '/app/catalog')
          await check('lookup:' + shop, 'resolved', 'middleware', 'verify', 'lookup:' + shop, 'lookup:' + target)
        }
        expect((await control('stats')).lookups.rejected).toBe(0)
      })
    }
  })
}
