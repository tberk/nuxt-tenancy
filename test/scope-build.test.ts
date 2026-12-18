import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadNuxt, useNitro } from '@nuxt/kit'
import type { Nuxt, NuxtPage } from '@nuxt/schema'

const rootDir = fileURLToPath(new URL('./fixtures/scope', import.meta.url))
const pages = (tenancy: unknown): NuxtPage[] => [{ path: '/pricing', file: `${rootDir}/pages/pricing.vue`, meta: { tenancy } }]

/** How the build reads the scope that pages set with `definePageMeta({ tenancy })`. */
describe('the tenancy page meta at build time', () => {
  let nuxt: Nuxt | undefined
  afterEach(async () => {
    await nuxt?.close()
    nuxt = undefined
    vi.restoreAllMocks()
  })

  it('has Nuxt read the scope from the page at build time', async () => {
    nuxt = await loadNuxt({ cwd: rootDir, overrides: { experimental: { extraPageMetaExtractionKeys: ['auth'] } } })
    expect(nuxt.options.experimental.extraPageMetaExtractionKeys).toEqual(['auth', 'tenancy'])
  })

  it('reconciles an earlier nitro:init update and warns once per ISR path', async () => {
    const output: string[] = []
    for (const stream of [process.stdout, process.stderr])
      vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => output.push(String(chunk)) > 0)
    nuxt = await loadNuxt({
      cwd: rootDir,
      overrides: {
        routeRules: { '/platform': { isr: 20 } },
        hooks: {
          'nitro:init': async (nitro) => {
            await nitro.updateConfig({
              routeRules: {
                ...nitro.options.routeRules,
                '/early': { tenancy: 'tenant', cache: { swr: false, maxAge: 20 } },
              },
            })
            expect(nitro.options.routeRules['/early']?.appMiddleware).toBeUndefined()
          },
        },
      },
    })
    const nitro = nuxt.runWithContext(useNitro)
    const rules = nitro.options.routeRules
    const appMiddleware = { 'nuxt-tenancy-scope-tenant': true, 'nuxt-tenancy-scope-apex': false }
    expect(rules['/early']).toMatchObject({ appMiddleware, cache: { varies: ['host'] } })
    expect(rules['/early/_payload.json']).toMatchObject({ appMiddleware, tenancy: 'tenant' })
    await nitro.updateConfig({ routeRules: { ...rules, '/later': { isr: 30 } } })
    const warnings = output.join('').split('\n').filter(line => line.includes('platform ISR'))
    for (const path of ['/platform', '/later'])
      expect(warnings.filter(line => line.includes(path))).toHaveLength(1)
  })

  it('accepts the three scopes', async () => {
    nuxt = await loadNuxt({ cwd: rootDir })
    for (const scope of ['tenant', 'apex', 'any', undefined])
      await expect(nuxt.callHook('pages:resolved', pages(scope))).resolves.toBeUndefined()
  })

  it('rejects scopes on ignored pages and inherited scopes on aliases', async () => {
    nuxt = await loadNuxt({ cwd: rootDir })
    for (const page of [
      { path: '/ignored', meta: { tenancy: 'tenant' } },
      { path: '/parent', meta: { tenancy: 'apex' }, children: [{ path: 'child', alias: '/ignored' }] },
    ]) {
      await expect(nuxt.callHook('pages:resolved', [page])).rejects.toThrow('conflicts with exclusion')
    }
    await expect(nuxt.callHook('pages:resolved', [{
      path: '/parent',
      meta: { tenancy: 'tenant' },
      children: [{ path: '/ignored', meta: { tenancy: 'any' } }],
    }])).resolves.toBeUndefined()
  })

  it('fails the build on a value that is not a scope', async () => {
    nuxt = await loadNuxt({ cwd: rootDir })
    await expect(nuxt.callHook('pages:resolved', pages('tenants'))).rejects.toThrow('[nuxt-tenancy] The page meta "tenancy" of "/pricing" (pages/pricing.vue) must be one of "tenant", "apex", "any". Got "tenants".')
  })

  it('reports the value in development, and keeps the server up', async () => {
    nuxt = await loadNuxt({ cwd: rootDir, dev: true })
    const output: string[] = []
    for (const stream of [process.stdout, process.stderr])
      vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => output.push(String(chunk)) > 0)
    await expect(nuxt.callHook('pages:resolved', pages('tenants'))).resolves.toBeUndefined()
    expect(output.join('')).toContain('The page meta "tenancy" of "/pricing" (pages/pricing.vue) must be one of')
  })
})
