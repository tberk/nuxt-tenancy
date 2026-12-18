import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { loadNuxt } from '@nuxt/kit'
import type { NuxtConfig } from '@nuxt/schema'
import { createPage, getServerLogs, setup, url, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'
import { nitroMajor, timedControl, timedSource } from './cache-rule'

const fixture = fileURLToPath(new URL('./fixtures/rules', import.meta.url))
const inlineRule = timedSource(23)

async function rules(path: string) {
  const res = await fetchWithHost('/app/api/rules?path=' + path, 'acme.localhost')
  expect(res.status).toBe(200)
  return JSON.parse(res.body)
}

async function checkResponses(host: string, path: string, age: number | false, result: string | null) {
  for (const suffix of ['', '/_payload.json']) {
    const headers = { accept: suffix ? 'application/json' : 'text/html' }
    const request = () => fetchWithHost('/app' + path + suffix, host, { headers })
    const res = await request()
    expect(res.status, host + path + suffix).toBe(result ? 200 : 404)
    if (!result)
      continue
    if (age === false)
      expect(res.headers['cache-control'] ?? '').not.toMatch(/s-maxage|stale-while-revalidate|max-age=[1-9]/)
    else
      expect(res.headers['cache-control']).toContain(timedControl(age))

    if (suffix) {
      // Only cached pages extract JSON. Otherwise the catch-all page can
      // answer this URL as HTML, still subject to the page's scope.
      if (age !== false)
        expect(JSON.parse(res.body)).toBeInstanceOf(Array)
      continue
    }
    expect(res.body).toContain(`<p id="result">${result}</p>`)
    const render = res.body.match(/data-render="\w+"/)?.[0]
    expect(render).toBeTruthy()
    expect((await request()).body.includes(render!), path).toBe(age !== false)
  }
}

async function probe(inline: number | false, browser: 'all' | 'inline' | 'none' = 'all') {
  const routes = [
    ['/zone/inherited', 'tenant', 71],
    ['/zone/module', 'apex', 43],
    ['/zone/open', 'any', false],
    ['/zone/named', 'tenant', 31],
    ['/zone/updated', 'any', 19],
    ['/inline-cache', 'tenant', inline],
    ['/exact', 'tenant', 37],
  ] as const
  const { instance } = await rules('/exact')
  expect(instance.id).toBeTruthy()
  if (process.env.EXPECTED_NITRO_VERSION)
    expect(instance.major).toBe(Number(process.env.EXPECTED_NITRO_VERSION.split('.')[0]))

  const server = new Map<string, Record<string, boolean>>()
  for (const [path, scope, age] of routes) {
    const { page, payload, instance: current } = await rules(path)
    expect(current).toEqual(instance)
    server.set(path, page.appMiddleware)
    for (const rule of [page, payload]) {
      expect(rule.tenancy, path).toBe(scope)
      expect(rule.appMiddleware).toMatchObject({
        'mark': scope !== 'any',
        'nuxt-tenancy-scope-tenant': scope === 'tenant',
        'nuxt-tenancy-scope-apex': scope === 'apex',
      })
      if (age === false) {
        // v2 exposes false. v3 drops disabled keys from matched rules.
        expect(rule.cache, path).toBe(instance.major === 2 ? false : undefined)
      }
      else {
        expect(rule.cache, path).toMatchObject({ swr: nitroMajor === 2, maxAge: age })
        expect(rule.cache.varies).toContain('host')
        if (path === '/exact')
          expect(rule.cache.varies).toContain('accept-language')
      }
    }
  }

  for (const host of ['acme.localhost', 'globex.localhost', 'localhost']) {
    const apex = host === 'localhost'
    const page = browser !== 'none' ? await createPage() : undefined
    const target = new URL(url('/app/'))
    target.hostname = host
    try {
      for (const [path, scope, age] of routes) {
        const admitted = scope === 'any' || (scope === 'apex') === apex
        const result = [path, scope, apex ? 'apex' : host.split('.')[0], scope !== 'any'].join('|')
        await checkResponses(host, path, age, admitted ? result : null)
        if (!page || (browser === 'inline' && path !== '/inline-cache'))
          continue

        await page.goto(target.href, { waitUntil: 'hydration' })
        const link = page.locator(`[href="/app${path}"][data-rules]`)
        const client = JSON.parse((await link.getAttribute('data-rules', { timeout: 5000 }))!)
        expect(client.appMiddleware, path).toEqual(server.get(path))
        expect(client.payload, path).toBe(Boolean(age))
        await link.click()
        if (admitted) {
          await page.waitForURL(target.href + path.slice(1))
          await expect.poll(() => page.textContent('#result', { timeout: 500 }), { timeout: 5000 }).toBe(result)
        }
        else {
          expect(await page.textContent('#error', { timeout: 5000 })).toBe('404')
        }
      }
    }
    finally {
      await page?.close()
    }
  }
  return instance.id
}

describe('effective rules in a Node build', async () => {
  let update: () => Promise<void>
  await setup({
    rootDir: copyFixture(),
    dev: false,
    browser: true,
    nuxtConfig: {
      hooks: {
        'nitro:init': (nitro) => {
          update = async () => nitro.updateConfig({ routeRules: {} })
        },
      },
    },
  })

  it('agrees across the server, generated payloads and navigation', async () => {
    await assertBuild(useTestContext().nuxt!.options.nitro.output!.dir!)
    await probe(23)
    await expect(update()).rejects.toThrow('Restart required')
  }, 60_000)
})

describe('effective rules in development', async () => {
  const rootDir = copyFixture()
  await setup({ rootDir, dev: true, browser: true })

  it('rescans pages and restarts for inline rule edits', async () => {
    // Only the CLI should watch the copied fixture and write its bundle.
    await useTestContext().nuxt!.close()
    let id = await probe(23, 'none')
    const file = join(rootDir, 'pages/inline-cache.vue')
    const original = await readFile(file, 'utf8')
    await writeFile(file, original.replace(inlineRule, 'swr: ('))
    await expect.poll(() => getServerLogs().join('\n'), { timeout: 20_000 }).toContain('Cannot verify page rules')
    await writeFile(file, original)
    await expect.poll(async () => (await rules('/inline-cache')).page.cache.maxAge, { timeout: 20_000 }).toBe(23)
    // Poll an uncached URL so the first request cannot cache the catch-all.
    await writeFile(join(rootDir, 'pages/rescan-page.vue'), '<template><div>New page</div></template>')
    await expect.poll(async () => (await fetchWithHost('/app/rescan-page', 'acme.localhost')).body, { timeout: 20_000 }).toContain('New page')
    await writeFile(join(rootDir, 'server/api/rescan.ts'), `
      import { defineEventHandler } from 'nuxt/server'
      export default defineEventHandler(() => 'New handler')
    `)
    await expect.poll(async () => (await fetchWithHost('/app/api/rescan', 'acme.localhost')).body, { timeout: 20_000 }).toBe('New handler')
    expect(await probe(23, 'none')).toBe(id)

    for (const age of [89, false] as const) {
      await writeFile(file, original.replace(inlineRule, age ? timedSource(89) : 'cache: false'))
      await expect.poll(async () => (await rules('/inline-cache')).instance.id, { timeout: 20_000 }).not.toBe(id)
      // Disabling caching must also remove the payload flag in the browser.
      id = await probe(age, age === 89 ? 'all' : 'inline')
    }
    for (const key of ['tenancy', 'redirect']) {
      const badRule = key === 'tenancy' ? 'tenancy: "apex"' : 'redirect: "/"'
      await writeFile(file, original.replace(inlineRule, badRule))
      await expect.poll(() => getServerLogs().join('\n'), { timeout: 20_000 }).toContain(`Rejected inline ${key}`)
      expect((await rules('/inline-cache')).instance.id).toBe(id)
    }
    expect(await probe(false, 'none')).toBe(id)
    expect(getServerLogs().join('\n')).not.toContain('unhandledRejection')
  }, 120_000)
})

function copyFixture() {
  const rootDir = fileURLToPath(new URL(`./.tmp/rules-${randomUUID()}`, import.meta.url))
  beforeAll(async () => {
    await cp(fixture, rootDir, {
      recursive: true,
      filter: path => !['.nuxt', '.output', 'node_modules'].includes(basename(path)),
    })
    // The page declares the mode qualified for Nitro v2.
    const file = join(rootDir, 'pages/inline-cache.vue')
    await writeFile(file, (await readFile(file, 'utf8')).replace('swr: 23', inlineRule))
  })
  afterAll(() => rm(rootDir, { recursive: true, force: true }))
  return rootDir
}

describe('unsafe rule combinations', () => {
  const rootDir = copyFixture()

  async function configure(overrides: NuxtConfig, dev: boolean) {
    const nuxt = await loadNuxt({ cwd: rootDir, ready: false, overrides, dev })
    try {
      await nuxt.ready()
    }
    finally {
      await nuxt.close()
    }
  }

  it('rejects earlier responses, exclusions, static files and independent payload rules', async () => {
    await expect(configure({ routeRules: { '/zone/old': { redirect: '/' } } }, false)).rejects.toThrow('conflicts with redirect')
    await expect(configure({ routeRules: { '/zone/old': { redirect: '/' } } }, true)).rejects.toThrow('conflicts with redirect')
    await expect(configure({ routeRules: { '/zone/proxied/**': { proxy: '/other/**' } } }, false)).rejects.toThrow('conflicts with proxy')
    await expect(configure({ routeRules: { '/zone/post': { prerender: true } } }, false)).rejects.toThrow('conflicts with prerender')
    await expect(configure({ nitro: { prerender: { routes: ['/exact'] } } }, false)).rejects.toThrow('conflicts with prerender')
    await expect(configure({ tenancy: { ignorePaths: ['/zone/health'] } }, false)).rejects.toThrow('conflicts with exclusion')
    await expect(configure({ tenancy: { ignorePaths: ['/__tenancy'] } }, false)).rejects.toThrow('conflicts with exclusion')
    await expect(configure({ tenancy: { ignorePaths: ['/exact/_payload.json'] } }, false)).rejects.toThrow('conflicts with exclusion')
    await expect(configure({ routeRules: { '/exact/_payload.json': { cache: false } } }, false)).rejects.toThrow('Explicit payload rule')
    for (const path of ['public/zone', 'layer/public/exact', 'assets']) {
      const dir = join(rootDir, path)
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'index.html'), 'public')
      const overrides = path === 'assets' ? { nitro: { publicAssets: [{ dir, baseURL: '/exact' }] } } : {}
      try {
        await expect(configure(overrides, false), path).rejects.toThrow('conflicts with static file')
        if (path === 'public/zone')
          await expect(configure(overrides, true), path).rejects.toThrow('conflicts with static file')
      }
      finally {
        await rm(dir, { recursive: true })
      }
    }
  })

  it('rejects extracted tenancy before merging and checks late conflicts', async () => {
    const file = join(rootDir, 'pages/inline-cache.vue')
    const original = await readFile(file, 'utf8')
    // Exercise Nuxt's real page extraction. Its debounced generator also
    // reports a rejected scan outside the build promise, so run the CLI.
    const cli = fileURLToPath(new URL('../node_modules/nuxt/bin/nuxt.mjs', import.meta.url))
    const build = () => promisify(execFile)(process.execPath, [cli, 'build', rootDir])
    await writeFile(file, original.replace(inlineRule, 'tenancy: "any"'))
    await expect(build()).rejects.toThrow('Inline tenancy')
    await writeFile(file, original.replace(inlineRule, 'tenancy: someScope'))
    await expect(build()).rejects.toThrow('unextractable route rules')
    await writeFile(file, original.replace(inlineRule, 'redirect: "/"'))
    await expect(build()).rejects.toThrow('conflicts with redirect')
  }, 90_000)
})
