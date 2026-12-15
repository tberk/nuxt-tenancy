import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup, url } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe('tenants in the path with @nuxtjs/i18n', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/path-i18n', import.meta.url)),
    browser: true,
  })

  const read = (body: string, id: string) => body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]

  it('reads the tenant from the first segment and the locale from the second', async () => {
    const res = await fetchWithHost('/acme/de/about', 'localhost')
    expect(res.status).toBe(200)
    expect(read(res.body, 'tenant')).toBe('acme')
    expect(read(res.body, 'locale')).toBe('de')
    expect(res.body).toMatch(/<h1>\s*Über uns\s*<\/h1>/)
    expect(res.body).toMatch(/<html[^>]* lang="de-DE"/)
  })

  it('keeps the apex and its locales without a tenant segment', async () => {
    const res = await fetchWithHost('/en/about', 'localhost')
    expect(read(res.body, 'tenant')).toBe('none')
    expect(read(res.body, 'locale')).toBe('en')
    expect(res.body).toMatch(/href="\/en\/about"[^>]* id="about-link"/)
  })

  it('renders locale links below the tenant prefix', async () => {
    const { body } = await fetchWithHost('/globex/en', 'localhost')
    expect(body).toMatch(/href="\/globex\/en\/about"[^>]* id="about-link"/)
    expect(body).toMatch(/href="\/globex\/en"[^>]* id="home-link"/)
    expect(body).toMatch(/href="\/globex\/de"[^>]* id="switch-link"/)
  })

  it('renders canonical and alternate links below the tenant prefix', async () => {
    const { body } = await fetchWithHost('/acme/de/about', 'localhost')
    const links = Object.fromEntries([...body.matchAll(/<link[^>]*>/g)].map(([tag]) => {
      const key = tag.match(/hreflang="([^"]*)"/)?.[1] ?? tag.match(/rel="([^"]*)"/)?.[1]
      return [key, tag.match(/href="([^"]*)"/)?.[1]]
    }))
    expect(links.canonical).toBe('/acme/de/about')
    expect(links.en).toBe('/acme/en/about')
    expect(links.de).toBe('/acme/de/about')
    expect(body).toMatch(/property="og:url" content="\/acme\/de\/about"/)
    const apex = (await fetchWithHost('/en/about', 'localhost')).body
    expect(apex).toMatch(/rel="canonical" href="\/en\/about"/)
  })

  it('redirects to the locale below the tenant prefix', async () => {
    const res = await fetchWithHost('/acme', 'localhost')
    expect(res.status).toBe(302)
    expect(res.headers.location).toBe('/acme/en')
    expect((await fetchWithHost('/', 'localhost')).headers.location).toBe('/en')
  })

  it('detects the browser language below the tenant prefix', async () => {
    const res = await fetchWithHost('/acme/', 'localhost', { headers: { 'accept-language': 'de-DE,de;q=0.9' } })
    expect(res.headers.location).toBe('/acme/de')
    const cookie = await fetchWithHost('/globex', 'localhost', { headers: { cookie: 'i18n_redirected=de' } })
    expect(cookie.headers.location).toBe('/globex/de')
  })

  it('does not take the locale for a tenant, or a tenant for the locale', async () => {
    // `de` is also a tenant: the first segment is always the tenant.
    const res = await fetchWithHost('/de/de/about', 'localhost')
    expect(read(res.body, 'tenant')).toBe('de')
    expect(read(res.body, 'locale')).toBe('de')
    expect((await fetchWithHost('/de/acme/about', 'localhost')).status).toBe(404)
    expect((await fetchWithHost('/en/acme/about', 'localhost')).status).toBe(404)
  })

  it('navigates and switches the locale in the browser below the prefix', async () => {
    const page = await createPage()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(String(error)))
    page.on('console', message => message.type() === 'error' && errors.push(message.text()))
    const local = (path: string) => Object.assign(new URL(url(path)), { hostname: 'localhost' }).href
    await page.goto(local('/acme/en'), { waitUntil: 'hydration' })
    await page.click('#switch-link')
    await page.waitForURL(local('/acme/de'))
    expect(await page.textContent('#locale')).toBe('de')
    await page.click('#about-link')
    await page.waitForURL(local('/acme/de/about'))
    expect(await page.textContent('h1')).toBe('Über uns')
    expect(await page.textContent('#tenant')).toBe('acme')
    expect(await page.getAttribute('#switch-link', 'href')).toBe('/acme/en/about')
    expect(errors).toEqual([])
    await page.close()
  })
})
