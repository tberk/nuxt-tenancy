import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { get } from 'node:https'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'

const base = '/region/app'

describe('pinned requests without trusted forwarding', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/fixed-base', import.meta.url)),
    nuxtConfig: { app: { baseURL: base }, tenancy: { trustForwardedProto: false } },
  })

  it('keeps HTTP through two calls below a nested base despite a forwarded header', async () => {
    for (const tenant of ['acme', 'globex']) {
      const host = tenant + '.localhost:8443'
      const res = await fetchWithHost(base + '/api/relay', host, { headers: { 'x-forwarded-proto': 'https' } })
      expect(res.status).toBe(200)
      const origin = 'http://' + host
      expect(JSON.parse(res.body)).toMatchObject({ link: origin + base + '/app/owner', origin, cached: { tenant, origin, protocol: 'http' } })
    }
  })

  it('preserves direct TLS through two calls and shares the cached result with direct HTTPS', async () => {
    const dir = useTestContext().nuxt!.options.nitro.output!.dir!
    await assertBuild(dir)
    // The test-utils listener uses HTTP. Start the same build with TLS on
    // an ephemeral port and trust this short-lived certificate only here.
    const pem = execFileSync('openssl', [
      'req', '-x509', '-nodes', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
      '-keyout', '-', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    const split = pem.indexOf('-----BEGIN CERTIFICATE-----')
    const cert = pem.slice(split)
    const server = spawn(process.execPath, [join(dir, 'server/index.mjs')], {
      env: {
        // srvx suppresses the listening address when TEST is set.
        ...process.env, TEST: undefined, NITRO_HOST: '127.0.0.1', NITRO_PORT: '0',
        NITRO_SSL_CERT: cert, NITRO_SSL_KEY: pem.slice(0, split),
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    let output = ''
    server.stdout.on('data', chunk => output += chunk)
    try {
      const address = () => output.match(/https:\/\/127\.0\.0\.1:\d+/)?.[0]
      await expect.poll(address, { timeout: 10_000 }).toBeTruthy()
      const request = (path: string, host: string) => new Promise<string>((resolve, reject) => {
        get(address() + base + path, { ca: cert, servername: 'localhost', headers: { host } }, (res) => {
          let body = ''
          res.setEncoding('utf8')
          res.on('data', chunk => body += chunk)
          res.on('error', reject)
          res.on('end', () => res.statusCode === 200 ? resolve(body) : reject(new Error(body)))
        }).on('error', reject)
      })
      for (const tenant of ['acme', 'globex']) {
        const host = tenant + '.localhost:8443'
        const origin = 'https://' + host
        const result = JSON.parse(await request('/api/relay', host))
        expect(result).toMatchObject({ link: origin + base + '/app/owner', origin, cached: { tenant, origin, protocol: 'https', render: expect.any(String) } })
        expect(result.cached.scheme).toBeUndefined()
        expect(JSON.parse(await request('/api/cached?scheme', host))).toEqual(result.cached)
      }
    }
    finally {
      if (server.kill())
        await once(server, 'exit')
    }
  })
})
