import { randomUUID } from 'node:crypto'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { extendRouteRules, getNitroVersion, loadNuxt, useNitro } from '@nuxt/kit'
import type { NuxtConfig } from '@nuxt/schema'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'
import NuxtTenancy from '../src/module'
import { assertBuild } from './assert-build'
import { nitroMajor } from './cache-rule'
import { control, fixture } from './prototype'

// Overlay the probes on a private copy of the admission fixture, which
// observes the installed middleware. Both builders can rescan the copy
// without touching other test workers.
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
// No request header selects a partition. The 0.6 names are ordinary input.
const spoof = { 'x-nuxt-tenancy-cache': 'forged', 'x-nuxt-tenancy-override': 'host=globex.localhost' }
const blocking = ['cached', 'cached/_payload.json', 'api/cached', 'zone/page', 'zone/page/_payload.json', 'zone/api']
// Numeric SWR is supported, and configured, on Nitro v2 only.
const stale = ['stale', 'stale/_payload.json', 'api/stale']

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
  theme?: string
}

function target(route: string, phase: string, variant: Variant = {}) {
  const { host = shop, forwarded, language = 'en', scheme, override, method = 'GET', owner = 'acme', query = phase } = variant
  const path = `/app/${route}?q=${query}${variant.suffix ?? ''}${variant.cookie ? '&cookie=1' : ''}`
  const dev = phase !== 'build'
  const api = route.includes('api')
  const payload = route.endsWith('.json')
  const authority = forwarded?.split(',').at(-1)!.trim() ?? host
  const selected = dev && override ? override : authority.split(':')[0]
  const headers = {
    'accept': api || payload ? 'application/json' : 'text/html',
    'accept-language': language,
    ...(forwarded && { 'x-forwarded-host': forwarded }),
    ...(scheme && { 'x-forwarded-proto': scheme }),
    ...(variant.theme && { 'x-theme': variant.theme }),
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
      expect(res.headers['cache-control']).toBe(route.includes('stale') ? 's-maxage=2, stale-while-revalidate' : 'max-age=2')
    expect(res.headers.vary?.toLowerCase().split(/, */).sort()).toEqual([
      'accept', 'accept-language', ...(dev ? ['cookie'] : []), 'host',
      ...(route === 'api/cached' ? ['origin'] : []), ...(route === 'zone/pricing-api' ? ['x-currency'] : []),
      ...(variant.direct ? [] : ['x-forwarded-host', 'x-forwarded-proto']),
      ...(route === 'zone/pricing-api' ? ['x-region'] : []),
      // The header-only rule shares the enclosing wildcard cache.
      ...(route.startsWith('zone/') ? ['x-theme'] : []),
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
    ...(route === 'zone/api' ? [{ theme: 'dark' }, { theme: 'light' }] : []),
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
  // The same host and URL, from unknown to a new owner.
  await control('admit')
  const next = target(route, phase, { owner: 'globex' })
  const b = await next.read(undefined, { 'if-none-match': first.headers.etag! })
  await next.read(b, { 'if-modified-since': first.headers['last-modified']! })
  const head = target(route, phase, { method: 'HEAD', owner: 'globex' })
  const headFill = await head.read(undefined, { 'if-modified-since': first.headers['last-modified']! })
  await head.read(headFill, { 'if-none-match': first.headers.etag! })
  await next.read(b, { ...spoof, 'if-none-match': first.headers.etag!, 'if-modified-since': first.headers['last-modified']! })
}

async function race(route: string, phase: string, stale?: HostResponse) {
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
  await expect.poll(() => control('trace'), { timeout: 3000 }).toContain('write')
  await b.read(current)

  // Switch back to inspect A's late write, then verify B is still warm.
  await control('reset')
  const refreshed = await a.request()
  expect(await control('trace')).toEqual(['lookup', 'resolved', 'middleware', 'key', 'read'])
  a.check(refreshed)
  if (stale)
    expect(refreshed.headers['x-fill']).not.toBe(old.headers['x-fill'])
  else
    expect(refreshed.headers['x-fill']).toBe(old.headers['x-fill'])
  await control('move')
  await b.read(current)
}

async function nestedCaches(phase: string, major: number) {
  await control('reset')
  for (const owner of ['acme', 'globex']) {
    if (owner === 'globex')
      await control('move')
    const variant = { owner, query: phase + '-nested' }
    const parent = target('zone/api', phase, variant)
    const child = target('zone/pricing-api', phase, variant)
    const first = await parent.read()
    await child.read()
    for (const [name, value] of [['x-currency', 'EUR'], ['x-region', 'EU']] as const) {
      const headers = { [name]: value }
      await parent.read(first, headers)
      const varied = await child.read(undefined, headers)
      await child.read(varied, headers)
    }

    if (major !== 3)
      continue
    // Neither response reaches the route cache. Unstaged Fetch responses
    // have immutable headers and used to trigger Nitro's error hook.
    for (const path of ['redirect', 'upstream']) {
      const res = await fetchWithHost('/app/zone/' + path, shop)
      if (path === 'redirect') {
        expect(res.status).toBe(308)
        expect(res.headers.location).toBe(`https://${owner}.localhost/app/`)
      }
      else {
        expect(res.status).toBe(200)
        expect(res.body).toBe(owner)
      }
      expect(await control('trace')).toEqual(['lookup', 'resolved', 'middleware'])
      expect(res.headers.vary?.toLowerCase().split(/, */).sort()).toEqual([
        'accept', 'accept-language', ...(phase === 'build' ? [] : ['cookie']), 'host', 'x-forwarded-host', 'x-forwarded-proto', 'x-theme',
      ])
    }
  }
}

async function probe(phase: string) {
  const { major } = await control('instance')
  const routes = major === 2 ? [...blocking, ...stale] : blocking
  await nestedCaches(phase, major)
  await control('reset')
  const echo = await fetchWithHost('/app/api/cached?echo=1&q=' + phase, shop, { headers: { ...spoof, 'accept-language': 'fr' } })
  expect(echo.status).toBe(200)
  expect(JSON.parse(echo.body).sent).toMatchObject({ 'accept-language': 'fr' })
  // A cached fill keeps only the varied request headers.
  expect(echo.body).not.toMatch(/x-nuxt-tenancy-|forged|[a-f0-9]{64}/i)
  for (const route of routes) {
    await variants(route, phase)
    await race(route, phase)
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
  const expired = new Map<string, HostResponse>()
  for (const route of routes) {
    const a = target(route, phase, { query: phase + '-expiry' })
    const first = await a.read()
    await a.read(first)
    aged.set(route, first)
    if (route.includes('stale'))
      expired.set(route, await target(route, phase, { query: phase + '-swr' }).read())
  }
  await delay(2100)
  for (const [route, first] of aged) {
    const query = phase + '-expiry'
    if (route.includes('stale')) {
      await control('move')
      const b = target(route, phase, { query, owner: 'globex' })
      const current = await b.read(undefined, { 'if-modified-since': first.headers['last-modified']! })
      await b.read(current)
      await race(route, phase, expired.get(route)!)
    }
    else {
      const a = target(route, phase, { query })
      const next = await a.read()
      expect(next.headers['x-fill']).not.toBe(first.headers['x-fill'])
      await a.read(next)
    }
  }
  await independent(phase)
}

// Tenant-independent responses: one excluded from tenancy yet cached, and
// the bootstrap endpoint, which no rule can cache.
async function independent(phase: string) {
  await control('reset')
  const path = '/app/api/control/shared?q=' + phase
  const seen = new Map<string, string>()
  for (const host of [shop, shop, 'globex.localhost', 'unknown.localhost', shop]) {
    const res = await fetchWithHost(path, host, { headers: { ...spoof, 'if-none-match': '"other"' } })
    expect(res.status, host).toBe(200)
    const { tenancy, id } = JSON.parse(res.body)
    expect(tenancy).toBeNull()
    expect(await control('trace'), host).toEqual(['middleware', 'key', 'read', ...(seen.has(host) ? [] : ['shared', 'write'])])
    expect(id).toBe(seen.get(host) ?? id)
    seen.set(host, id)
    expect(res.headers.vary?.toLowerCase().split(/, */).sort()).toEqual(['accept', 'accept-language', 'host', 'x-forwarded-host', 'x-forwarded-proto'])
  }
  expect(new Set(seen.values()).size).toBe(3)

  for (const owner of ['acme', 'globex']) {
    if (owner === 'globex')
      await control('move')
    for (const path of ['/app/__tenancy', '/app/__tenancy/', '/app/__tenancy']) {
      const res = await fetchWithHost(path, shop)
      expect(res.status).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(JSON.parse(res.body).tenant.id).toBe(owner)
      expect(await control('trace')).toEqual(['lookup', 'resolved', 'middleware'])
    }
  }
}

async function direct(phase: string) {
  // The default guard is active. These requests must ignore both headers.
  for (const route of blocking) {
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

async function checkRescanIsolation(major: number) {
  const sample = major === 2 ? ['cached', 'cached/_payload.json', 'api/cached', 'api/stale'] : ['cached', 'cached/_payload.json', 'api/cached']
  for (const route of sample) {
    await control('reset')
    const acme = target(route, 'rescan')
    const first = await acme.read()
    expect(first.headers['x-rescan'], route).toBe('yes')
    const hit = await acme.read(first)
    expect(hit.headers['x-rescan'], route).toBe('yes')
    await control('move')
    const globex = target(route, 'rescan', { owner: 'globex' })
    const moved = await globex.read()
    expect(moved.headers['x-rescan'], route).toBe('yes')
    expect(moved.headers['x-fill']).not.toBe(first.headers['x-fill'])
    await globex.read(moved)
  }
}

for (const trusted of [true, false]) {
  const nuxtConfig = { tenancy: { trustForwardedHost: trusted, trustForwardedProto: trusted } }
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
      if (trusted)
        await checkRescanIsolation(instance.major)
      else
        await direct('rescan')
    }, 120_000)
  })
}

describe.runIf(nitroMajor === 2).each([
  { sensitive: false, uncached: '%2561ccount', cached: '%2570ublic' },
  { sensitive: true, uncached: 'ACCOUNT', cached: 'PUBLIC' },
])('Nitro v2 cache opt-outs with sensitive: $sensitive', async ({ sensitive, uncached, cached }) => {
  await setup({ rootDir: copyFixture(), dev: false, nuxtConfig: { router: { options: { sensitive } } } })

  it('preserves validators and Vary only on the path excluded from the wildcard cache', async () => {
    await control('reset')
    const headers = { 'if-none-match': '"prior"', 'if-modified-since': 'Mon, 01 Jan 2024 00:00:00 GMT' }
    const admitted = ['lookup', 'resolved', 'middleware']
    const read = (section: string) => fetchWithHost(`/app/zone/${section}/conditional`, shop, { headers })
    for (const owner of ['acme', 'globex']) {
      if (owner === 'globex')
        await control('move')

      // Nuxt matches /zone/** on both paths. Nitro also checks alternate
      // readings against /zone/account/** before it wraps the handler.
      const bypass = await read(uncached)
      expect(bypass.status).toBe(200)
      expect(await control('trace')).toEqual(admitted)
      expect(JSON.parse(bypass.body)).toEqual({
        owner, matched: true, etag: headers['if-none-match'], date: headers['if-modified-since'],
      })
      expect(bypass.headers.vary).toBe('Accept')

      // The spelling alone must not disable the parent cache.
      const fill = await read(cached)
      expect(fill.status).toBe(200)
      expect(await control('trace')).toEqual([...admitted, 'key', 'read', 'write'])
      expect(JSON.parse(fill.body)).toEqual({ owner, matched: true, etag: null, date: null })
      expect(fill.headers.vary?.toLowerCase().split(/, */)).toContain('host')
      expect((await read(cached)).body).toBe(fill.body)
      expect(await control('trace')).toEqual([...admitted, 'key', 'read'])
    }
  })

  it('allows conditional HEAD responses only on the excluded path', async () => {
    await control('reset')
    for (const section of [uncached, cached]) {
      const head = (headers: Record<string, string> = {}) =>
        fetchWithHost(`/app/zone/${section}/conditional`, shop, { method: 'HEAD', headers })
      const first = await head()
      expect(first.status).toBe(200)
      expect(first.headers.etag).toBe('"acme"')
      expect(first.headers['last-modified']).toBeTruthy()

      // Replay each validator alone so one cannot mask the loss of the other.
      for (const [name, value] of Object.entries({
        'if-none-match': first.headers.etag!,
        'if-modified-since': first.headers['last-modified']!,
      })) {
        const response = await head({ [name]: value })
        expect(response.status, name).toBe(section === uncached ? 304 : 200)
        expect(response.body).toBe('')
        if (section === uncached)
          expect(response.headers.vary).toBe('Accept')
        else
          expect(response.headers.vary?.toLowerCase().split(/, */)).toContain('host')
      }
    }
  })
})

describe('response cache configuration', () => {
  const rootDir = copyFixture()

  it.each(['before', 'after'])('handles the Nuxt Fonts development rule added %s Nuxt Tenancy', async (order) => {
    function fonts() {
      for (const path of ['/_fonts/**', '/assets/fonts/**'])
        extendRouteRules(path, { cache: { maxAge: 31536000 } })
    }
    // Modules in the fixture's config would run before both overrides.
    const cwd = join(rootDir, `fonts-${order}`)
    await mkdir(cwd)
    const nuxt = await loadNuxt({
      cwd,
      dev: true,
      overrides: {
        modules: order === 'before' ? [fonts, NuxtTenancy] : [NuxtTenancy, fonts],
        tenancy: { tenants: ['acme', 'globex'], rootDomains: ['localhost'] },
        routeRules: { '/assets/fonts/**': { cache: false } },
        compatibilityDate: 'latest',
      },
    })
    try {
      const nitro = nuxt.runWithContext(useNitro)
      await nitro.hooks.callHook('build:before', nitro)
      const { routeRules } = nitro.options
      expect(routeRules['/_fonts/**']?.cache).toMatchObject({ maxAge: 31536000, swr: false, varies: expect.arrayContaining(['host']) })
      expect(routeRules['/assets/fonts/**']?.cache).toBe(false)
    }
    finally {
      await nuxt.close()
    }
  })

  it('rejects unsafe rules during configuration', async () => {
    async function configure(rule: Record<string, unknown>, path = '/unsafe', overrides: NuxtConfig = {}, dev = false) {
      const nuxt = await loadNuxt({ cwd: rootDir, ready: false, dev, overrides: { routeRules: { [path]: rule }, ...overrides } })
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
      await expect(configure({ cache: {} }, '/__nuxt_island/**')).rejects.toThrow('Set a "maxAge"')
      await expect(configure({ cache: { allowQuery: true } }, '/__nuxt_island/**')).rejects.toThrow('Set a "maxAge"')
      await expect(configure({ swr: 30 })).rejects.toThrow('Unsupported "swr" at "/unsafe". Nitro v3')
      await expect(configure({ cache: { maxAge: 30, swr: true } })).rejects.toThrow('Unsupported "swr" at "/unsafe". Nitro v3')
      await expect(configure({ swr: 30 }, '/**')).rejects.toThrow('Unsupported "swr" at "/**". Nitro v3')
    }
    else {
      await expect(configure({ swr: 30, cache: { maxAge: 10, swr: false } })).rejects.toThrow('Conflicting cache settings')
      await expect(configure({ cache: { maxAge: 30, swr: true } })).rejects.toThrow('Unsupported "cache.swr"')
      await expect(configure({ swr: 30 })).resolves.toBe(2)
      await expect(configure({ swr: 30 }, '/**')).resolves.toBe(2)
    }
    // A wildcard also covers server components and the bootstrap endpoint.
    await expect(configure({ cache: { maxAge: 30 } }, '/**')).resolves.toBe(major)
    await expect(configure({ cache: { maxAge: 30, swr: false } }, '/**')).resolves.toBe(major)
    await expect(configure({ swr: true })).rejects.toThrow('Unsupported "swr"')
    await expect(configure({ swr: true }, '/unsafe', {}, true)).rejects.toThrow('Unsupported "swr"')
    await expect(configure({ cache: {} })).rejects.toThrow('Set a "maxAge"')
    await expect(configure({ cache: { maxAge: 30, swr: false }, headers: { Vary: 'Cookie' } })).rejects.toThrow('Unsupported Vary "cookie"')
    await expect(configure({ headers: { Vary: '*' } }, '/zone/api')).rejects.toThrow('Unsupported Vary "*" at "/zone/**"')
    await expect(configure({ cache: { maxAge: 30, swr: false, getKey: () => 'shared' } })).rejects.toThrow('Unsupported "cache.getKey"')
    await expect(configure({ cache: { maxAge: 30, swr: false, headersOnly: true } })).rejects.toThrow('Unsupported "cache.headersOnly"')
    await expect(configure({ cache: { maxAge: 30, swr: false, allowQuery: false } })).rejects.toThrow('Unsupported "cache.allowQuery"')
    await expect(configure({ cache: { maxAge: 30, swr: false, varies: ['Authorization'] } })).rejects.toThrow('Unsupported cache variant "Authorization"')
    await expect(configure({ cache: { maxAge: 30, swr: false } }, '/unsafe/:id')).rejects.toThrow('Use a literal path or a final "/**" for the cache rule')
    await expect(configure({ cache: { maxAge: 30, swr: false } }, '/unsafe/*/list')).rejects.toThrow('Use a literal path or a final "/**" for the cache rule')
    await expect(configure({ cache: false }, '/unsafe', { nitro: { cache: { defaults: { swr: true } } } as NuxtConfig['nitro'] })).rejects.toThrow('Unsupported Nitro option "cache.defaults.swr"')
    await expect(configure({ cache: false }, '/unsafe', { tenancy: { cache: { varyByHost: false } } as NuxtConfig['tenancy'] })).rejects.toThrow('Remove "cache". Route caches are always partitioned by tenant.')
  })

  it('rejects late cache defaults', async () => {
    const config = { cache: { defaults: { allowQuery: false } } }
    const message = 'Unsupported Nitro option "cache.defaults.allowQuery"'
    const early = await loadNuxt({ cwd: rootDir, ready: false, dev: false, overrides: {
      hooks: { 'nitro:init': (nitro) => { Object.assign(nitro.options, config) } },
    } })
    try {
      await expect(early.ready()).rejects.toThrow(message)
    }
    finally {
      await early.close()
    }
    for (const dev of [false, true]) {
      const nuxt = await loadNuxt({ cwd: rootDir, dev })
      try {
        const nitro = nuxt.runWithContext(useNitro)
        await expect(nitro.updateConfig(config as Parameters<typeof nitro.updateConfig>[0])).rejects.toThrow(message)
        Object.assign(nitro.options, config)
        await expect(nitro.updateConfig({ routeRules: nitro.options.routeRules })).rejects.toThrow(message)
        await expect(nitro.hooks.callHook('build:before', nitro)).rejects.toThrow(message)
      }
      finally {
        await nuxt.close()
      }
    }
  })

  it('rejects platform ISR wherever a rule comes from', async () => {
    const message = (path: string) => `Remove "isr" from the route rule at "${path}"`
    async function configure(overrides: NuxtConfig, late?: (nitro: ReturnType<typeof useNitro>) => unknown, dev = false) {
      const nuxt = await loadNuxt({ cwd: rootDir, ready: false, dev, overrides })
      try {
        await nuxt.ready()
        await late?.(nuxt.runWithContext(useNitro))
      }
      finally {
        await nuxt.close()
      }
    }
    for (const path of ['/unsafe', '/__tenancy', '/**', '/api/control/health'])
      await expect(configure({ routeRules: { [path]: { isr: path === '/unsafe' ? true : 60 } } }), path).rejects.toThrow(message(path))
    await expect(configure({ routeRules: { '/unsafe': { isr: true } } }, undefined, true)).rejects.toThrow(message('/unsafe'))
    await expect(configure({ routeRules: { '/unsafe': { isr: false } } })).resolves.toBeUndefined()
    await expect(configure({ routeRules: { '/cached': { isr: 60 } } })).rejects.toThrow(message('/cached'))
    await expect(configure({ nitro: { routeRules: { '/nitro': { isr: true } } } })).rejects.toThrow(message('/nitro'))
    // Added by a later module, by an earlier and a later update, and after
    // Nuxt has generated its own rules.
    await expect(configure({ modules: [(_, nuxt) => {
      nuxt.hook('nitro:config', (config) => {
        config.routeRules = { ...config.routeRules, '/module/**': { isr: 60 } }
      })
    }] })).rejects.toThrow(message('/module/**'))
    await expect(configure({ hooks: { 'nitro:init': async (nitro) => {
      await nitro.updateConfig({ routeRules: { ...nitro.options.routeRules, '/early': { isr: true } } })
    } } })).rejects.toThrow(message('/early'))
    await expect(configure({}, nitro => nitro.updateConfig({ routeRules: { ...nitro.options.routeRules, '/**': { isr: 60 } } })))
      .rejects.toThrow(message('/**'))
    await expect(configure({}, (nitro) => {
      nitro.options.routeRules['/__tenancy'] = { ...nitro.options.routeRules['/__tenancy'], isr: 60 } as typeof nitro.options.routeRules[string]
      return nitro.hooks.callHook('build:before', nitro)
    })).rejects.toThrow(message('/__tenancy'))
  }, 60_000)
})
