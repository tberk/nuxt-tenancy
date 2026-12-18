import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { getNitroVersion } from '@nuxt/kit'
import { createPage, setup, url, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'
import { control, fixture } from './prototype'

function copyFixture() {
  const rootDir = fileURLToPath(new URL(`./.tmp/rendering-${randomUUID()}`, import.meta.url))
  beforeAll(async () => {
    for (const dir of [fixture, join(fixture, '../rendering')]) {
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

const acme = 'acme.localhost'
const globex = 'globex.localhost'
const apex = 'localhost'
const bootstrap = '/app/__tenancy'
const billing = '/account/billing'
const spa = '/account/spa'

async function browser(host: string) {
  const page = await createPage()
  page.setDefaultTimeout(8000)
  const target = new URL(url('/app/'))
  target.hostname = host
  const issues: string[] = []
  const requests: string[] = []
  page.on('pageerror', e => issues.push(e.message))
  page.on('console', (m) => {
    if (/hydration.*mismatch|mismatch.*hydrat/i.test(m.text()))
      issues.push(m.text())
  })
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === bootstrap)
      requests.push(req.url())
  })
  await page.addInitScript('window.setups = []')
  const setups = () => page.evaluate<string[]>('window.setups')
  const go = (path: string) => page.goto(target.href + path.slice(1), { waitUntil: 'hydration' })
  async function clear(id = 'clear') {
    await page.click('#' + id)
    await page.waitForSelector('body[data-cleared]')
    await page.evaluate(() => {
      delete document.body.dataset.cleared
    })
  }
  return { page, setups, go, issues, requests, clear }
}

async function checkPages(rescanned: boolean) {
  // The parent requires a tenant, the wildcard rule requires apex.
  // 'any' only cancels the restriction in its own layer.
  const cases = [
    [acme, 'billing', 'ACME'],
    [globex, 'billing', 'GLOBEX'],
    [apex, 'billing', 'meta'],
    [apex, 'conflict', 'meta'],
    [acme, 'conflict', 'rule'],
    [apex, 'login', 'apex'],
    [globex, 'login', 'rule'],
    [acme, 'open', 'ACME'],
    ['admin.localhost', 'open', 'reserved'],
    ['admin.localhost', 'billing', 'meta'],
    ['admin.localhost', 'login', 'rule'],
    ...rescanned ? [[apex, 'added', 'meta'], [globex, 'added', 'GLOBEX']] as const : [],
  ] as const
  for (const [host, name, result] of cases) {
    const path = '/account/' + name
    const denied = result === 'meta' || result === 'rule'
    const expected = denied ? [] : ['parent', name]
    const label = host + path
    await control('trace')
    const res = await fetchWithHost('/app' + path + '?token=secret', host, { headers: { accept: 'text/html' } })
    expect(res.status, label + res.body.slice(0, 250)).toBe(denied ? 404 : 200)
    const trace: string[] = await control('trace')
    expect(trace.filter(x => x.startsWith('setup:')), label).toEqual(expected.map(x => 'setup:' + x))
    expect(res.body).not.toContain('private-plan')
    if (result === 'rule') {
      expect(res.body).toBe('Not Found')
      expect(res.headers['cache-control']).toBe('no-store')
      expect(trace).not.toContain('middleware')
    }
    else if (denied) {
      expect(res.body).toContain('Page not found: ' + path + '</p>')
    }
    else {
      expect(res.body, label).toContain(name + '|' + result)
    }

    const { page, setups, go, issues, requests, clear } = await browser(host)
    try {
      if (result !== 'rule') {
        await go(path + '?token=secret#fragment')
        if (denied) {
          expect(await page.textContent('#error')).toBe('404')
          await clear()
          expect(await page.textContent('#error')).toBe('404')
          await clear('redirect')
          expect(await page.textContent('#error')).toBe('404')
          await clear('home')
          await page.waitForSelector('#links')
        }
        else {
          expect((await page.textContent('#page'))?.trim()).toBe(name + '|' + result)
        }
        expect(await setups(), label).toEqual(expected)
      }
      await go('/')
      await page.click('#' + name)
      await page.waitForURL('**/app' + path + '?token=secret#fragment')
      if (denied) {
        expect(await page.textContent('#error')).toBe('404')
        expect(await page.textContent('#message')).toBe('Page not found: ' + path)
      }
      else {
        expect((await page.textContent('#page'))?.trim()).toBe(name + '|' + result)
      }
      if (denied)
        await clear()
      expect(await setups(), label).toEqual(expected)
      expect(issues, label).toEqual([])
      expect(requests, label).toEqual([])
    }
    finally {
      await page.close()
    }
  }
}

async function shells(name: string) {
  for (const host of [acme, globex, apex]) {
    const { page, go, issues, setups, requests, clear } = await browser(host)
    try {
      const owner = host.split('.')[0]!.toUpperCase()
      // Keep the response pending until the guard really is waiting.
      const gate = Promise.withResolvers<boolean>()
      await page.route('**/__tenancy', async (route) => {
        await gate.promise
        await route.continue()
      }, { times: 1 })
      // Start listening before navigation. Loading the dev bundle can take
      // longer than the default poll timeout, even before bootstrap starts.
      const waiting = page.waitForRequest('**' + bootstrap).then(async () => {
        await page.waitForSelector('body[data-waiting]', { state: 'attached' })
        expect(await setups()).toEqual([])
      }).finally(() => gate.resolve(true))
      const [response] = await Promise.all([go('/account/' + name), waiting])
      expect(response!.status()).toBe(200)
      expect(await response!.text()).not.toContain('id="page"')
      expect(requests).toHaveLength(1)
      if (host === apex) {
        expect(await page.textContent('#error')).toBe('404')
        await clear()
        expect(await page.textContent('#error')).toBe('404')
        expect(await setups()).toEqual([])
        for (const path of ['/only', '/only/_payload.json']) {
          const denied = await fetchWithHost('/app' + path, host)
          expect(denied.status).toBe(404)
          expect(denied.body).toBe('Not Found')
        }
      }
      else {
        expect((await page.textContent('#page'))?.trim()).toBe(name + '|' + owner)
        expect(await setups()).toEqual(['parent', name])
        await go('/only')
        expect((await page.textContent('#page'))?.trim()).toBe('only|' + owner)
        expect(await setups()).toEqual(['only'])
      }
      expect(issues).toEqual([])
    }
    finally {
      await page.close()
    }
  }
}

async function payloads() {
  for (const host of [acme, globex, apex]) {
    const headers = { accept: 'application/json' }
    await control('trace')
    const response = await fetchWithHost('/app/account/report/_payload.json', host, { headers })
    const trace: string[] = await control('trace')
    if (host === apex) {
      expect(response.status).toBe(404)
      expect(trace.filter(x => x.startsWith('setup:'))).toEqual([])
    }
    else {
      expect(response.status).toBe(200)
      expect(JSON.parse(response.body)).toContain(host === acme ? 'report|ACME' : 'report|GLOBEX')
      expect(response.body).not.toContain('private-plan')
    }
  }
}

async function invalidBootstrap(path: string) {
  for (const host of [acme, globex]) {
    const { page, setups, go, requests, issues, clear } = await browser(host)
    try {
      const response = await fetchWithHost(bootstrap, host)
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.body).not.toContain('private-plan')
      const { tenant, tenancy } = JSON.parse(response.body)
      const failures = [
        null,
        { status: 503 },
        { status: 302, headers: { location: bootstrap } },
        { body: '{broken', contentType: 'application/json' },
        { json: { tenancy: null, tenant: null } },
        { json: { tenant: null, tenancy } },
        { json: { tenant, tenancy: { ...tenancy, state: 'apex' } } },
        { json: { tenant, tenancy: { ...tenancy, host: host === acme ? globex : acme } } },
        { json: { tenant, tenancy: { ...tenancy, tenantId: 'other' } } },
        { json: { tenant: { id: tenant.id }, tenancy } },
        { json: { tenant: { ...tenant, private: { plan: 'private-plan' } }, tenancy } },
        { json: { tenant, tenancy: { ...tenancy, address: { domain: 'other.localhost' } } } },
        { json: { tenant, tenancy, site: [] } },
      ]
      for (const failure of failures) {
        await page.route('**/__tenancy', route => failure ? route.fulfill(failure) : route.abort(), { times: 1 })
        await go(path)
        expect(await page.textContent('#error')).toBe('503')
        expect(await page.getAttribute('body', 'data-resolutions')).toBeNull()
        expect(await page.content()).not.toContain('private-plan')
        await clear()
        expect(await page.textContent('#error')).toBe('503')
        if (!failure) {
          await clear('redirect')
          expect(await page.textContent('#error')).toBe('503')
        }
        expect(await setups()).toEqual([])
      }
      expect(requests).toHaveLength(failures.length)
      await go(path)
      const name = path.split('/').pop()!
      expect((await page.textContent('#page'))?.trim()).toBe(name + '|' + tenant.public.name)
      expect(await setups()).toEqual(['parent', name])
      expect(issues).toEqual([])
    }
    finally {
      await page.close()
    }
  }
}

async function sharedPage(dev: boolean) {
  // The dev server still renders this route per request. A live render
  // cannot demonstrate what the crawler left in public output.
  if (dev) {
    for (const host of [acme, globex]) {
      const { page, go, requests, issues } = await browser(host)
      try {
        await go('/shared')
        const owner = host === acme ? 'ACME' : 'GLOBEX'
        expect(await page.textContent('#initial')).toBe('public|' + owner)
        expect(await page.title()).toBe('Shared ' + owner)
        await page.click('#billing')
        expect((await page.textContent('#page'))?.trim()).toBe('billing|' + owner)
        expect(requests).toEqual([])
        expect(issues).toEqual([])
      }
      finally {
        await page.close()
      }
    }
    return
  }

  for (const suffix of ['', '/_payload.json']) {
    const read = (host: string) => fetchWithHost('/app/shared' + suffix, host)
    const { body, status } = await read(acme)
    expect(status).toBe(200)
    const second = await read(globex)
    expect(second.status).toBe(200)
    expect(second.body).toBe(body)
    expect(body).not.toMatch(/acme|globex|private-plan/i)
    if (suffix)
      expect(JSON.parse(body)).toContain('public|empty')
    else
      expect(body).toContain('<title>Shared empty</title>')
  }

  for (const host of [acme, globex, apex, 'unknown.localhost']) {
    const { page, go, setups, issues, requests } = await browser(host)
    const gate = Promise.withResolvers<boolean>()
    try {
      await page.route('**/__tenancy', async (route) => {
        await gate.promise
        await route.continue()
      })
      await Promise.all([page.waitForRequest('**' + bootstrap), go('/shared')])
      expect(await page.textContent('#initial')).toBe('public|empty')
      await page.evaluate(() => {
        delete document.body.dataset.waiting
      })
      await page.click('#billing')
      await page.waitForSelector('body[data-waiting]')
      expect(await setups()).toEqual(['shared'])
      gate.resolve(true)
      if (host === apex || host === 'unknown.localhost') {
        expect(await page.textContent('#error')).toBe(host === apex ? '404' : '503')
        expect(await setups()).toEqual(['shared'])
      }
      else {
        expect((await page.textContent('#page'))?.trim()).toBe(host === acme ? 'billing|ACME' : 'billing|GLOBEX')
        expect(await setups()).toEqual(['shared', 'parent', 'billing'])
      }
      expect(requests).toHaveLength(1)
      expect(issues).toEqual([])
    }
    finally {
      gate.resolve(true)
      await page.close()
    }
  }
}

async function exclusions(ssr: boolean) {
  for (const host of [acme, globex]) {
    const { page, go, requests, issues } = await browser(host)
    try {
      const expected = host === acme ? 'billing|ACME' : 'billing|GLOBEX'
      await go('/excluded?test=1')
      expect(await page.textContent('#empty')).toBe('empty|empty|empty')
      expect(await page.getAttribute('body', 'data-resolutions')).toBeNull()
      expect(requests).toEqual([])
      await page.click('#billing')
      expect((await page.textContent('#page'))?.trim()).toBe(expected)
      expect(requests).toHaveLength(1)

      await go(billing)
      await page.click('#exclude')
      expect(await page.textContent('#empty')).toBe('empty|empty|empty')
      await page.click('#billing')
      expect((await page.textContent('#page'))?.trim()).toBe(expected)
      expect(await page.getAttribute('body', 'data-resolutions')).toBe('tenant')
      expect(requests).toHaveLength(ssr ? 1 : 2)
      expect(issues).toEqual([])
    }
    finally {
      await page.close()
    }
  }
}

async function cancelledNavigation() {
  for (const host of [acme, globex]) {
    const { page, go } = await browser(host)
    const id = host.split('.')[0]!
    const readers = () => page.evaluate('window.readers()')
    const navigate = (path: string) => page.evaluate(`window.navigate(${JSON.stringify(path)})`)
    try {
      for (const start of ['/', '/excluded']) {
        await go(start)
        const excluded = start === '/excluded'
        const target = excluded ? billing : '/excluded'
        const expected = excluded ? [start, null, null] : [start, id, 'tenant']
        for (const guard of ['back', 'abort', 'throw']) {
          await navigate(target + '?guard=' + guard)
          expect(await page.getAttribute('body', 'data-guard')).toBe(excluded ? id : 'empty')
          expect(await readers(), start + ' ' + guard).toEqual(expected)
        }
        // The previous page stays mounted while an app guard is running.
        const held = navigate(target + '?guard=hold')
        await page.waitForFunction('!!window.release')
        try {
          expect(await readers()).toEqual(expected)
          await navigate(start + '?new')
        }
        finally {
          await page.evaluate('window.release()')
          await held
        }
        expect(await readers()).toEqual(expected)
      }
    }
    finally {
      await page.close()
    }
  }
}

async function excludedErrors() {
  for (const host of [acme, globex]) {
    const { page, go, requests, issues } = await browser(host)
    try {
      for (const [path, status] of [['/excluded/missing?q=1', 404], ['/excluded?fail=1', 500]] as const) {
        await control('trace')
        const response = await go(path)
        expect(response!.status()).toBe(status)
        expect(await response!.text()).not.toMatch(/acme-site|globex-site|acme-color|private-plan/)
        expect(await page.textContent('#readers')).toBe('empty|empty')
        const trace = await control('trace')
        expect(trace).toContain('error-request')
        expect(trace).not.toContain('lookup')
      }
      expect(requests).toEqual([])
      expect(issues).toEqual([])
    }
    finally {
      await page.close()
    }
  }
  const direct = await fetchWithHost('/app/__nuxt_error?url=/excluded', 'unknown.localhost')
  expect(direct.status).toBe(404)
  expect(direct.body).toBe('Not Found')
}

async function shellMove() {
  const { page, go, requests } = await browser('shop.localhost')
  try {
    await control('reset')
    const first = await fetchWithHost(bootstrap, 'shop.localhost')
    expect(JSON.parse(first.body).tenant.id).toBe('acme')
    expect(first.headers['cache-control']).toBe('no-store')
    await page.route('**/__tenancy', async (route) => {
      await control('move')
      await route.continue()
    }, { times: 1 })
    const response = await go(spa)
    expect(await response!.text()).not.toMatch(/acme-site|acme-color|private-plan/)
    expect((await page.textContent('#page'))?.trim()).toBe('spa|GLOBEX')
    expect(await page.getAttribute('body', 'data-site')).toBe('globex-site|')
    expect(requests).toHaveLength(1)
  }
  finally {
    await control('reset')
    await page.close()
  }
}

async function move() {
  const { page, setups, go, requests } = await browser('shop.localhost')
  try {
    await control('reset')
    await go('/')
    await control('move')
    await page.click('#replace')
    await page.click('#billing')
    expect((await page.textContent('#page'))?.trim()).toBe('billing|ACME')
    await go(billing)
    expect((await page.textContent('#page'))?.trim()).toBe('billing|GLOBEX')
    expect(await setups()).toEqual(['parent', 'billing'])
    expect(requests).toEqual([])
  }
  finally {
    await control('reset')
    await page.close()
  }
}

async function rescan(rootDir: string, ssr: boolean) {
  const source = await readFile(join(rootDir, 'pages/account/billing.vue'), 'utf8')
  await writeFile(join(rootDir, 'pages/account/added.vue'), source.replaceAll('billing', 'added'))
  if (ssr)
    await expect.poll(async () => (await fetchWithHost('/app/account/added', globex)).body, { timeout: 20_000 }).toContain('added|GLOBEX')
  await writeFile(join(rootDir, 'server/middleware/rescan.ts'), `
    import { defineEventHandler } from 'nuxt/server'
    export default defineEventHandler(event => { event.res.headers.set('x-rescan', 'yes') })
  `)
  await expect.poll(async () => (await fetchWithHost('/app/', acme)).headers['x-rescan'], { timeout: 20_000 }).toBe('yes')
  // The new route takes over from the SPA renderer without a restart.
  await writeFile(join(rootDir, 'server/api/rescan.get.ts'), `
    export default defineEventHandler(event => getSiteConfig(event).name)
  `)
  for (const host of [acme, globex])
    await expect.poll(async () => (await fetchWithHost('/app/api/rescan', host)).body, { timeout: 20_000 }).toBe(host.split('.')[0] + '-site')
}

for (const dev of [false, true]) {
  for (const ssr of [true, false]) {
    describe(`rendering in ${dev ? 'development' : 'production'} (ssr ${ssr})`, async () => {
      const rootDir = copyFixture()
      await setup({ rootDir, dev, browser: true, nuxtConfig: { ssr } })

      async function probe(rescanned: boolean) {
        if (ssr) {
          await payloads()
          await checkPages(rescanned)
          await move()
          await sharedPage(dev)
        }
        await exclusions(ssr)
        await shellMove()
        await shells(ssr ? 'spa' : rescanned ? 'added' : 'billing')
        await invalidBootstrap(ssr ? spa : billing)
      }

      it('enforces both scopes before setup', async () => {
        if (dev)
          await useTestContext().nuxt!.close()
        else
          await assertBuild(useTestContext().nuxt!.options.nitro.output!.dir!)
        const instance = await control('instance')
        expect(instance.id).toBeTruthy()
        if (process.env.EXPECTED_NITRO_VERSION)
          expect(instance.major).toBe(Number(process.env.EXPECTED_NITRO_VERSION.split('.')[0]))

        await probe(false)
        if (!dev && ssr) {
          await cancelledNavigation()
          await excludedErrors()
        }
        if (dev) {
          await rescan(rootDir, ssr)
          await probe(true)
          expect(await control('instance')).toEqual(instance)
        }
      }, 180_000)
    })
  }
}

for (const ssr of [false, true]) {
  describe(`without pages (ssr ${ssr})`, async () => {
    await setup({ rootDir: join(fixture, '../no-pages'), browser: true, nuxtConfig: { ssr } })

    it('keeps Site Config in server middleware and handlers but out of shells', async () => {
      for (const host of [acme, globex]) {
        const id = host.split('.')[0]!
        const site = 'https://' + id + '.test'
        for (const [path, value] of [
          ['/api/site/one', id + '-site'],
          ['/robots.txt', 'Sitemap: ' + site + '/app/sitemap.xml'],
          ['/sitemap.xml', '<loc>' + site + '/app/hello</loc>'],
        ] as const) {
          const result = await fetchWithHost('/app' + path, host, { headers: { accept: 'text/html' } })
          expect(result.status, path).toBe(200)
          expect(result.headers['x-site'], path).toBe(id + '-site')
          expect(result.body, path).toContain(value)
        }
        const post = await fetchWithHost('/app/api/submit', host, { method: 'POST' })
        expect(post.body).toBe(id + '-site')
        for (const path of ['/spa', '/api/missing', '/api/submit']) {
          const shell = await fetchWithHost('/app' + path, host)
          expect(shell.headers['x-site'], path).toBe('Directory')
          expect(shell.body).not.toMatch(/acme-site|globex-site/)
        }
        // A literal POST overlaps a dynamic GET. h3 v1 remembers the
        // renderer fallback from PUT on the literal route, even for GET.
        const path = '/app/api/site/new'
        const put = await fetchWithHost(path, host, { method: 'PUT' })
        expect(put.headers['x-site']).toBe('Directory')
        const get = await fetchWithHost(path, host)
        if (getNitroVersion(useTestContext().nuxt!) === 2) {
          expect(get.body).toContain('<!DOCTYPE html>')
          expect(get.body).not.toMatch(/acme-site|globex-site/)
        }
        else {
          expect(get.body).toBe(id + '-site')
        }
      }
    })

    it('restores both readers after unsuccessful navigation', cancelledNavigation)

    it('rejects a gateway hostname that differs from the browser hostname', async () => {
      for (const host of [acme, globex]) {
        const { page, go, setups, requests } = await browser(host)
        try {
          await page.setExtraHTTPHeaders({ 'x-forwarded-host': host === acme ? globex : acme })
          await go('/')
          expect(await page.textContent('#error')).toBe('503')
          expect(await setups()).toEqual([])
          expect(requests).toHaveLength(ssr ? 0 : 1)
        }
        finally {
          await page.close()
        }
      }
    })

    it('stops app.vue before setup on failed bootstrap or missing SSR state', async () => {
      for (const host of [acme, globex]) {
        const { page, go, setups, requests } = await browser(host)
        try {
          if (ssr) {
            await page.route('**/app/', async (route) => {
              const response = await route.fetch()
              const body = (await response.text()).replace('$snuxt-tenancy', '$somitted')
              await route.fulfill({ response, body })
            }, { times: 1 })
          }
          else {
            await page.route('**/__tenancy', route => route.fulfill({ status: 503 }), { times: 1 })
          }
          await go('/')
          expect(await page.textContent('#error')).toBe('503')
          await page.click('#error')
          expect(await page.textContent('#error')).toBe('503')
          expect(await setups()).toEqual([])
          await go('/')
          expect(await page.textContent('#app')).toBe(host.split('.')[0])
          expect(await setups()).toEqual(['app'])
          expect(requests).toHaveLength(ssr ? 0 : 2)
        }
        finally {
          await page.close()
        }
      }
    })
  })
}

describe('scoped generation', () => {
  const rootDir = copyFixture()

  it.each(['build', 'generate'])('fails nuxt %s before writing scoped outputs', async (command) => {
    const cli = fileURLToPath(new URL('../node_modules/nuxt/bin/nuxt.mjs', import.meta.url))
    const logFile = join(rootDir, 'setups.log')
    await writeFile(logFile, '')
    // Crawl from /shared in the Node build. Also seed explicit routes
    // in the static CLI, which may discover additional pages itself.
    const blocked = [billing, '/account/login/_payload.json', spa, spa + '/_payload.json', '/only', '/only/_payload.json']
    const output = join(rootDir, '.output/public')
    await rm(output, { recursive: true, force: true })
    const result = await promisify(execFile)(process.execPath, [cli, command, rootDir], {
      env: { ...process.env, RENDER_PROBE: command === 'generate' ? 'generate' : 'crawl' },
    }).catch((error: { code: number, stdout: string, stderr: string }) => error)
    const log = result.stdout + result.stderr
    expect('code' in result && result.code, log).toBe(1)
    if (command === 'generate') {
      expect(log).toContain('conflicts with prerender')
      expect(await readFile(logFile, 'utf8')).toBe('')
      await expect(readdir(output)).rejects.toMatchObject({ code: 'ENOENT' })
      return
    }
    expect(log).toContain('[nuxt-tenancy] Cannot prerender scoped or unverified page')
    // v2 retains the base in crawled route names, v3 strips it.
    const lines = log.split('\n').map(line => line.replace(/^(\s*)\/app\/(?=account|only|app\/repeated)/, '$1/'))
    expect(lines.some(line => line.trimStart().startsWith('/app/repeated (403')), log).toBe(true)
    for (const route of blocked) {
      const line = lines.findIndex(l => l.trimStart().startsWith(route + ' (403'))
      expect(line, route + log).toBeGreaterThanOrEqual(0)
      expect(lines[line + 1]).toContain('/shared')
    }
    const setups = await readFile(logFile, 'utf8')
    expect(setups).toContain('/shared|shared')
    for (const record of setups.trim().split('\n'))
      expect(record).toMatch(/^\/(?:shared|excluded|account\/open)(?:\/_payload\.json)?\|/)

    const files = await readdir(output, { recursive: true })
    expect(files).toContain('shared/index.html')
    expect(files).toContain('shared/_payload.json')
    expect(await readFile(join(output, 'repeated/index.html'), 'utf8')).toContain('Unscoped page')
    expect(files.some(path => path.startsWith('app/repeated'))).toBe(false)
    const scoped = files.filter(p => /^(?:app\/)?(?:account|only)(?:\/|\.|$)/.test(p))
    for (const file of scoped)
      expect(file).toMatch(/^(?:app\/)?account(?:\/open(?:\/.*)?)?$/)
  }, 120_000)
})
