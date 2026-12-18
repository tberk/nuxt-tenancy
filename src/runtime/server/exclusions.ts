import { useServerHooks } from 'nuxt/server'
import { getOptions } from './options'

// SPA shells never run Vue plugins. Publish only the effective path prefixes
// (a deployment can narrow them), even for an excluded first request.
export default function () {
  useServerHooks().hook('render:html', ({ head }) => {
    const { ignorePaths } = getOptions()
    if (ignorePaths.length)
      head.push(`<meta name="nuxt-tenancy-exclusions" content="${encodeURIComponent(JSON.stringify(ignorePaths))}">`)
  })
}
