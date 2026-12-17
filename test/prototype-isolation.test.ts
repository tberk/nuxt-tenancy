import { randomUUID } from 'node:crypto'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { getNitroVersion, loadNuxt } from '@nuxt/kit'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'
import { control, fixture } from './prototype'

// Overlay the probes on a private copy of the admission fixture. Both
// builders can rescan it without touching other test workers.
function copyFixture() {
  const rootDir = fileURLToPath(new URL(`./.tmp/isolation-${randomUUID()}`, import.meta.url))
  beforeAll(async () => {
    for (const dir of [fixture, join(fixture, '../isolation')]) {
      await cp(dir, rootDir, {
        recursive: true,
        filter: path => !['.nuxt', '.output', 'node_modules'].includes(basename(path)),
      })
    }
    await mkdir(join(rootDir, 'public'))
    await mkdir(join(rootDir, 'server/public'))
  })
  afterAll(() => rm(rootDir, { recursive: true, force: true }))
  return rootDir
}

const shop = 'shop.localhost'
const spoof = { 'x-nuxt-tenancy-cache': 'forged', 'x-nuxt-tenancy-override': 'host=globex.localhost' }
const routes = ['cached', 'cached/_payload.json', 'api/cached', 'stale', 'stale/_payload.json', 'api/stale']

interface Variant {
  direct?: boolean
  host?: string
  forwarded?: string
  language?: string
  scheme?: string
  override?: string
  method?: string
  owner?: string
  query?: string
  suffix?: string
  cookie?: 'remove' | 'write'
}

function target(route: string, phase: string, variant: Variant = {}) {
  const { host = shop, forwarded, language = 'en', scheme, override, method = 'GET', owner = 'acme', query = phase } = variant
  const path = `/app/${route}?q=${query}${variant.suffix ?? ''}${variant.cookie ? '&cookie=1' : ''}`
  const dev = phase !== 'build'
  const api = route.startsWith('api/')
  const payload = route.endsWith('.json')
  const authority = forwarded?.split(',').at(-1)!.trim() ?? host
  const selected = dev && override ? override : authority.split(':')[0]
  const headers = {
    'accept': api || payload ? 'application/json' : 'text/html',
    'accept-language': language,
    ...(forwarded && { 'x-forwarded-host': forwarded }),
    ...(scheme && { 'x-forwarded-proto': scheme }),
    ...(override && { cookie: 'nuxt-tenancy-override=host%3D' + override }),
  }

  function request(extra: Record<string, string> = {}) {
    return fetchWithHost(path, host, { method, headers: { ...headers, ...extra } })
  }

  function check(res: HostResponse, hit = false) {
    const label = [method, path, host, owner, selected].join(' ')
    expect(res.status, label).toBe(200)
    const value = res.headers['x-fill'] as string
    expect(value, label).toBeTruthy()
    expect(value.split('|'), label).toEqual([owner, scheme ?? 'http', authority, selected, language, method, query, expect.any(String)])
    const cookies = [`visit=${owner}; Path=/app/`]
    if (variant.cookie && !hit)
      cookies.push(`fill=${owner}; Path=/app/`)
    expect(res.headers['set-cookie'], label).toEqual(cookies)
    if (phase === 'rescan')
      expect(res.headers['x-rescan']).toBe('yes')
    expect(res.headers.etag).toBe('"same"')
    expect(res.headers['last-modified']).toBe('Mon, 01 Jan 2024 00:00:00 GMT')
    if (variant.cookie === 'remove')
      expect(res.headers['cache-control']).toBeUndefined()
    else
      expect(res.headers['cache-control']).toContain(route.includes('stale') ? 's-maxage=2, stale-while-revalidate' : 'max-age=2')
    expect(res.headers.vary?.toLowerCase().split(/, */).sort()).toEqual([
      'accept', 'accept-language', ...(dev ? ['cookie'] : []), 'host',
      ...(route === 'api/cached' ? ['origin'] : []), ...(variant.direct ? [] : ['x-forwarded-host', 'x-forwarded-proto']),
    ])
    if (method === 'HEAD')
      expect(res.body).toBe('')
    else if (api)
      expect(JSON.parse(res.body)).toEqual({ value })
    else if (payload)
      expect(JSON.parse(res.body)).toContain(value)
    else
      expect(res.body).toContain(`<p>${value}</p>`)
    const wire = JSON.stringify(res)
    expect(wire).not.toMatch(/x-nuxt-tenancy-|forged|[a-f0-9]{64}/i)
    if (owner === 'globex')
      expect(wire).not.toContain('acme')
  }

  async function read(previous?: HostResponse, extra?: Record<string, string>) {
    const res = await request(extra)
    check(res, !!previous)
    const trace = await control('trace')
    const hit = [...(host === 'localhost' || owner === 'reserved' ? [] : ['lookup']), 'resolved', 'middleware', 'key', 'read']
    const operation = variant.cookie ?? 'write'
    expect(trace, path).toEqual(previous ? hit : [...hit, 'fill', ...(!api && !payload ? ['render'] : []), operation])
    if (previous) {
      expect(res.headers['x-fill']).toBe(previous.headers['x-fill'])
      expect(res.body).toBe(previous.body)
    }
    return res
  }

  return { request, check, read }
}

async function variants(route: string, phase: string) {
  await control('reset')
  const base = target(route, phase)
  const first = await base.read(undefined, spoof)
  await base.read(first)
  for (const variant of [
    { method: 'HEAD' },
    { query: phase + '-other' },
    { suffix: '&q=second' },
    { suffix: '&q=third' },
    { language: 'fr' },
    { host: 'acme.localhost' },
    { host: 'globex.localhost', owner: 'globex' },
    { host: 'localhost', owner: 'apex' },
    { host: 'admin.localhost', owner: 'reserved' },
    { host: 'shop.localhost:8081' },
    { scheme: 'https' },
    { forwarded: 'globex.localhost, acme.localhost:8443' },
    { forwarded: 'acme.localhost, globex.localhost:8443', owner: 'globex' },
    ...(phase === 'build'
      ? []
      : [
          { override: shop },
          { override: 'acme.localhost' },
          { override: 'acme.localhost', host: 'globex.localhost' },
          { override: 'globex.localhost', owner: 'globex' },
        ]),
  ]) {
    const probe = target(route, phase, variant)
    const miss = await probe.read(undefined, spoof)
    await probe.read(miss)
  }
  await target(route, phase, phase === 'build' ? { override: 'globex.localhost' } : {}).read(first, spoof)
  if (route === 'api/cached') {
    const origin = { origin: 'https://acme.localhost' }
    const varied = await base.read(undefined, origin)
    await base.read(varied, origin)
  }
  await control('deny')
  const denied = await base.request()
  expect(denied.status).toBe(404)
  expect(denied.headers['cache-control']).toBe('no-store')
  expect(await control('trace')).toEqual(['lookup', 'unknown'])
  await control('admit')
  const root = target(route, phase, { host: 'localhost' })
  await root.read(await root.read())
  const next = target(route, phase, { owner: 'globex' })
  const b = await next.read(undefined, { 'if-none-match': first.headers.etag! })
  await next.read(b, { 'if-modified-since': first.headers['last-modified']! })
  const head = target(route, phase, { method: 'HEAD', owner: 'globex' })
  const headFill = await head.read(undefined, { 'if-modified-since': first.headers['last-modified']! })
  await head.read(headFill, { 'if-none-match': first.headers.etag! })
  await next.read(b, { ...spoof, 'if-none-match': first.headers.etag!, 'if-modified-since': first.headers['last-modified']! })
}

async function race(route: string, phase: string, major: number, stale?: HostResponse) {
  const query = phase + (stale ? '-swr' : '-cold')
  const a = target(route, phase, { query })
  const b = target(route, phase, { query, owner: 'globex' })
  await control('reset')
  await control('hold')
  const pending = a.request()
  // Bound a broken implementation that makes B join A's pending promise.
  const timeout = setTimeout(() => control('release'), 5000)
  let current: HostResponse
  try {
    await expect.poll(async () => (await control()).pending).toBe(true)
    if (stale) {
      const served = await pending
      a.check(served)
      expect(served.body).toBe(stale.body)
    }
    expect(await control('trace')).toEqual(['lookup', 'resolved', 'middleware', 'key', 'read', 'fill'])
    await control('move')
    current = await b.read(undefined, stale ? { 'if-none-match': stale.headers.etag! } : spoof)
    await b.read(current)
    expect((await control()).pending).toBe(true)
  }
  finally {
    clearTimeout(timeout)
    await control('release')
  }
  const old = await pending
  a.check(old)
  // The v3 renderer reuses stale response headers on background work.
  // Keep the failure reproducible even though the guard rejects v3 SWR.
  const v3Render = stale && major === 3 && !route.startsWith('api/')
  const removed = v3Render && phase !== 'build'
  await expect.poll(() => control('trace'), { timeout: 3000 }).toContain(removed ? 'remove' : 'write')
  await b.read(current)

  // Switch back to inspect A's late write, then verify B is still warm.
  await control('reset')
  if (removed) {
    await a.read()
  }
  else {
    const refreshed = await a.request()
    expect(await control('trace')).toEqual(['lookup', 'resolved', 'middleware', 'key', 'read'])
    if (v3Render) {
      expect(refreshed.status).toBe(200)
      expect(refreshed.headers['x-fill']).toBe(old.headers['x-fill'])
      expect(refreshed.body).toContain('acme|')
      expect(refreshed.body).not.toContain(old.headers['x-fill'])
    }
    else {
      a.check(refreshed)
      if (stale)
        expect(refreshed.headers['x-fill']).not.toBe(old.headers['x-fill'])
      else
        expect(refreshed.headers['x-fill']).toBe(old.headers['x-fill'])
    }
  }
  await control('move')
  await b.read(current)
}

async function probe(phase: string) {
  const { major } = await control('instance')
  await control('reset')
  const echo = await fetchWithHost('/app/api/cached?echo=1&q=' + phase, shop, { headers: { ...spoof, 'accept-language': 'fr' } })
  expect(echo.status).toBe(200)
  expect(JSON.parse(echo.body).sent).toMatchObject({ 'accept-language': 'fr' })
  expect(echo.body).not.toMatch(/x-nuxt-tenancy-|forged|[a-f0-9]{64}/i)
  for (const route of routes) {
    await variants(route, phase)
    await race(route, phase, major)
    // v2 refuses a Set-Cookie fill. v3 sends the cookie only on the
    // originating request and can reuse the public representation.
    for (const owner of ['acme', 'globex']) {
      await control(owner === 'acme' ? 'reset' : 'move')
      const probe = target(route, phase, { owner, cookie: major === 2 ? 'remove' : 'write' })
      const first = await probe.read()
      await probe.read(major === 3 ? first : undefined)
    }
  }
  // Age real entries together. Check blocking expiry, the new owner's
  // first read after expiry, and a move during background revalidation.
  await control('reset')
  const aged = new Map<string, HostResponse>()
  const stale = new Map<string, HostResponse>()
  for (const route of routes) {
    const a = target(route, phase, { query: phase + '-expiry' })
    const first = await a.read()
    await a.read(first)
    aged.set(route, first)
    if (route.includes('stale'))
      stale.set(route, await target(route, phase, { query: phase + '-swr' }).read())
  }
  await delay(2100)
  for (const [route, first] of aged) {
    const query = phase + '-expiry'
    if (route.includes('stale')) {
      await control('move')
      const b = target(route, phase, { query, owner: 'globex' })
      const current = await b.read(undefined, { 'if-modified-since': first.headers['last-modified']! })
      await b.read(current)
      await race(route, phase, major, stale.get(route)!)
    }
    else {
      const a = target(route, phase, { query })
      const next = await a.read()
      expect(next.headers['x-fill']).not.toBe(first.headers['x-fill'])
      await a.read(next)
    }
  }
}

async function direct(phase: string) {
  // The default guard is active. These requests must ignore both headers.
  for (const route of routes.filter(route => route.includes('cached'))) {
    await control('reset')
    for (const owner of ['acme', 'globex']) {
      if (owner === 'globex')
        await control('move')
      const a = target(route, phase, { owner, direct: true })
      const first = await a.read()
      await a.read(first, { 'x-forwarded-host': 'globex.localhost', 'x-forwarded-proto': 'https' })
    }
  }
}

for (const trusted of [true, false]) {
  const nuxtConfig = {
    modules: [['./qualify', { probeSWR: trusted }] as [string, Record<string, boolean>]],
    tenancy: { trustForwardedHost: trusted, trustForwardedProto: trusted },
  }
  const run = trusted ? probe : direct
  describe(`response isolation in a Node build (proxy trust ${trusted})`, async () => {
    await setup({ rootDir: copyFixture(), dev: false, nuxtConfig })
    it(trusted ? 'partitions hits, concurrent fills and stale revalidation' : 'ignores untrusted forwarding on hits and moves', async () => {
      await assertBuild(useTestContext().nuxt!.options.nitro.output!.dir!)
      await run('build')
    }, 60_000)
  })

  describe(`response isolation in development (proxy trust ${trusted})`, async () => {
    const rootDir = copyFixture()
    await setup({ rootDir, dev: true, nuxtConfig })
    it('keeps the partition through a middleware rescan', async () => {
      await useTestContext().nuxt!.close()
      const instance = await control('instance')
      expect(instance.id).toBeTruthy()
      if (process.env.EXPECTED_NITRO_VERSION)
        expect(instance.major).toBe(Number(process.env.EXPECTED_NITRO_VERSION.split('.')[0]))
      await run('dev')
      await writeFile(join(rootDir, 'server/middleware/00-rescan.ts'), `
        import { defineEventHandler } from 'nuxt/server'
        export default defineEventHandler((event) => {
          event.res.headers.set('x-rescan', 'yes')
        })
      `)
      await expect.poll(async () => (await fetchWithHost('/app/api/live', shop)).headers['x-rescan'], { timeout: 20_000 }).toBe('yes')
      expect(await control('instance')).toEqual(instance)
      await run('rescan')
    }, 120_000)
  })
}

describe('unsupported response caches', () => {
  const rootDir = copyFixture()

  it.each([false, true])('rejects unsafe rules during configuration (dev %s)', async (dev) => {
    async function configure(rule: Record<string, unknown>) {
      const nuxt = await loadNuxt({ cwd: rootDir, ready: false, dev, overrides: { modules: ['./qualify'], routeRules: { '/unsafe': rule } } })
      try {
        await nuxt.ready()
        return getNitroVersion(nuxt)
      }
      finally {
        await nuxt.close()
      }
    }
    const major = await configure({ cache: false })
    if (major === 3) {
      await expect(configure({ swr: 30 })).rejects.toThrow('Unsupported swr')
      await expect(configure({ cache: { maxAge: 30, swr: true } })).rejects.toThrow('Unsupported swr')
    }
    else {
      await expect(configure({ swr: 30 })).resolves.toBe(2)
    }
    await expect(configure({ cache: {} })).rejects.toThrow('Expected positive maxAge')
    await expect(configure({ cache: { maxAge: 30 } })).rejects.toThrow('explicit cache.swr')
    await expect(configure({ headers: { Vary: 'X-Nuxt-Tenancy-Override' } })).rejects.toThrow('Unsupported Vary')
    await expect(configure({ isr: 30 })).rejects.toThrow('Unsupported isr')
    await expect(configure({ cache: { getKey: () => 'shared' } })).rejects.toThrow('Unsupported cache.getKey')
    await expect(configure({ cache: { headersOnly: true } })).rejects.toThrow('Unsupported cache.headersOnly')
    await expect(configure({ cache: { allowQuery: false } })).rejects.toThrow('Unsupported cache.allowQuery')
    await expect(configure({ cache: { varies: ['X-Nuxt-Tenancy-Cache'] } })).rejects.toThrow('Unsupported cache variant')
  })
})
