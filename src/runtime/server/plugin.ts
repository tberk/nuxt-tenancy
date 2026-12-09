// The app's own base URL comes from the dispatcher: on Nitro v3 the runtime
// config of a tenant's request has the tenant's.
import dispatcher from '#nuxt-tenancy/dispatch'
import { PRERENDER_PREFIX_GLOBAL } from '../shared/paths'
import { joinPath, prefixLocation } from '../shared/resolve'
import type { Tenancy } from '../shared/types'

interface HtmlContext {
  head: string[]
  bodyAppend: string[]
}

interface RenderEvent {
  context: { tenancy?: Tenancy }
  path?: string
  url?: URL
}

interface ServerApp {
  hooks: { hook: (name: 'render:html', fn: (html: HtmlContext, context: { event: RenderEvent }) => void) => unknown }
}

const PAYLOAD_FILE = '_payload.json'
// The preload link and the payload script of a page name its payload.
const PAYLOAD_URL_RE = /\b(href|data-src)="(\/[^"]*_payload\.json[^"]*)"/g

/**
 * A prerendered page is one file for every URL it is served at, so it names
 * the app's own base URL. When the server sends it below the prefix of a
 * tenant in the path, the address is the page's path with one more segment
 * before it. This script, which runs before the app starts, then makes that
 * segment the base URL, so the visitor stays below the tenant's prefix as on
 * a page that the server rendered. It also leaves the prefix on `window`, so
 * the app knows to give the page's links the prefix once it has hydrated.
 */
function getPrerenderScript(rendered: string): string {
  const path = JSON.stringify(rendered.replace(/\/+$/, '') || '/').replace(/</g, '\\u003C')
  return `<script>(function(){var a=window.__NUXT__&&window.__NUXT__.config&&window.__NUXT__.config.app;if(!a)return;`
    + `var b=a.baseURL.replace(/\\/+$/,""),t=function(p){return p.replace(/\\/+$/,"")||"/"},p=location.pathname;`
    + `if(p.indexOf(b+"/")!==0)return;p=p.slice(b.length);`
    + `var m=/^\\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\\/.*)?$/.exec(p);`
    + `if(!m||t(p)===${path}||t(m[2]||"/")!==${path})return;`
    + `a.cdnURL=a.cdnURL||a.baseURL;a.baseURL=b+"/"+m[1]+"/";window.${PRERENDER_PREFIX_GLOBAL}=b+"/"+m[1]})()</script>`
}

/**
 * The page tells the browser the app's base URL, which the router, `$fetch`
 * and `navigateTo()` work below. For a tenant in the path it is the tenant's
 * prefix, which a page rendered for the request has from the runtime config.
 * A page that is rendered in the browser alone (`ssr: false`) gets it here,
 * in the config the page carries, as does the payload URL of a cached page.
 * A prerendered page finds it in the browser.
 */
export default (nitroApp: ServerApp): void => {
  nitroApp.hooks.hook('render:html', (html, { event }) => {
    if (import.meta.prerender) {
      const base = (dispatcher.getAppConfig().baseURL || '/').replace(/\/+$/, '')
      const pathname = (event.url?.pathname ?? event.path ?? '/').replace(/[?#].*$/, '')
      html.bodyAppend.push(getPrerenderScript(base && pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname))
      return
    }
    const tenancy = event.context.tenancy
    const prefix = tenancy?.state === 'tenant' ? tenancy.pathPrefix : undefined
    if (!prefix)
      return
    const { baseURL = '/', cdnURL } = dispatcher.getAppConfig()
    const from = `baseURL:${JSON.stringify(baseURL)}`
    const to = `baseURL:${JSON.stringify(`${joinPath(baseURL, prefix)}/`)}`
    const patch = (chunk: string) => {
      // The payload of a cached page is a request of its own, which must
      // reach the tenant: the page names it by the app's path.
      if (chunk.includes(PAYLOAD_FILE))
        chunk = chunk.replace(PAYLOAD_URL_RE, (_match, attribute: string, url: string) => `${attribute}="${prefixLocation(url, prefix, baseURL)}"`)
      if (!chunk.includes('__NUXT__') || !chunk.includes(from))
        return chunk
      // Build assets and public files stay at the app's own base URL.
      return chunk.replace(from, to).replace(cdnURL ? to : 'cdnURL:""', cdnURL ? to : `cdnURL:${JSON.stringify(baseURL)}`)
    }
    html.head = html.head.map(patch)
    html.bodyAppend = html.bodyAppend.map(patch)
  })
}
