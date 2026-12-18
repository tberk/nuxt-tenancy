import { randomUUID } from 'node:crypto'
import { cp, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clearServerLogs, getServerLogs, setup, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import type { HostResponse } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'
import { control, fixture } from './prototype'

const shop = 'shop.localhost'
const html = { accept: 'text/html' }
const json = { accept: 'application/json' }

function denied(res: HostResponse) {
  expect(res.status).toBe(404)
  expect(res.headers['cache-control']).toBe('no-store')
  expect(res.headers['x-rescan']).toBeUndefined()
  expect(res.body).toBe('Not Found')
}

async function probe(phase: 'build' | 'dev' | 'rescan', continued: boolean) {
  const scanned = phase === 'rescan' ? ['rescan', 'middleware'] : ['middleware']
  // Keep the host, path and cache key fixed. Under 'continue' a lookup miss
  // passes host policy, so only the tenant rule can stop the warm read.
  const page = continued ? 'scoped' : 'cached'
  for (const route of [`api/${page}`, page, `${page}/_payload.json`]) {
    const path = `/app/${route}?phase=${phase}`
    const api = route.startsWith('api/')
    const payload = route.endsWith('.json')
    const request = () => fetchWithHost(path, shop, { headers: payload ? json : html })
    const hit = ['lookup', 'resolved', ...scanned, 'read']

    async function deny() {
      await control('deny')
      denied(await request())
      expect(await control('trace'), path).toEqual(['lookup', 'unknown'])
    }

    async function allow(fill: boolean) {
      const res = await request()
      expect(res.status, path).toBe(200)
      if (api)
        expect(JSON.parse(res.body)).toEqual({ tenant: 'globex', run: 1 })
      else if (payload)
        expect(JSON.parse(res.body)).toContain('globex')
      else
        expect(res.body).toMatch(/<p id="tenant">\s*globex\s*<\/p>/)
      if (phase === 'rescan')
        expect(res.headers['x-rescan']).toBe('yes')
      const work = api ? ['handler'] : payload ? [] : ['render']
      expect(await control('trace'), path).toEqual(fill ? [...hit, ...work, 'write'] : hit)
      return res.body
    }

    await control('reset')
    await deny()
    await control('admit')
    const body = await allow(true)
    expect(await allow(false)).toBe(body)
    await deny()
    await control('admit')
    expect(await allow(false)).toBe(body)
  }

  await control('reset')
  for (const [route, host, expected] of [
    ['api/scoped', 'localhost', []],
    ['scoped/_payload.json', 'admin.localhost', []],
    ['api/apex', 'acme.localhost', ['lookup']],
    ['api/apex', 'globex.localhost', ['lookup']],
    ['api/cached', 'acme..localhost', ['unknown']],
    ['__tenancy', 'acme..localhost', ['unknown']],
    ['api/apex', 'missing.localhost', ['lookup', 'unknown']],
  ] as const) {
    denied(await fetchWithHost(`/app/${route}`, host, { headers: html }))
    expect(await control('trace'), host + route).toEqual(expected)
  }

  for (const [name, value] of [['x-forwarded-host', 'acme.localhost:99999'], ['x-forwarded-proto', 'invalid']] as const) {
    denied(await fetchWithHost('/app/api/cached', 'acme.localhost', { headers: { ...html, [name]: value } }))
    expect(await control('trace')).toEqual(['unknown'])
  }

  if (phase === 'build') {
    for (const host of ['acme.localhost:99999', 'acme.localhost, globex.localhost']) {
      denied(await fetchWithHost('/app/api/cached', host, { headers: html }))
      expect(await control('trace'), host).toEqual(['unknown'])
    }
  }

  for (const host of ['localhost', 'admin.localhost']) {
    const res = await fetchWithHost('/app/api/live', host)
    expect(res.status).toBe(200)
    expect(await control('trace')).toEqual(['resolved', ...scanned, 'handler'])
  }

  const apex = await fetchWithHost('/app/api/apex', 'localhost')
  expect(apex.status).toBe(200)
  expect(apex.headers['cache-control']).toBe('public, max-age=60')
  expect(await control('trace')).toEqual(['resolved', ...scanned, 'handler'])

  // Delay one hook. Even a warm response must await it, while another
  // request can finish independently. Then reject the same hook.
  for (const unknown of [false, true]) {
    await control('reset')
    const host = unknown ? 'missing.localhost' : 'acme.localhost'
    const path = `/app/api/cached?hook=${phase}`
    const request = () => fetchWithHost(path, host, { headers: json })
    const admitted = !unknown || continued
    const start = ['lookup', unknown ? 'unknown' : 'resolved']
    if (admitted) {
      expect((await request()).status).toBe(200)
      expect(await control('trace')).toEqual([...start, ...scanned, 'read', 'handler', 'write'])
    }
    await control('hold-hook')
    const pending = request()
    try {
      await expect.poll(async () => (await control()).pending).toBe(true)
      expect(await control('trace')).toEqual(start)
      const other = await fetchWithHost('/app/api/live', 'globex.localhost')
      expect(JSON.parse(other.body).tenant).toBe('globex')
      expect(await control('trace')).toEqual(['lookup', 'resolved', ...scanned, 'handler'])
    }
    finally {
      await control('release')
    }
    const result = await pending
    if (admitted)
      expect(result.status).toBe(200)
    else
      denied(result)
    expect(await control('trace')).toEqual(admitted ? ['released', ...scanned, 'read'] : ['released'])

    await control('fail-hook')
    const failure = await request()
    if (admitted)
      expect(failure.status).toBe(503)
    else
      denied(failure)
    expect(await control('trace')).toEqual([...start, 'failed'])
  }

  // Host policy denies this request by default. Under 'continue' only the
  // apex rule denies it. Logging the observer failure must preserve both 404s.
  clearServerLogs()
  denied(await fetchWithHost('/app/api/apex?observer=1', 'observer.localhost', { headers: json }))
  const observer = ['lookup', 'unknown', 'failed']
  if (phase !== 'build')
    observer.push('ssr-logs:0')
  expect(await control('trace')).toEqual(observer)
  await expect.poll(() => getServerLogs().join('\n')).toContain('tenancy:unknown failed on a denied request: Error: Observer failed')
  expect(getServerLogs().join('\n')).not.toContain('private-token')

  // A real HTML failure, unlike a denial, goes through Nuxt's separate
  // error request. It must not retry the hook or read the original cache.
  await control('reset')
  await control('fail-hook')
  const error = await fetchWithHost('/app/cached', 'acme.localhost', { headers: html })
  expect(error.status).toBe(503)
  expect(await control('trace')).toEqual(['lookup', 'resolved', 'failed', 'error-request', 'lookup', ...scanned, 'render'])
}

async function checkRescanAdmission() {
  const scanned = ['rescan', 'middleware']
  for (const route of ['api/cached', 'cached', 'cached/_payload.json']) {
    const path = `/app/${route}?phase=rescan`
    const api = route.startsWith('api/')
    const payload = route.endsWith('.json')
    const request = () => fetchWithHost(path, shop, { headers: payload ? json : html })
    const hit = ['lookup', 'resolved', ...scanned, 'read']

    await control('reset')
    await control('deny')
    denied(await request())
    expect(await control('trace'), path).toEqual(['lookup', 'unknown'])

    await control('admit')
    const first = await request()
    expect(first.status, path).toBe(200)
    expect(first.headers['x-rescan']).toBe('yes')
    const work = api ? ['handler'] : payload ? [] : ['render']
    expect(await control('trace'), path).toEqual([...hit, ...work, 'write'])

    const second = await request()
    expect(second.body).toBe(first.body)
    expect(second.headers['x-rescan']).toBe('yes')
    expect(await control('trace'), path).toEqual(hit)

    await control('deny')
    denied(await request())
    expect(await control('trace'), path).toEqual(['lookup', 'unknown'])

    await control('admit')
    const third = await request()
    expect(third.body).toBe(first.body)
    expect(await control('trace'), path).toEqual(hit)
  }
}

for (const unknownHost of ['404', 'continue'] as const) {
  const nuxtConfig = { modules: ['./admission'], tenancy: { unknownHost, trustForwardedHost: true, trustForwardedProto: true } }
  describe(`admission in a Node build (unknownHost: ${unknownHost})`, async () => {
    await setup({ rootDir: fixture, dev: false, nuxtConfig })

    it('stops denials before cold and warm caches and awaits admission hooks', async () => {
      await assertBuild(useTestContext().nuxt!.options.nitro.output!.dir!)
      await probe('build', unknownHost === 'continue')
    })
  })
}

describe('admission in development', async () => {
  const rootDir = fileURLToPath(new URL(`./.tmp/prototype-${randomUUID()}`, import.meta.url))
  beforeAll(() => cp(fixture, rootDir, {
    recursive: true,
    filter: path => !['.nuxt', '.output', 'node_modules'].includes(basename(path)),
  }))
  afterAll(() => rm(rootDir, { recursive: true, force: true }))
  await setup({
    rootDir,
    dev: true,
    nuxtConfig: {
      modules: ['./admission'],
      features: { devLogs: true },
      tenancy: { unknownHost: '404', trustForwardedHost: true, trustForwardedProto: true },
    },
  })

  it('keeps admission first when Nitro rescans server middleware', async () => {
    // Only the CLI should rebuild the dev worker in the shared output directory.
    await useTestContext().nuxt!.close()
    const instance = await control('instance')
    expect(instance.id).toBeTruthy()
    if (process.env.EXPECTED_NITRO_VERSION)
      expect(instance.major).toBe(Number(process.env.EXPECTED_NITRO_VERSION.split('.')[0]))
    await probe('dev', false)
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
    await checkRescanAdmission()
  }, 60_000)
})
