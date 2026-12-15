// @vitest-environment happy-dom
// The client reads its parent window, so the file runs with a DOM.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Nuxt } from '@nuxt/schema'
import { createStaticHandler, getDevtoolsBase, getDockEntry, usesDevtoolsV4 } from '../../src/devtools'
import { findHost } from '../../client/src/host'
import { DEVTOOLS_GLOBAL, DEVTOOLS_VERSION } from '../../src/runtime/shared/devtools'

function fakeNuxt(modules: { name: string, version?: string }[]): Nuxt {
  return { options: { _installedModules: modules.map(meta => ({ meta })), modules: [] } } as unknown as Nuxt
}

describe('usesDevtoolsV4', () => {
  it('is true with DevTools v4', async () => {
    expect(await usesDevtoolsV4(fakeNuxt([{ name: '@nuxt/devtools', version: '4.3.0' }]), true)).toBe(true)
  })

  it('is false with DevTools v3', async () => {
    expect(await usesDevtoolsV4(fakeNuxt([{ name: '@nuxt/devtools', version: '3.4.4' }]), true)).toBe(false)
  })

  it('is false when DevTools v4 did not set itself up', async () => {
    expect(await usesDevtoolsV4(fakeNuxt([{ name: '@nuxt/devtools', version: '4.3.0' }]), false)).toBe(false)
  })

  it('is false without DevTools', async () => {
    expect(await usesDevtoolsV4(fakeNuxt([]), true)).toBe(false)
  })
})

describe('the dock entry', () => {
  it('is an iframe in the Nuxt group, below the base URL', () => {
    expect(getDockEntry('/')).toEqual({
      id: 'nuxt-tenancy',
      title: 'Tenancy',
      description: expect.any(String),
      icon: '/__tenancy/devtools/icon.svg',
      type: 'iframe',
      url: '/__tenancy/devtools/',
      groupId: 'nuxt',
      category: 'modules',
    })
  })

  it('keeps the app base URL', () => {
    expect(getDevtoolsBase('/app/')).toBe('/app/__tenancy/devtools/')
    expect(getDevtoolsBase('/app')).toBe('/app/__tenancy/devtools/')
  })
})

interface Served {
  status: number
  headers: Record<string, unknown>
  body: string
  next: boolean
}

/** Requests `url` from the handler, as Vite's connect stack does below its mount. */
function serve(handler: ReturnType<typeof createStaticHandler>, url: string, method = 'GET'): Promise<Served> {
  const base = '/__tenancy/devtools'
  return new Promise((resolve, reject) => {
    const res = new PassThrough() as unknown as ServerResponse & PassThrough
    let status = 0
    let headers: Record<string, unknown> = {}
    const chunks: Buffer[] = []
    res.writeHead = ((code: number, values?: Record<string, unknown>) => {
      status = code
      headers = values ?? {}
      return res
    }) as typeof res.writeHead
    res.on('data', chunk => chunks.push(chunk))
    res.on('end', () => resolve({ status, headers, body: Buffer.concat(chunks).toString(), next: false }))
    const req = { method, url: url.slice(base.length) || '/', originalUrl: url } as IncomingMessage & { originalUrl: string }
    handler(req, res, (error) => {
      if (error)
        reject(error)
      else
        resolve({ status, headers, body: '', next: true })
    })
  })
}

describe('the static handler of the built client', () => {
  let dir: string
  let handler: ReturnType<typeof createStaticHandler>

  beforeAll(async () => {
    const root = await mkdtemp(join(tmpdir(), 'nuxt-tenancy-client-'))
    dir = join(root, 'client')
    await mkdir(join(dir, 'assets'), { recursive: true })
    await writeFile(join(dir, 'index.html'), '<!doctype html>client')
    await writeFile(join(dir, 'assets/app.js'), 'export {}')
    await writeFile(join(root, 'secret.txt'), 'secret')
    handler = createStaticHandler(dir, '/__tenancy/devtools/')
  })

  afterAll(async () => {
    await rm(join(dir, '..'), { recursive: true, force: true })
  })

  it('serves the page', async () => {
    const res = await serve(handler, '/__tenancy/devtools/')
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body).toBe('<!doctype html>client')
  })

  it('serves assets with their type', async () => {
    const res = await serve(handler, '/__tenancy/devtools/assets/app.js')
    expect(res.headers['content-type']).toBe('text/javascript; charset=utf-8')
    expect(res.body).toBe('export {}')
  })

  it('answers other paths with the page', async () => {
    const res = await serve(handler, '/__tenancy/devtools/requests?x=1')
    expect(res.status).toBe(200)
    expect(res.body).toBe('<!doctype html>client')
  })

  it('redirects the URL without a trailing slash, keeping the query', async () => {
    const res = await serve(handler, '/__tenancy/devtools?x=1')
    expect(res.status).toBe(308)
    expect(res.headers.location).toBe('/__tenancy/devtools/?x=1')
  })

  it('serves nothing outside its directory', async () => {
    for (const url of ['/__tenancy/devtools/../secret.txt', '/__tenancy/devtools/%2e%2e/secret.txt', '/__tenancy/devtools/..%2fsecret.txt']) {
      const res = await serve(handler, url)
      expect(res.body, url).not.toContain('secret')
    }
  })

  it('refuses a path that does not decode', async () => {
    const res = await serve(handler, '/__tenancy/devtools/%E0%A4%A')
    expect(res.status).toBe(400)
  })

  it('answers HEAD without a body', async () => {
    const res = await serve(handler, '/__tenancy/devtools/', 'HEAD')
    expect(res.status).toBe(200)
    expect(res.body).toBe('')
  })

  it('leaves other methods to the next handler', async () => {
    const res = await serve(handler, '/__tenancy/devtools/', 'POST')
    expect(res.next).toBe(true)
  })
})

describe('findHost', () => {
  const host = { version: DEVTOOLS_VERSION, snapshot: vi.fn(), subscribe: vi.fn() }

  it('reads the snapshot of the parent window', () => {
    expect(findHost({ [DEVTOOLS_GLOBAL]: host } as unknown as Window)).toBe(host)
  })

  it('needs a parent', () => {
    expect(findHost(null)).toBe('no-parent')
  })

  it('reports a parent of another origin', () => {
    const parent = new Proxy({}, {
      get() {
        throw new DOMException('Blocked a frame', 'SecurityError')
      },
    }) as Window
    expect(findHost(parent)).toBe('cross-origin')
  })

  it('reports an app without the snapshot', () => {
    expect(findHost({} as Window)).toBe('no-host')
  })

  it('reports another version of the snapshot', () => {
    expect(findHost({ [DEVTOOLS_GLOBAL]: { ...host, version: 2 } } as unknown as Window)).toBe('version')
  })
})
