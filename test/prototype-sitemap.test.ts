import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { loadNuxt } from '@nuxt/kit'
import type { NuxtConfig } from '@nuxt/schema'
import { setup, startServer, useTestContext } from '@nuxt/test-utils/e2e'
import type { ModuleOptions } from '@nuxtjs/sitemap'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'
import { control, fixture } from './prototype'

const single = '/app/sitemap.xml'
const index = '/app/sitemap_index.xml'
const child = '/app/__sitemap__/catalog-0.xml'
const acme = 'acme.localhost'
const globex = 'globex.localhost'
const shop = 'shop.localhost'

type Mode = 'single' | 'multi' | 'off'

function copyFixture(first: boolean, mode: Mode) {
  const rootDir = fileURLToPath(new URL(`./.tmp/sitemap-${randomUUID()}`, import.meta.url))
  beforeAll(async () => {
    for (const dir of [fixture, join(fixture, '../sitemap')]) {
      await cp(dir, rootDir, {
        recursive: true,
        filter: path => !['.nuxt', '.output', 'node_modules'].includes(basename(path)),
      })
    }
    for (const dir of ['public', 'server/public', 'layer/server/public'])
      await mkdir(join(rootDir, dir), { recursive: true })
    await writeFile(join(rootDir, 'settings.json'), JSON.stringify({ first, mode, scenario: 'safe' }))
  })
  afterAll(() => rm(rootDir, { recursive: true, force: true }))
  return rootDir
}

type Headers = Record<string, string>
type Phase = 'build' | 'dev' | 'rescan'

async function rejected(path: string, host: string, headers: Headers, status: number) {
  await control('trace')
  const res = await fetchWithHost(path, host, { headers })
  expect(res.status, res.body).toBe(status)
  expect(res.headers['cache-control']).toBe('no-store')
  expect(res.headers.location).toBeUndefined()
  expect(res.body).not.toMatch(/anvils|engines|rockets|<loc>/)
  expect((await control('trace')).filter((item: string) => /^(?:read|write|register:|sources:|feed:|output:)/.test(item))).toEqual([])
}

function routes(mode: Mode) {
  return mode === 'single' ? [single] : [index, child]
}

async function rejectGeneration(mode: Mode) {
  for (const path of routes(mode)) {
    await rejected(path, acme, {}, 503)
    await rejected(path, globex, {}, 503)
  }
}

async function probe(mode: Mode, phase: Phase) {
  const off = mode === 'off'
  const dev = phase !== 'build'
  const runs = new Set<string>()
  await control('reset')
  await rejected('/app/api/feeds/acme', globex, {}, 404)
  await rejected('/app/api/feeds/globex', acme, {}, 404)

  // The same server can still cache unrelated routes. A hook cannot use
  // one of them as a feed, or replace the source request's Host header.
  for (const host of [acme, globex]) {
    const cached = '/app/api/cached?phase=' + phase
    const first = await fetchWithHost(cached, host)
    expect(JSON.parse(first.body).tenant).toBe(host.split('.')[0])
    expect((await fetchWithHost(cached, host)).body).toBe(first.body)
    for (const query of ['cached', 'headers']) {
      await control('trace')
      const unsafe = await fetchWithHost(routes(mode)[0] + '?' + query, host)
      expect(unsafe.status).toBe(503)
      expect(unsafe.headers['cache-control']).toContain('no-store')
      expect((await control('trace')).filter((item: string) => /^(?:read|write|feed:|output:|handler)/.test(item))).toEqual([])
    }
  }

  async function xml(path: string, host: string, id: string, headers: Headers = {}) {
    const res = await fetchWithHost(path, host, { headers })
    expect(res.status, res.body.slice(0, 500)).toBe(200)
    expect(res.headers['content-type']).toContain('text/xml')
    expect(res.headers['cache-control']).toBe('no-cache, no-store')
    expect(res.headers['x-sitemap-cache-duration']).toBeUndefined()
    expect(res.headers['x-sitemap-prerendered']).toBeUndefined()
    expect(res.headers['x-site']).toBe(off ? 'Directory' : id)
    if (phase === 'rescan')
      expect(res.headers['x-rescan']).toBe(id)
    const run = String(res.headers['x-source-run'])
    expect(run).toMatch(/^\d+$/)
    expect(runs.has(run)).toBe(false)
    runs.add(run)

    const authority = headers['x-forwarded-host'] ?? host
    const scheme = headers['x-forwarded-proto'] ?? 'http'
    const request = scheme + '://' + authority
    const canonical = off
      ? (dev ? request : 'https://' + authority)
      : id === 'acme' ? 'https://acme.localhost' : request.replace('shop.localhost', globex)
    const origin = dev && !path.includes('?canonical') ? request : canonical
    const paths = id === 'acme' ? ['/anvils'] : ['/engines', '/rockets']
    const isIndex = path.startsWith(index)
    let expected = paths.map(p => '/app' + p)
    if (isIndex)
      expected = paths.map((_, i) => child.replace('-0', '-' + i))
    else if (mode !== 'single')
      expected = [expected[path.includes('-1.xml') ? 1 : 0]!]
    expect(res.body).toContain(isIndex ? '<sitemapindex ' : '<urlset ')
    expect(Array.from(res.body.matchAll(/<loc>(.*?)<\/loc>/g), m => m[1]), path + ' ' + host)
      .toEqual(expected.map(p => origin + p))
    expect(res.body).not.toMatch(id === 'acme' ? /engines|rockets|globex/ : /anvils|acme/)
  }

  for (const path of routes(mode)) {
    for (const [host, id] of [[acme, 'acme'], [globex, 'globex']] as const) {
      // With host trust off, even a forwarded copy of Host must be stripped.
      if (mode !== 'multi')
        await rejected(path, host, { 'x-forwarded-host': host }, 400)
      for (const suffix of ['', '', '?canonical']) {
        await control('trace')
        await xml(path + suffix, host, id)
        const trace = await control('trace')
        expect(trace.filter((s: string) => /^(?:lookup:|register:|sources:|feed:|output:|read|write|key)/.test(s))).toEqual([
          'lookup:' + host, 'register:' + id, 'sources:' + id, 'lookup:' + host, `feed:${id}:${id}:${host}`, 'output:' + id,
        ])
      }
    }
    const forward = { 'x-forwarded-host': globex + ':4400', 'x-forwarded-proto': 'https' }
    if (dev) {
      await xml(path, 'Acme.localhost', 'acme')
      await xml(path, 'globex.localhost:80', 'globex')
    }
    if (mode !== 'multi')
      await rejected(path, acme, { 'x-forwarded-host': globex }, 400)
    else {
      await xml(path, acme, 'globex', forward)
      await xml(path + '?canonical', globex, 'acme', { 'x-forwarded-host': acme })
    }
    for (const value of [acme + ', ' + globex, globex + ', ' + acme, 'bad@' + acme])
      await rejected(path, acme, { 'x-forwarded-host': value }, 400)
    await rejected(path, globex, { 'x-forwarded-proto': off ? 'https' : 'https, http' }, 400)
    await rejected(path, 'unknown.localhost', {}, 404)
    await rejected(path, 'localhost', {}, 404)
    const simulation = { cookie: 'nuxt-tenancy-override=host%3Dglobex.localhost' }
    if (dev)
      await rejected(path, acme, simulation, 404)
    else
      await xml(path, acme, 'acme', simulation)

    // Complete Globex first on the same URL while Acme's feed is pending.
    await xml(path + '?canonical', shop, 'acme')
    await control('hold')
    const pending = xml(path, shop, 'acme')
    try {
      await expect.poll(async () => (await control()).pending).toBe(true)
      await control('move')
      await xml(path, shop, 'globex')
    }
    finally {
      await control('release')
      await pending
    }
    await xml(path, shop, 'globex')
    await xml(path + '?canonical', shop, 'globex')
    // Move earlier, between parent and child admission. The independent
    // feed lookup must fail closed instead of yielding a mixed document.
    await control('reset')
    const stale = fetchWithHost(path + '?pause', shop)
    try {
      await expect.poll(async () => (await control()).pending).toBe(true)
      await control('move')
    }
    finally {
      await control('release')
    }
    const failed = await stale
    expect(failed.status, failed.body).toBe(503)
    expect(failed.headers['cache-control']).toContain('no-store')
    expect(failed.body).not.toMatch(/<loc>|anvils|engines|rockets/)
    const trace = await control('trace')
    expect(trace).toContain('source mismatch')
    expect(trace).not.toContain('output:acme')
    await control('reset')
    runs.clear()
  }
  if (mode !== 'single')
    await xml(child.replace('-0', '-1'), globex, 'globex')
}

for (const first of [true, false]) {
  for (const mode of ['single', 'multi', 'off'] as const) {
    for (const dev of [false, true]) {
      describe(`Sitemap ${first ? 'first' : 'last'} ${mode} ${dev ? 'dev' : 'build'}`, async () => {
        const rootDir = copyFixture(first, mode)
        await setup({ rootDir, dev })

        it('isolates each source, XML response and index', async () => {
          const nuxt = useTestContext().nuxt!
          const order = ['@nuxtjs/sitemap', 'nuxt-tenancy']
          const installed = nuxt.options._installedModules.map(m => m.meta.name).filter(name => name && order.includes(name))
          expect(installed).toEqual(first ? order : order.reverse())
          expect(nuxt.options).toHaveProperty('sitemap.cacheMaxAgeSeconds', mode === 'single' ? false : 240)
          expect(nuxt.options.runtimeConfig['nuxt-site-config']).toMatchObject({ version: '5.2.0' })
          expect(nuxt.options.runtimeConfig.sitemap).toMatchObject({ cacheMaxAgeSeconds: dev ? 0 : false })
          if (!dev) {
            const dir = nuxt.options.nitro.output!.dir!
            await assertBuild(dir)
            expect((await readdir(join(dir, 'public'), { recursive: true })).filter(file => /sitemap|feeds/.test(file))).toEqual([])
            await probe(mode, 'build')
          }
          else {
            await nuxt.close()
            const instance = await control('instance')
            expect(instance.id).toBeTruthy()
            if (process.env.EXPECTED_NITRO_VERSION)
              expect(instance.major).toBe(Number(process.env.EXPECTED_NITRO_VERSION.split('.')[0]))
            await probe(mode, 'dev')
            await writeFile(join(rootDir, 'server/middleware/00-rescan.ts'), `
              import { defineEventHandler } from 'nuxt/server'
              export default defineEventHandler((event) => {
                if (getTenant(event))
                  event.res.headers.set('x-rescan', getTenant(event).id)
              })
            `)
            await expect.poll(async () => (await fetchWithHost(mode === 'single' ? single : index, acme)).headers['x-rescan'], { timeout: 20_000 }).toBe('acme')
            expect(await control('instance')).toEqual(instance)
            await probe(mode, 'rescan')
          }

          // v3 infers a boolean schema in production and a number in dev.
          // Only v2 applies a positive numeric override in production.
          const v3 = (await control('instance')).major === 3
          const settings = async () => JSON.parse((await fetchWithHost('/app/api/settings', acme)).body)
          expect(await settings()).toEqual(dev ? [0, 0, 0] : [false, false, false])
          await startServer({ env: { NUXT_SITEMAP_CACHE_MAX_AGE_SECONDS: '90' } })
          if (!dev && v3) {
            expect(await settings()).toEqual([false, false, false])
            await probe(mode, 'build')
          }
          else {
            expect(await settings()).toEqual([dev ? 0 : false, 90, 90])
            await rejectGeneration(mode)
          }
          if (dev && mode === 'single') {
            await startServer({ env: { NUXT_SITE_HOST_OVERRIDE: 'other.test' } })
            await rejectGeneration(mode)
          }
          if (!dev) {
            await startServer({ env: { NITRO_SITEMAP_CACHE_MAX_AGE_SECONDS: 'true' } })
            expect(await settings()).toEqual([false, true, true])
            await rejectGeneration(mode)
            if (mode === 'off') {
              await startServer({ env: { TEST_SITEMAP_BUILD_CACHE: '1' } })
              expect(await settings()).toEqual([90, false, false])
              await rejectGeneration(mode)
              await startServer({ env: { TEST_SITEMAP_BUILD_I18N: '1' } })
              await rejectGeneration(mode)
              await startServer({ env: { NUXT_SITE_URL: 'https://other.test' } })
              await rejectGeneration(mode)
            }
          }
        }, 120_000)
      })
    }
  }
}

describe('unsafe sitemap configuration', () => {
  const rootDir = copyFixture(true, 'off')

  for (const first of [true, false]) {
    it.each([false, true])(`rejects conflicts with Sitemap ${first ? 'first' : 'last'} including injection off (dev %s)`, async (dev) => {
      async function configure(scenario: string, overrides: NuxtConfig & { sitemap?: Partial<ModuleOptions> } = {}, mode: Mode = 'off') {
        await writeFile(join(rootDir, 'settings.json'), JSON.stringify({ first, mode, scenario }))
        const nuxt = await loadNuxt({ cwd: rootDir, ready: false, dev, overrides })
        try {
          await nuxt.ready()
        }
        finally {
          await nuxt.close()
        }
      }

      for (const scenario of ['inline', 'layer', 'masked', 'zero'])
        await expect(configure(scenario), scenario).rejects.toThrow('Require sitemap.cacheMaxAgeSeconds: false')
      for (const scenario of ['missing', 'late', 'nitro', 'debug', 'extra'])
        await expect(configure(scenario), scenario).rejects.toThrow('Unsafe generated Sitemap configuration')
      await expect(configure('version')).rejects.toThrow('Unverified Sitemap registration')
      await expect(configure('site-version')).rejects.toThrow('Sitemap requires a verified')
      await expect(configure('safe', { sitemap: { enabled: false } })).resolves.toBeUndefined()
      await expect(configure('i18n', {}, 'single')).rejects.toThrow('sitemap.autoI18n: false')
      await expect(configure('domains')).rejects.toThrow('sitemap.autoI18n: false')
      await expect(configure('domains', { sitemap: { autoI18n: false } })).resolves.toBeUndefined()
      await expect(configure('safe', { sitemap: { autoI18n: {
        defaultLocale: 'catalog', strategy: 'prefix', differentDomains: true,
        locales: [{ code: 'catalog', domain: 'other.test', _sitemap: 'catalog', _hreflang: 'en' }],
      } } })).rejects.toThrow('sitemap.autoI18n: false')
      await expect(configure('safe', { sitemap: { sources: ['/api/feeds/acme'] } }, 'single')).rejects.toThrow('Unverified Sitemap sources')
      await expect(configure('safe', { sitemap: { sitemapName: 'custom.xml' } })).rejects.toThrow('Unverified Sitemap generation')
      await expect(configure('safe', { sitemap: { experimentalWarmUp: true } })).rejects.toThrow('Unverified Sitemap generation')
      await expect(configure('update')).rejects.toThrow('Unsafe sitemap cache')
      await expect(configure('unverified')).rejects.toThrow('Unverified Sitemap build config')
      const catalog = { chunks: 1, sources: ['/api/feeds/acme'] }
      await expect(configure('safe', { sitemap: { sitemaps: { catalog } } })).rejects.toThrow('Unverified Sitemap sources')
      await expect(configure('safe', { sitemap: { zeroRuntime: true } })).rejects.toThrow('Unverified Sitemap generation')
      await expect(configure('safe', { nitro: { prerender: { routes: ['/sitemap_index.xml'] } } })).rejects.toThrow('Unsafe sitemap')
      await expect(configure('safe', { nitro: { prerender: { routes: ['/__sitemap__/catalog-0.xml'] } } })).rejects.toThrow('Unsafe sitemap prerender')
      await expect(configure('safe', { routeRules: { '/sitemap.xml': { cache: { maxAge: 60, swr: false } } } }, 'single')).rejects.toThrow('Unsafe sitemap cache')
      await expect(configure('safe', { routeRules: { '/sitemap_index.xml': { cache: { maxAge: 60, swr: false } } } })).rejects.toThrow('Unsafe sitemap cache')
      await expect(configure('safe', { routeRules: { '/__sitemap__/**': { swr: 80 } } })).rejects.toThrow('Unsafe sitemap swr')
      await expect(configure('safe', { routeRules: { '/api/feeds/**': { isr: 60 } } })).rejects.toThrow('Remove "isr"')
      await expect(configure('safe', { routeRules: { '/__sitemap__/**': { prerender: true } } })).rejects.toThrow('Unsafe sitemap prerender')
      await expect(configure('safe', { routeRules: { '/sitemap_index.xml': { headers: { 'cache-control': 'public' } } } })).rejects.toThrow('Unsafe sitemap headers')
      const asset = join(rootDir, 'public/sitemap_index.xml')
      await writeFile(asset, '<sitemapindex/>')
      try {
        await expect(configure('safe')).rejects.toThrow('Unsafe sitemap public asset')
      }
      finally {
        await rm(asset)
      }
    }, 60_000)
  }
})

const publicFixture = join(fixture, '../sitemap-public')

it('stops sitemap prerendering discovered while rendering a public page', async () => {
  const cli = fileURLToPath(new URL('../node_modules/nuxt/bin/nuxt.mjs', import.meta.url))
  const build = promisify(execFile)(process.execPath, [cli, 'build', publicFixture], {
    env: { ...process.env, TEST_DISCOVER_SITEMAP: '1', NO_COLOR: '1', NUXT_TELEMETRY_DISABLED: '1' },
  })
  await expect(build).rejects.toThrow('Cannot prerender scoped or unverified page "/sitemap.xml"')
})

describe('public page discovery', async () => {
  await setup({ rootDir: publicFixture })

  it('keeps the page shared and builds its sitemap separately on each host', async () => {
    const dir = useTestContext().nuxt!.options.nitro.output!.dir!
    const files = await readdir(join(dir, 'public'), { recursive: true })
    expect(files).toContain('public-info/index.html')
    expect(files).not.toContain('sitemap.xml')
    for (const host of [acme, globex, acme]) {
      const result = await fetchWithHost('/sitemap.xml', host)
      expect(result.status).toBe(200)
      expect(result.headers['cache-control']).toBe('no-cache, no-store')
      expect(result.body).toContain(`<loc>http://${host}/public-info</loc>`)
      expect(result.body).not.toContain(host === acme ? globex : acme)
    }
    const unknown = await fetchWithHost('/sitemap.xml', 'unknown.localhost')
    expect(unknown.status).toBe(404)
    expect(unknown.headers['cache-control']).toBe('no-store')
  })
})

describe('development sitemap previews', async () => {
  await setup({ rootDir: publicFixture, dev: true })

  it('uses the requested localhost port for previews and the configured apex for canonical links', async () => {
    for (const host of ['localhost', 'localhost:4100', 'www.localhost:4100', acme, globex]) {
      const canonical = [acme, globex].includes(host) ? 'http://' + host : 'https://directory.test'
      for (const suffix of ['', '?canonical']) {
        const res = await fetchWithHost('/sitemap.xml' + suffix, host)
        expect(res.status, host + suffix).toBe(200)
        expect(res.headers['cache-control']).toContain('no-store')
        expect(res.body).toContain(`<loc>${suffix ? canonical : 'http://' + host}/public-info</loc>`)
      }
    }
    const spoofed = await fetchWithHost('/sitemap.xml', 'localhost', { headers: { 'x-forwarded-host': acme } })
    expect(spoofed.status).toBe(400)
    expect(spoofed.headers['cache-control']).toBe('no-store')
  })

  it.each([
    ['NUXT_SITE_HOST_OVERRIDE', 'other.test'],
    ['NUXT_SITE_PORT_OVERRIDE', '4400'],
  ])('rejects a conflicting %s on localhost', async (key, value) => {
    await startServer({ env: { [key]: value } })
    const res = await fetchWithHost('/sitemap.xml', 'localhost:4100')
    expect(res.status).toBe(503)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body).not.toContain('<loc>')
  })
})
