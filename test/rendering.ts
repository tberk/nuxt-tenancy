import { randomUUID } from 'node:crypto'
import { cp, mkdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPage, url } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, expect } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { control, fixture } from './prototype'

export const acme = 'acme.localhost'
export const globex = 'globex.localhost'
export const apex = 'localhost'
export const bootstrap = '/app/__tenancy'
export const billing = '/account/billing'
export const spa = '/account/spa'

export function copyFixture() {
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

export async function browser(host: string) {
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

export async function checkPages(rescanned: boolean) {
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

export async function shellMove() {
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

export async function invalidBootstrap(path: string, mode: 'production' | 'development') {
  for (const host of [acme, globex]) {
    const { page, setups, go, requests, issues, clear } = await browser(host)
    try {
      const response = await fetchWithHost(bootstrap, host)
      expect(response.headers['cache-control']).toBe('no-store')
      expect(response.body).not.toContain('private-plan')
      const { tenant, tenancy } = JSON.parse(response.body)
      // A valid response for the other tenant must fail even when its fields agree.
      const other = await fetchWithHost(bootstrap, host === acme ? globex : acme)
      expect(other.status).toBe(200)
      const wrongHost = { json: JSON.parse(other.body) }
      const failures = mode === 'development'
        ? [null, wrongHost]
        : [
            wrongHost,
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

export async function shells(name: string) {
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

export async function payloads() {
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

export async function exclusions(ssr: boolean) {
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

export async function cancelledNavigation() {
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
