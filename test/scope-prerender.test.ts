import { execFile } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { beforeAll, describe, expect, it } from 'vitest'

const rootDir = fileURLToPath(new URL('./fixtures/scope-prerender', import.meta.url))
const cli = fileURLToPath(new URL('../node_modules/nuxt/bin/nuxt.mjs', import.meta.url))

/**
 * The warning for a prerendered page with a scope. Nitro prerenders in its
 * own context, so the fixture is built with the Nuxt CLI in a process of its
 * own, and the test reads what the build logs.
 */
describe('a prerendered page with a tenancy scope', () => {
  let output = ''
  beforeAll(async () => {
    // A build in a test environment logs less, and on Nitro v3 no warnings.
    const { NODE_ENV, TEST, VITEST, ...env } = process.env
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [cli, 'build', rootDir], { env: { ...env, NO_COLOR: '1' } })
    output = stdout + stderr
    await rm(`${rootDir}/.output`, { recursive: true, force: true })
  })

  const warning = (path: string, scope: string) => `[nuxt-tenancy] "${path}" is prerendered and has the tenancy scope "${scope}". A prerendered page is served to every host, which gets the 404 only once the page has loaded in the browser. Render the page on the server to keep it from the other hosts.`

  it('is reported by the build when the page sets the scope', () => {
    expect(output).toContain(warning('/account', 'apex'))
  })

  it('is reported by the build when a route rule sets the scope', () => {
    expect(output).toContain(warning('/dashboard/static', 'tenant'))
  })

  it('names a scope once when the page and a route rule both set it', () => {
    expect(output).toContain(warning('/dashboard/both', 'tenant'))
  })

  it('is not reported for a page with no scope, or with a scope that was reset', () => {
    expect(output).not.toContain('"/about" is prerendered')
    expect(output).not.toContain('"/dashboard/open" is prerendered')
    expect(output).not.toContain('"/" is prerendered')
  })
})
