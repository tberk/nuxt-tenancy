import { execFile } from 'node:child_process'
import { readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'
import { control } from './prototype'
import { acme, apex, billing, bootstrap, browser, cancelledNavigation, checkPages, copyFixture, exclusions, globex, invalidBootstrap, payloads, shellMove, shells, spa } from './rendering'

async function sharedPage() {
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

for (const ssr of [true, false]) {
  describe(`rendering in production (ssr ${ssr})`, async () => {
    const rootDir = copyFixture()
    await setup({ rootDir, dev: false, browser: true, nuxtConfig: { ssr } })

    it('enforces both scopes before setup', async () => {
      await assertBuild(useTestContext().nuxt!.options.nitro.output!.dir!)
      const instance = await control('instance')
      expect(instance.id).toBeTruthy()
      if (process.env.EXPECTED_NITRO_VERSION)
        expect(instance.major).toBe(Number(process.env.EXPECTED_NITRO_VERSION.split('.')[0]))

      if (ssr) {
        await payloads()
        await checkPages(false)
        await move()
        await sharedPage()
        await cancelledNavigation()
        await excludedErrors()
      }
      await exclusions(ssr)
      await shellMove()
      await shells(ssr ? 'spa' : 'billing')
      await invalidBootstrap(ssr ? spa : billing, 'production')
    }, 180_000)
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
      env: { ...process.env, RENDER_PROBE: command === 'generate' ? 'generate' : 'crawl', NUXT_TELEMETRY_DISABLED: '1' },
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
