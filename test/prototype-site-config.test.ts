import { randomUUID } from 'node:crypto'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPage, setup, url, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'
import { control, fixture } from './prototype'

const acme = 'acme.localhost'
const globex = 'globex.localhost'
const shop = 'shop.localhost'
const directory = 'https://directory.test'
const seo = 'https://globex.localhost'
const cookie = 'nuxt-tenancy-override=host%3Dacme.localhost'
type Phase = 'build' | 'dev' | 'rescan'
type Mode = 'configured' | 'forwarded' | 'off'

function copyFixture(first: boolean, mode: Mode) {
  const rootDir = fileURLToPath(new URL(`./.tmp/seo-${randomUUID()}`, import.meta.url))
  beforeAll(async () => {
    for (const dir of [fixture, join(fixture, '../seo')]) {
      await cp(dir, rootDir, {
        recursive: true,
        filter: path => !['.nuxt', '.output', 'node_modules'].includes(basename(path)),
      })
    }
    await writeFile(join(rootDir, 'settings.ts'), `export const first = ${first}, mode = '${mode}'`)
    await mkdir(join(rootDir, 'public'))
    await mkdir(join(rootDir, 'server/public'))
  })
  afterAll(() => rm(rootDir, { recursive: true, force: true }))
  return rootDir
}

async function request(host: string, path: string, headers: Record<string, string> = {}, status = 200) {
  const res = await fetchWithHost('/app' + path, host, { headers: { accept: 'text/html', ...headers } })
  expect(res.status, host + path + res.body.slice(0, 500)).toBe(status)
  if (status !== 302)
    expect(res.headers.location).toBeUndefined()
  expect(res.body).not.toContain('private-plan')
  expect(res.body).not.toContain('spoofed')
  return res
}

function expected(mode: Mode, tenant: string | null, origin: string) {
  const enabled = mode !== 'off'
  const name = !enabled || !tenant ? 'Directory' : tenant === 'acme' ? 'Acme' : 'Globex'
  const env = mode === 'forwarded' ? 'production' : 'staging'
  return {
    name, env, url: enabled ? origin : directory,
    indexable: env === 'production' && tenant !== 'acme',
    description: 'Public directory',
    ...name === 'Acme' && { color: 'crimson' },
  }
}

function summary(site: ReturnType<typeof expected>, tenant: string | null, path: string) {
  const canonical = site.url + '/app' + path
  return [tenant ?? 'none', site.name, site.url, site.color, site.env, site.indexable, canonical, canonical].join('|')
}

async function handover(mode: Mode, phase: Phase) {
  async function fillAndHit(tenant: string, origin: string, headers: Record<string, string> = {}) {
    const site = expected(mode, tenant, origin)
    for (const suffix of ['', '/_payload.json']) {
      const path = '/cached' + suffix + '?phase=' + phase
      let fill
      for (const hit of [false, true]) {
        await control('trace')
        const res = await request(shop, path, headers)
        const trace = await control('trace')
        expect(trace).toContain('resolved')
        expect(trace).toContain('read')
        expect(trace.includes('write'), trace.join(',')).toBe(!hit)
        expect(trace.includes('render')).toBe(!hit && !suffix)
        if (phase === 'rescan')
          expect(res.headers['x-rescan']).toBe(site.name)
        expect(res.headers['x-site']).toBe(site.name)
        if (hit)
          expect(res.headers['x-fill']).toBe(fill)
        fill = res.headers['x-fill']
        expect(fill).toBeTruthy()
        const text = summary(site, tenant, '/cached')
        if (suffix)
          expect(JSON.parse(res.body)).toContain(text)
        else {
          expect(res.body).toContain(text)
          expect(res.body).toContain(`rel="canonical" href="${site.url}/app/cached"`)
        }
        if (site.name !== 'Acme')
          expect(res.body).not.toContain('crimson')
      }
    }
  }

  await fillAndHit('acme', seo)
  await control('hold')
  const parent = request(shop, '/api/parent')
  try {
    await expect.poll(async () => (await control()).pending).toBe(true)
    await control('move')
    await fillAndHit('globex', 'http://globex.localhost')
    if (mode === 'forwarded') {
      await fillAndHit('globex', 'https://globex.localhost:4400', {
        'x-forwarded-host': 'acme.localhost, shop.localhost:4400',
        'x-forwarded-proto': 'https',
      })
    }
    if (phase !== 'build')
      await fillAndHit('acme', 'http://shop.localhost', { cookie })
  }
  finally {
    await control('release')
  }
  const { before, after, initial, pinned, ordinary } = JSON.parse((await parent).body)
  expect(before).toBe(expected(mode, 'acme', seo).name)
  expect(after).toBe(before)
  expect(pinned).toMatchObject({ tenant: 'acme', ...expected(mode, 'acme', seo) })
  expect(ordinary).toMatchObject({ tenant: 'globex', ...expected(mode, 'globex', 'http://globex.localhost') })
  expect(ordinary.color).toBeUndefined()
  expect(new Set([initial.id, pinned.initial.id, ordinary.initial.id]).size).toBe(3)
  await control('reset')
}

async function browser(mode: Mode, phase: Phase) {
  const page = await createPage()
  page.setDefaultTimeout(8000)
  const target = new URL(url('/app/'))
  const issues: string[] = []
  page.on('pageerror', e => issues.push(e.message))
  page.on('console', (m) => {
    if (/hydration.*mismatch|mismatch.*hydrat/i.test(m.text()))
      issues.push(m.text())
  })
  let requests = 0
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/app/__tenancy')
      requests++
  })

  async function check(path: string, tenant: string | null, origin: string) {
    const site = expected(mode, tenant, origin)
    await page.waitForFunction(path => document.body.dataset.summary?.endsWith(path), path)
    expect(await page.getAttribute('body', 'data-summary')).toBe(summary(site, tenant, path))
    expect(await page.title()).toBe(site.name)
    await expect.poll(() => page.locator('link[rel=canonical]').evaluateAll(links => links.map(link => link.getAttribute('href'))))
      .toEqual([site.url + '/app' + path])
    expect(new URL(page.url()).hostname).toBe(target.hostname)
  }

  try {
    for (const [host, tenant, origin] of [
      [acme, 'acme', seo],
      [globex, 'globex', 'http://globex.localhost:' + target.port],
      ['localhost', null, mode === 'forwarded' ? 'http://localhost:' + target.port : directory],
    ] as const) {
      target.hostname = host
      for (const path of ['/cached', '/spa', ...phase === 'build' && mode !== 'forwarded' ? ['/shared'] : []]) {
        requests = 0
        const ready = path === '/shared' ? page.waitForResponse(res => new URL(res.url()).pathname === '/app/__tenancy') : null
        const response = await page.goto(target.href + path.slice(1), { waitUntil: 'hydration' })
        if (path === '/cached') {
          const fill = response!.headers()['x-fill']
          expect(fill).toBeTruthy()
          const hit = await page.goto(target.href + 'cached', { waitUntil: 'hydration' })
          expect(hit!.headers()['x-fill']).toBe(fill)
        }
        if (ready)
          await (await ready).finished()
        else
          await check(path, tenant, origin)
        await page.click('#next')
        await check('/catalog', tenant, origin)
        expect(requests).toBe(path === '/cached' ? 0 : 1)
      }
    }
    // The shell and bootstrap are separate admissions. No Acme-only
    // metadata may survive when the first client setup belongs to Globex.
    target.hostname = shop
    requests = 0
    await page.route('**/app/__tenancy', async (route) => {
      await control('move')
      await route.continue()
    }, { times: 1 })
    const shell = await page.goto(target.href + 'spa', { waitUntil: 'hydration' })
    expect(await shell!.text()).not.toContain('crimson')
    await check('/spa', 'globex', 'http://globex.localhost:' + target.port)
    expect(requests).toBe(1)
    if (phase !== 'build') {
      await page.context().addCookies([{ name: 'nuxt-tenancy-override', value: 'host%3Dacme.localhost', url: target.origin }])
      await page.goto(target.href + 'spa', { waitUntil: 'hydration' })
      await check('/spa', 'acme', target.origin)
    }
    expect(issues).toEqual([])
  }
  finally {
    await page.close()
  }
}

async function probe(mode: Mode, phase: Phase) {
  await control('reset')
  const trust = mode === 'forwarded'
  const dev = phase !== 'build'
  // Keep the requested port distinct from the dev listener.
  const localHost = new URL(url('/')).port === '4100' ? 'localhost:4101' : 'localhost:4100'
  const localOrigin = 'http://' + localHost
  const forward = { 'x-forwarded-host': 'acme.localhost, globex.localhost:4000', 'x-forwarded-proto': 'https' }
  const cases = [
    [acme, 'acme', seo, {}],
    [globex, 'globex', 'http://globex.localhost', {}],
    [shop, 'acme', seo, {}],
    ['localhost', null, trust ? 'http://localhost' : directory, {}],
    ['www.localhost:3300', null, trust ? 'http://www.localhost:3300' : directory, {}],
    ['outside.test', 'globex', 'http://outside.test', {}],
    [acme, trust ? 'globex' : 'acme', trust ? 'https://globex.localhost:4000' : seo, forward],
    [globex, trust ? 'acme' : 'globex', trust ? seo : 'http://globex.localhost', { 'x-forwarded-host': acme, 'x-forwarded-proto': 'https' }],
    [globex, trust ? null : 'globex', trust ? 'https://www.localhost:4400' : 'http://globex.localhost', { 'x-forwarded-host': 'www.localhost:4400', 'x-forwarded-proto': 'https' }],
    [localHost, null, trust ? localOrigin : directory, {}],
    [localHost, dev ? 'acme' : null, dev || trust ? localOrigin : directory, { cookie }],
  ] as const
  for (const [host, tenant, origin, headers] of cases) {
    const site = expected(mode, tenant, origin)
    const api = await request(host, '/api/target', headers)
    const data = JSON.parse(api.body)
    expect(data, host).toMatchObject({
      tenant, ...site, hook: site.name, initial: { name: 'Directory' },
      canonical: site.url + '/app/catalog', based: site.url + '/app/catalog',
    })
    if (host === shop)
      expect(data.link).toBe('http://acme.localhost/app/catalog')
    if (dev && host === localHost) {
      expect(new URL(data.initial.origin).origin).not.toBe(localOrigin)
      const preview = mode === 'off' ? data.initial.origin : localOrigin + '/'
      expect(data.preview).toBe(preview + 'app/catalog')
    }
    expect(api.headers['x-site']).toBe(site.name)
    expect(data.color).toBe(site.color)
    if ('x-forwarded-host' in headers && headers['x-forwarded-host'] === acme)
      expect(data.initial.origin).toContain(acme)
    const bootstrap = await request(host, '/__tenancy', headers)
    expect(bootstrap.headers['cache-control']).toBe('no-store')
    const state = JSON.parse(bootstrap.body)
    expect(state.tenant?.id ?? null).toBe(tenant)
    expect(state.site).toEqual(tenant && mode !== 'off' ? site : undefined)
  }
  if (dev) {
    const custom = await request('localhost', '/api/target?custom-preview')
    expect(JSON.parse(custom.body).preview).toBe('https://preview.test/app/catalog')
    if (trust) {
      const proxy = await request(acme, '/api/target', { 'x-forwarded-host': 'localhost:4400', 'x-forwarded-proto': 'https' })
      expect(JSON.parse(proxy.body)).toMatchObject({ tenant: null, preview: 'https://localhost:4400/app/catalog' })
    }
    else if (mode === 'configured') {
      const spoofed = await request(localHost, '/api/target', { 'x-forwarded-proto': 'https' })
      expect(JSON.parse(spoofed.body).preview).toBe(localOrigin + '/app/catalog')
    }
  }
  await request('unknown.localhost', '/__tenancy', {}, 404)
  const nested = await request(acme, '/nested')
  const skipped = JSON.parse(String(nested.headers['x-skipped']))
  expect(skipped).toEqual({ name: 'Directory', tenant: null })
  const child = JSON.parse(String(nested.headers['x-child']))
  expect(child).toMatchObject({ tenant: 'globex', ...expected(mode, 'globex', 'http://globex.localhost') })
  expect(nested.body.includes('Child write'), 'child changed parent payload').toBe(false)
  expect(child.color).toBeUndefined()
  expect(child.initial.name).toBe('Directory')
  expect(child.initial.id).not.toBe(nested.headers['x-parent'])
  expect(nested.body).toContain(summary(expected(mode, 'acme', seo), 'acme', '/nested'))
  const refined = await request(globex, '/api/target?refine')
  expect(JSON.parse(refined.body).name).toBe('Refined')
  const move = await request(shop, '/move', {}, 302)
  expect(move.headers.location).toBe('http://acme.localhost/app/catalog')
  await request(acme, '/move')
  await request(globex, '/move')
  await handover(mode, phase)
  await browser(mode, phase)
}

for (const first of [true, false]) {
  for (const mode of ['configured', 'forwarded', 'off'] as const) {
    for (const dev of [false, true]) {
      describe(`Site Config ${first ? 'first' : 'last'} ${mode} ${dev ? 'dev' : 'build'}`, async () => {
        const rootDir = copyFixture(first, mode)
        await setup({ rootDir, dev, browser: true })

        it('isolates SEO metadata without selecting a route', async () => {
          const nuxt = useTestContext().nuxt!
          expect(nuxt.options.runtimeConfig['nuxt-site-config']).toMatchObject({ version: '5.2.0' })
          const order = ['nuxt-site-config', 'nuxt-tenancy']
          const installed = nuxt.options._installedModules.map(m => m.meta.name).filter(name => name && order.includes(name))
          expect(installed).toEqual(first ? order : order.reverse())
          if (!dev) {
            await assertBuild(nuxt.options.nitro.output!.dir!)
            return probe(mode, 'build')
          }
          await nuxt.close()
          const instance = await control('instance')
          expect(instance.id).toBeTruthy()
          if (process.env.EXPECTED_NITRO_VERSION)
            expect(instance.major).toBe(Number(process.env.EXPECTED_NITRO_VERSION.split('.')[0]))
          await probe(mode, 'dev')
          await writeFile(join(rootDir, 'server/middleware/00-rescan.ts'), `
            import { defineEventHandler } from 'nuxt/server'
            export default defineEventHandler((event) => {
              event.res.headers.set('x-rescan', getSiteConfig(event).name)
            })
          `)
          await expect.poll(async () => (await request(acme, '/api/target')).headers['x-rescan'], { timeout: 20_000 }).toBe(expected(mode, 'acme', seo).name)
          expect(await control('instance')).toEqual(instance)
          await probe(mode, 'rescan')
        }, 120_000)
      })
    }
  }
}
