import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

export async function assertBuild(dir: string) {
  const file = resolve(dir, 'nitro.json')
  const { framework, versions, preset } = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(preset, 'node-server')
  assert.equal(framework.name, 'nuxt')
  assert.match(framework.version, /^4\./)
  assert.match(versions.nitro, /^[23]\./)

  // Resolve from the app's Nuxt builder. Both Nitro packages can be installed.
  const nuxt = createRequire(createRequire(file).resolve('nuxt/package.json'))
  const v3 = versions.nitro.startsWith('3.')
  const builder = createRequire(nuxt.resolve(v3 ? '@nuxt/nitro-v3-server' : '@nuxt/nitro-server'))
  const { version } = builder(v3 ? 'nitro/package.json' : 'nitropack/package.json')
  // nitropack@2.14.0 shipped with 2.13.6 hardcoded in nitropack/meta.
  assert.equal(versions.nitro, version === '2.14.0' ? '2.13.6' : version)

  if (process.env.EXPECTED_NUXT_VERSION)
    assert.equal(framework.version, process.env.EXPECTED_NUXT_VERSION)
  if (process.env.EXPECTED_NITRO_VERSION)
    assert.equal(version, process.env.EXPECTED_NITRO_VERSION)
}

if (import.meta.main)
  await assertBuild('playground/.output')
