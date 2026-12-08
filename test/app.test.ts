import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { $fetch, setup } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from './utils'

const SECRET = 'acme-server-only-secret'

/** The tenant state that the page payload carries, from the inline `__NUXT_DATA__`. */
function hasTenantState(html: string): boolean {
  const payload = html.match(/<script[^>]+id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? ''
  return payload.includes('$snuxt-tenancy')
}

describe('app context', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
  })

  describe('useTenant', () => {
    it('renders the public part of the tenant', async () => {
      const res = await fetchWithHost('/', 'acme.localhost')
      expect(res.status).toBe(200)
      expect(res.body).toMatch(/<p id="tenant">\s*acme:Acme Corp\s*<\/p>/)
      expect(res.body).toMatch(/<p id="state">\s*tenant\s*<\/p>/)
    })

    it('renders a tenant without data', async () => {
      const res = await fetchWithHost('/', 'globex.localhost')
      expect(res.body).toMatch(/<p id="tenant">\s*globex:\s*<\/p>/)
    })

    it('is null on the apex', async () => {
      const res = await fetchWithHost('/', 'localhost')
      expect(res.body).toMatch(/<p id="tenant">\s*none\s*<\/p>/)
      expect(res.body).toMatch(/<p id="state">\s*apex\s*<\/p>/)
    })

    it('hydrates the tenant through the page payload', async () => {
      const res = await fetchWithHost('/', 'acme.localhost')
      expect(hasTenantState(res.body)).toBe(true)
      expect(res.body).toContain('Acme Corp')
    })

    it('keeps server-only fields out of the page', async () => {
      const res = await fetchWithHost('/', 'acme.localhost')
      expect(res.body).not.toContain(SECRET)
      expect(res.body).not.toContain('"secret"')
    })

    it('still has the server-only fields on the server', async () => {
      const res = await fetchWithHost('/api/tenant', 'acme.localhost')
      expect(JSON.parse(res.body)).toMatchObject({ tenant: { id: 'acme', public: { name: 'Acme Corp' }, secret: SECRET } })
    })
  })

  describe('useRequiredTenant', () => {
    it('renders a tenant-only page for a tenant', async () => {
      const res = await fetchWithHost('/tenant-only', 'globex.localhost', { accept: 'text/html' })
      expect(res.status).toBe(200)
      expect(res.body).toMatch(/<p id="tenant">\s*globex\s*<\/p>/)
    })

    it('renders the 404 page on the apex', async () => {
      const res = await fetchWithHost('/tenant-only', 'localhost', { accept: 'text/html' })
      expect(res.status).toBe(404)
      expect(res.body).toMatch(/<title>404\b/)
    })
  })

  describe('tenant endpoint', () => {
    it('returns the public tenant and the resolution', async () => {
      const res = await fetchWithHost('/__tenancy', 'acme.localhost:3000')
      expect(res.status).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(JSON.parse(res.body)).toEqual({
        tenant: { id: 'acme', public: { name: 'Acme Corp', color: '#e11d48' } },
        tenancy: { state: 'tenant', tenantId: 'acme', host: 'acme.localhost', resolver: 'subdomain' },
      })
      expect(res.body).not.toContain(SECRET)
    })

    it('returns no tenant on the apex', async () => {
      const res = await fetchWithHost('/__tenancy', 'localhost')
      expect(JSON.parse(res.body)).toMatchObject({ tenant: null, tenancy: { state: 'apex' } })
    })

    it('responds 404 to an unknown host', async () => {
      const res = await fetchWithHost('/__tenancy', 'evil.com')
      expect(res.status).toBe(404)
    })
  })

  describe('without server rendering', () => {
    it('sends no tenant with the SPA shell', async () => {
      const res = await fetchWithHost('/spa', 'acme.localhost')
      expect(res.status).toBe(200)
      expect(hasTenantState(res.body)).toBe(false)
      expect(res.body).not.toContain('Acme Corp')
    })

    it('still validates the host', async () => {
      const res = await fetchWithHost('/spa', 'evil.com')
      expect(res.status).toBe(404)
    })
  })

  describe('prerendering', () => {
    it('renders prerendered pages with no tenant', async () => {
      const page = await $fetch<string>('/prerendered')
      expect(page).toMatch(/<p id="tenant">\s*none\s*<\/p>/)
      // Resolution was skipped, so the browser resolves the tenant itself.
      expect(page).toMatch(/<p id="state">\s*unresolved\s*<\/p>/)
    })

    it('keeps tenant data out of the prerendered payload', async () => {
      const payload = await $fetch<string>('/prerendered/_payload.json', { responseType: 'text' })
      expect(payload).not.toContain('nuxt-tenancy')
      expect(payload).not.toContain(SECRET)
    })
  })
  describe('theming recipe', () => {
    it('marks the document with the tenant and its CSS variables', async () => {
      const res = await fetchWithHost('/themed', 'acme.localhost')
      expect(res.body).toMatch(/<html[^>]* data-tenant="acme"/)
      expect(res.body).toMatch(/<html[^>]* style="--brand:#e11d48"/)
    })

    it('leaves the document unmarked without a tenant', async () => {
      const res = await fetchWithHost('/themed', 'localhost')
      expect(res.body).not.toMatch(/<html[^>]* data-tenant=/)
      expect(res.body).not.toContain('--brand')
      expect(res.body).not.toMatch(/<html[^>]* style=/)
    })
  })
})
