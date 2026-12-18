import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import { urlWithHost } from 'nuxt-tenancy/test-utils/e2e'

/**
 * Browser tests: hydration and the tenant on pages without server rendering.
 * They need Chromium: `pnpm exec playwright-core install chromium`.
 */
describe('app context in the browser', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
    browser: true,
  })

  /** Open a page on a host. Chromium resolves `*.localhost` to the loopback address. */
  async function openPage(path: string, host: string) {
    const page = await createPage()
    const messages: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning')
        messages.push(message.text())
    })
    page.on('pageerror', error => messages.push(error.message))
    await page.goto(urlWithHost(path, host), { waitUntil: 'hydration' })
    return { page, messages }
  }

  it('hydrates a tenant page without a mismatch', async () => {
    const { page, messages } = await openPage('/', 'acme.localhost')
    expect(await page.textContent('#tenant')).toContain('acme:Acme Corp')
    expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
    await page.close()
  })

  it('hydrates the apex without a mismatch', async () => {
    const { page, messages } = await openPage('/', 'localhost')
    expect(await page.textContent('#tenant')).toContain('none')
    expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
    await page.close()
  })

  it('resolves the tenant in the browser without server rendering', async () => {
    const { page, messages } = await openPage('/spa', 'acme.localhost')
    await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'tenant')
    expect(await page.textContent('#tenant')).toContain('acme:Acme Corp')
    expect(messages).toEqual([])
    await page.close()
  })

  it('has the tenant from the start without server rendering', async () => {
    const { page, messages } = await openPage('/spa-required', 'acme.localhost')
    await page.waitForSelector('#tenant')
    expect(await page.textContent('#tenant')).toContain('acme:Acme Corp')
    expect(messages).toEqual([])
    await page.close()
  })

  it('shows the 404 page without server rendering when there is no tenant', async () => {
    const { page } = await openPage('/spa-required', 'localhost')
    await page.waitForFunction(() => document.title.startsWith('404') || document.body.textContent?.includes('404'))
    expect(await page.$('#tenant')).toBeNull()
    await page.close()
  })

  it.each(['/prerendered', '/prerendered/?q=1#section'])('resolves the tenant after hydration on %s', async (path) => {
    const { page, messages } = await openPage(path, 'globex.localhost')
    await page.waitForFunction(() => document.querySelector('#state')?.textContent?.trim() === 'tenant')
    expect(await page.textContent('#tenant')).toContain('globex:')
    expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
    await page.close()
  })

  it('applies the tenant theme without a mismatch', async () => {
    const { page, messages } = await openPage('/themed', 'acme.localhost')
    expect(await page.getAttribute('html', 'data-tenant')).toBe('acme')
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim())).toBe('#e11d48')
    expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
    await page.close()
  })

  it('applies the tenant theme after hydration on a prerendered page', async () => {
    const { page, messages } = await openPage('/themed-prerendered', 'acme.localhost')
    await page.waitForFunction(() => document.documentElement.dataset.tenant === 'acme')
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim())).toBe('#e11d48')
    expect(messages.filter(text => /hydration/i.test(text))).toEqual([])
    await page.close()
  })

  it('leaves the document unmarked on a prerendered page without a tenant', async () => {
    const { page } = await openPage('/themed-prerendered', 'localhost')
    await page.waitForFunction(() => document.querySelector('#brand')?.textContent?.trim() === 'none')
    expect(await page.getAttribute('html', 'data-tenant')).toBeNull()
    expect(await page.getAttribute('html', 'style')).toBeNull()
    await page.close()
  })
})
