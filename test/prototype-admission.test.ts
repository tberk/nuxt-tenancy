import { randomUUID } from 'node:crypto'
import { cp, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'
import { control, fixture } from './prototype'

async function probe(phase: 'build' | 'dev' | 'rescan') {
  const scanned = phase === 'rescan' ? ['rescan', 'middleware'] : ['middleware']

  // Removing the root's exact registration restores the apex,
  // so a real tenant-only rule can deny the very same host and cache key.
  for (const [route, host, tenant, denial] of [
    ['api/scoped', 'localhost', 'acme', []],
    ['api/cached', 'shop.localhost', 'globex', ['lookup', 'unknown']],
    ['scoped', 'localhost', 'acme', []],
    ['cached', 'shop.localhost', 'globex', ['lookup', 'unknown']],
  ] as const) {
    const path = `/app/${route}?phase=${phase}`
    const request = () => fetchWithHost(path, host, { headers: { accept: 'text/html' } })
    const api = route.startsWith('api/')
    const hit = [...(host === 'localhost' ? [] : ['lookup']), 'resolved', ...scanned, 'read']
    const miss = [...hit, api ? 'handler' : 'render', 'write']

    async function deny() {
      await control('deny')
      const res = await request()
      expect(res.status, path).toBe(404)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(res.body).toBe('Not Found')
      expect(res.headers['x-rescan']).toBeUndefined()
      expect(await control('trace'), path).toEqual(denial)
    }

    async function allow(expected: string[]) {
      const res = await request()
      expect(res.status, path).toBe(200)
      if (api)
        expect(JSON.parse(res.body)).toEqual({ tenant, run: 1 })
      else
        expect(res.body).toMatch(new RegExp(`<p id="tenant">\\s*${tenant}\\s*</p>`))
      if (phase === 'rescan')
        expect(res.headers['x-rescan']).toBe('yes')
      expect(await control('trace'), path).toEqual(expected)
    }

    // A cold denial must leave the key empty. A warm denial must leave
    // the same entry intact and accessible on readmission.
    await control('reset')
    await deny()
    await control('admit')
    await allow(miss)
    await allow(hit)
    await deny()
    await control('admit')
    await allow(hit)
  }
}

describe('admission in a Node build', async () => {
  await setup({ rootDir: fixture, dev: false, nuxtConfig: { modules: ['./admission'] } })

  it('stops rule and unknown-host denials before cold and warm caches', async () => {
    await assertBuild(useTestContext().nuxt!.options.nitro.output!.dir!)
    await probe('build')
  })
})

describe('admission in development', async () => {
  // Add real scanned middleware without changing the source fixture or a
  // production build using it in another worker.
  const rootDir = fileURLToPath(new URL(`./.tmp/prototype-${randomUUID()}`, import.meta.url))
  beforeAll(() => cp(fixture, rootDir, {
    recursive: true,
    filter: path => !['.nuxt', 'node_modules'].includes(basename(path)),
  }))
  afterAll(() => rm(rootDir, { recursive: true, force: true }))
  await setup({ rootDir, dev: true, nuxtConfig: { modules: ['./admission'] } })

  it('keeps admission first when Nitro rescans server middleware', async () => {
    // test-utils also builds in Vitest. Stop its watcher so only the CLI
    // rebuilds the dev worker in their shared output directory.
    await useTestContext().nuxt!.close()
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
    await expect.poll(async () => {
      const res = await fetchWithHost('/app/api/live', 'acme.localhost')
      return res.headers['x-rescan']
    }, { timeout: 20_000 }).toBe('yes')
    expect(await control('instance')).toEqual(instance)
    await probe('rescan')
  })
})
