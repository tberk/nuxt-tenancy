import { createRequire } from 'node:module'
import { join } from 'node:path'
import { addServerTemplate, getNuxtVersion, useLogger } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { TenancyConfigError } from './runtime/shared'

// Nuxt loads its builder relative to its own installation. The app root
// can be outside the workspace. Both Nitro packages may be installed and
// nitropack 2.14.0 reports 2.13.6 in its generated metadata.
function builderVersion(nuxt: Nuxt, major: 2 | 3): string | undefined {
  try {
    const framework = createRequire(join(nuxt.options.appDir, 'package.json'))
    const builder = createRequire(framework.resolve(major === 2 ? '@nuxt/nitro-server' : '@nuxt/nitro-v3-server'))
    return builder(major === 2 ? 'nitropack/package.json' : 'nitro/package.json').version
  }
  catch {
    return undefined
  }
}

function pluginPath(path: string) {
  return path.replaceAll('\\', '/').replace(/\.[cm]?[jt]s$/, '')
}

export function setupSiteConfig(nuxt: Nuxt, major: 2 | 3, reset: string) {
  let enabled = false
  addServerTemplate({
    filename: '#nuxt-tenancy/site-config',
    getContents: () => enabled
      ? 'import { updateSiteConfig, getSiteConfig, getNitroOrigin } from "#site-config/server"\nexport default { updateSiteConfig, getSiteConfig, getNitroOrigin }'
      : 'export default null',
  })

  // Include transitive installations and either module order.
  nuxt.hook('modules:done', () => {
    const site = nuxt.options._installedModules.find(m => m.meta.name === 'nuxt-site-config')
    const runtime = nuxt.options.alias['#site-config']
    if (!site || !runtime)
      return
    const version = builderVersion(nuxt, major)
    enabled = site.meta.version === '5.2.0' && getNuxtVersion(nuxt) === '4.7.1'
      && version === (major === 2 ? '2.14.0' : '3.0.261211-rc')
    if (!enabled) {
      const isolation = major === 3 ? ' Nuxt Tenancy also skips Site Config isolation for nested requests, even with tenancy.siteConfig: false.' : ''
      useLogger('nuxt-tenancy').warn(`Skipping Site Config injection for unverified nuxt-site-config ${site.meta.version}, Nuxt ${getNuxtVersion(nuxt)}, Nitro ${version ?? 'unknown'}.${isolation}`)
      return
    }
    if (major !== 3)
      return

    // Site Config prepends its own plugin during setup. A reset in server
    // middleware would run too late, after site-config:init.
    nuxt.hook('nitro:config', (config) => {
      config.plugins = [reset, ...config.plugins ?? []]
    })
    nuxt.hook('nitro:init', (nitro) => {
      function checkOrder() {
        const plugins = nitro.options.plugins.map(pluginPath)
        const init = plugins.indexOf(pluginPath(runtime + '/server/plugins/init'))
        const isolate = plugins.indexOf(pluginPath(reset))
        if (isolate < 0 || isolate >= init)
          throw new TenancyConfigError('Nitro v3 must isolate nested requests before nuxt-site-config initializes. Check the Nitro plugin order.')
      }
      checkOrder()
      nitro.hooks.hook('build:before', checkOrder)
    })
  })
  return () => enabled
}
