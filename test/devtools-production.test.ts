import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true })
  return entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))
}

describe('the DevTools tab in a production build', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/devtools', import.meta.url)),
  })

  it.each(['acme.localhost', 'localhost'])('has no tab on %s', async (host) => {
    const res = await fetchWithHost('/__tenancy/devtools/', host)
    expect(res.status).toBe(404)
    expect(res.body).not.toContain('<title>Tenancy</title>')
    expect((await fetchWithHost('/__tenancy/devtools/icon.svg', host)).status).toBe(404)
  })

  it('holds none of its code or assets', async () => {
    const dir = useTestContext().nuxt!.options.nitro.output!.dir!
    const files = await listFiles(dir)
    expect(files.length).toBeGreaterThan(0)
    expect(files.filter(file => file.endsWith('icon.svg'))).toEqual([])
    for (const file of files) {
      if (!/\.(?:m?js|json|html|css)$/.test(file))
        continue
      const contents = await readFile(file, 'utf8')
      for (const marker of ['__NUXT_TENANCY_DEVTOOLS__', '__tenancy/devtools', 'nuxt-tenancy:devtools'])
        expect(contents.includes(marker), `${file} contains "${marker}"`).toBe(false)
    }
  })
})
