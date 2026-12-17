import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { getNitroVersion } from '@nuxt/kit'
import { createPage, setup, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost, urlWithHost } from 'nuxt-tenancy/test-utils/e2e'

describe('host tenancy with @nuxtjs/i18n under a fixed app base', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/i18n', import.meta.url)),
    browser: true,
  })

  const read = (body: string, id: string) => body.match(new RegExp(`<p id="${id}">\\s*([^<]*?)\\s*</p>`))?.[1]

  it.each([
    ['localhost', 'none'],
    ['acme.localhost', 'acme'],
    ['globex.localhost', 'globex'],
  ])('leaves the first segment to i18n on %s even when de is a tenant', async (host, tenant) => {
    const res = await fetchWithHost('/app/de/about', host)
    expect(res.status).toBe(200)
    expect(read(res.body, 'tenant')).toBe(tenant)
    expect(read(res.body, 'locale')).toBe('de')
    expect(res.body).toMatch(/<h1>\s*Über uns\s*<\/h1>/)
    expect(res.body).toMatch(/<html[^>]* lang="de-DE"/)
    expect(res.body).toMatch(/href="\/app\/de\/about"[^>]* id="about-link"/)
    expect(res.body).toMatch(/href="\/app\/de"[^>]* id="home-link"/)
    expect(res.body).toMatch(/href="\/app\/en\/about"[^>]* id="switch-link"/)
  })

  it('serves an independent locale on the matching tenant host', async () => {
    const { body } = await fetchWithHost('/app/en/about', 'de.localhost')
    expect(read(body, 'tenant')).toBe('de')
    expect(read(body, 'locale')).toBe('en')
    expect((await fetchWithHost('/app/de/en/about', 'localhost')).status).toBe(404)
  })

  it('keeps canonical and alternate links below the app base', async () => {
    const { body } = await fetchWithHost('/app/de/about', 'acme.localhost')
    const links = Object.fromEntries([...body.matchAll(/<link[^>]*>/g)].map(([tag]) => {
      const key = tag.match(/hreflang="([^"]*)"/)?.[1] ?? tag.match(/rel="([^"]*)"/)?.[1]
      return [key, tag.match(/href="([^"]*)"/)?.[1]]
    }))
    expect(links.canonical).toBe('/app/de/about')
    expect(links.en).toBe('/app/en/about')
    expect(links.de).toBe('/app/de/about')
    expect(body).toMatch(/property="og:url" content="\/app\/de\/about"/)
  })

  it('preserves i18n language detection at the app base', async () => {
    const v2 = getNitroVersion(useTestContext().nuxt!) === 2
    for (const [host, headers, locale] of [
      ['localhost', {}, 'en'],
      ['acme.localhost', { 'accept-language': 'de-DE,de;q=0.9' }, 'de'],
      ['globex.localhost', { cookie: 'i18n_redirected=de' }, 'de'],
    ] as const) {
      const res = await fetchWithHost('/app/', host, { headers })
      // With or without tenancy, i18n redirects on v2 and renders the
      // detected language directly on v3 under a non-root app base.
      if (v2) {
        expect(res.status).toBe(302)
        expect(res.headers.location).toBe(`/app/${locale}`)
      }
      else {
        expect(res.status).toBe(200)
        expect(read(res.body, 'locale')).toBe(locale)
      }
    }
  })

  it.each(['acme', 'globex'])('switches locales and navigates on %s without changing tenant', async (id) => {
    const page = await createPage()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(String(error)))
    page.on('console', message => message.type() === 'error' && errors.push(message.text()))
    const local = (path: string) => urlWithHost(path, `${id}.localhost`)
    try {
      await page.goto(local('/app/en'), { waitUntil: 'hydration' })
      await page.click('#switch-link')
      await page.waitForURL(local('/app/de'))
      expect(await page.textContent('#locale')).toBe('de')
      await page.click('#about-link')
      await page.waitForURL(local('/app/de/about'))
      expect(await page.textContent('h1')).toBe('Über uns')
      expect(await page.textContent('#tenant')).toBe(id)
      expect(await page.getAttribute('#switch-link', 'href')).toBe('/app/en/about')
      expect(errors).toEqual([])
    }
    finally {
      await page.close()
    }
  })
})

describe('locale redirects at the default app base', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/i18n', import.meta.url)),
    nuxtConfig: { app: { baseURL: '/' } },
  })

  it('uses the language header or cookie without adding the tenant ID', async () => {
    const german = await fetchWithHost('/', 'acme.localhost', { headers: { 'accept-language': 'de-DE,de;q=0.9' } })
    expect(german.headers.location).toBe('/de')
    const cookie = await fetchWithHost('/', 'globex.localhost', { headers: { cookie: 'i18n_redirected=de' } })
    expect(cookie.headers.location).toBe('/de')
    expect((await fetchWithHost('/', 'localhost')).headers.location).toBe('/en')
  })
})
