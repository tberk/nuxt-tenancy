import { execFile } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterAll, describe, expect, it } from 'vitest'

const rootDir = fileURLToPath(new URL('./fixtures/scope-prerender', import.meta.url))
const cli = fileURLToPath(new URL('../node_modules/nuxt/bin/nuxt.mjs', import.meta.url))

describe('explicit prerender targets', () => {
  const output = rootDir + '/.output'
  const build = (target = '') => promisify(execFile)(process.execPath, [cli, 'build', rootDir], {
    env: { ...process.env, SCOPED_TARGET: target, NO_COLOR: '1' },
  })
  afterAll(() => rm(output, { recursive: true, force: true }))

  it.each(['/account', '/dashboard/static', '/dashboard/both', '/dynamic'])('rejects %s before generation', async (path) => {
    await expect(build(path)).rejects.toThrow('conflicts with prerender')
  })

  it('checks routes added after Nitro initialization before prerendering', async () => {
    await expect(build('late')).rejects.toThrow('conflicts with prerender at "/dashboard/static"')
  })

  it('rejects a direct prerender of the error endpoint even with failOnError disabled', async () => {
    await expect(build('/__nuxt_error')).rejects.toThrow('Cannot prerender scoped or unverified page "/__nuxt_error"')
  })

  it('permits shared pages and preserves the app’s prerender error policy', async () => {
    const { stdout, stderr } = await build()
    const log = stdout + stderr
    expect(log).toContain('/broken (500')
    expect(log).toContain('/forbidden (403')
    expect(await readFile(`${output}/public/café/index.html`, 'utf8')).toContain('Public café')
    expect(JSON.parse(await readFile(`${output}/public/café/_payload.json`, 'utf8'))).toBeInstanceOf(Array)
    for (const path of ['about', 'dashboard/open'])
      expect(await readFile(`${output}/public/${path}/index.html`, 'utf8')).toContain(path)
  })
})
