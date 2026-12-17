import { randomUUID } from 'node:crypto'
import { cp, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'
import { assertBuild } from './assert-build'

const fixture = fileURLToPath(new URL('./fixtures/discovery', import.meta.url))

async function owner(host = 'shop.localhost') {
  const res = await fetchWithHost('/api/owner', host)
  expect(res.status, res.body.slice(0, 900)).toBe(200)
  return JSON.parse(res.body) as { instance: string, id: string | null }
}

describe('resolver discovery in a Node build', async () => {
  await setup({ rootDir: fixture, dev: false })

  it('uses the app resolver exclusively, including on a miss', async () => {
    await assertBuild(useTestContext().nuxt!.options.nitro.output!.dir!)
    expect((await owner()).id).toBe('app')
    expect((await owner('other.localhost')).id).toBeNull()
  })
})

describe('resolver discovery in development', async () => {
  const rootDir = fileURLToPath(new URL(`./.tmp/discovery-${randomUUID()}`, import.meta.url))
  beforeAll(() => cp(fixture, rootDir, {
    recursive: true,
    filter: path => !['.nuxt', 'node_modules'].includes(basename(path)),
  }))
  afterAll(() => rm(rootDir, { recursive: true, force: true }))
  await setup({ rootDir, dev: true })

  it('restarts on edits, removals and additions, including the last resolver', async () => {
    // Leave the CLI as the only watcher writing the development bundle.
    await useTestContext().nuxt!.close()
    const app = join(rootDir, 'server/tenancy.ts')
    const layer = join(rootDir, 'base/server/tenancy.mjs')
    let previous = await owner()
    expect(previous.id).toBe('app')
    expect(previous.instance).toBeTruthy()

    async function restart(change: Promise<void>, id: string | null) {
      await change
      await expect.poll(async () => {
        const current = await owner()
        return { restarted: current.instance !== previous.instance, id: current.id }
      }, { timeout: 25_000 }).toEqual({ restarted: true, id })
      previous = await owner()
    }

    await restart(writeFile(app, `export default defineTenantResolver(() => 'edited')`), 'edited')
    await restart(rm(app), 'layer')
    await restart(writeFile(layer, `export default () => 'new-layer'`), 'new-layer')
    await restart(rm(layer), null)
    await restart(writeFile(join(rootDir, 'base/server/tenancy.mts'), `
      import { defineTenantResolver } from '#imports'
      export default defineTenantResolver((): string => 'restored')
    `), 'restored')
    await restart(writeFile(join(rootDir, 'server/tenancy.js'), `export default defineTenantResolver(() => 'override')`), 'override')
  }, 150_000)
})
