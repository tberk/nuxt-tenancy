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

  it('allows shared pages including an explicit reset under a scoped pattern', async () => {
    await build()
    for (const path of ['about', 'dashboard/open'])
      expect(await readFile(`${output}/public/${path}/index.html`, 'utf8')).toContain(path)
  })
})
