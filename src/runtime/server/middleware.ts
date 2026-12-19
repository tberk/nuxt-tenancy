import { defineEventHandler, matchRouteRules, useRuntimeConfig } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import nitro, { spa } from '#nuxt-tenancy/nitro'
// The development override in `nuxt dev`, or `null` in a production build.
import devOverride from '#nuxt-tenancy/override'
// The recording of the Requests view of the DevTools tab in `nuxt dev`, or
// `null` in any other build.
import recorder from '#nuxt-tenancy/recorder'
import sitemap from '#nuxt-tenancy/sitemap'
import { normalizeHost, requestProtocol } from '../shared/host'
import { isIgnoredPath, TENANCY_ENDPOINT } from '../shared/paths'
import { deepFreeze } from '../shared/resolve'
import { getScopePath, isInScope } from '../shared/scope'
import { admitCaller } from './admission'
import { openRouteCache } from './cache'
import { consumeBinding } from './fetch'
import { reportServerError } from './diagnostics'
import { applySiteConfig } from './site-config'
import { getOptions } from './options'
import { callTenancyHook, readRequestHost, resolveHost } from './resolver'
import type { Resolved } from './resolver'

// Terminate in middleware. Throwing would render Nuxt's error page.
function stop(event: RequestEvent, status: 404 | 500): Response {
  nitro.markNoStore(event)
  return new Response(status === 404 ? 'Not Found' : 'Tenant Resolution Failed', {
    status,
    headers: { 'cache-control': 'no-store' },
  })
}

function getURL(event: { url?: URL, req: Request }): URL | null {
  // Reading `event.url` parses the request URL, which throws when the `Host`
  // header is malformed, such as a port out of range or a list of hosts.
  try {
    return event.url ?? new URL(event.req.url)
  }
  catch {
    return null
  }
}

// Nuxt renders its error page through an internal request to this path, with
// the original headers. Throwing there again would turn a 404 into a 500.
const NUXT_ERROR_PATH = '/__nuxt_error'

/** A request header, or `null` when the request is too malformed to read. */
function readHeader(event: RequestEvent, name: string): string | null {
  try {
    return event.req.headers.get(name)
  }
  catch {
    return null
  }
}

async function deny(event: RequestEvent, { tenancy, tenant }: Resolved): Promise<Response> {
  if (tenancy.state === 'unknown') {
    try {
      await callTenancyHook(event, tenancy, tenant)
    }
    catch (error) {
      // A failing observer must not turn a denial into an app error render.
      reportServerError('tenancy:unknown failed on a denied request', error)
    }
  }
  return stop(event, 404)
}

export default defineEventHandler(async (event) => {
  // Local requests can carry a shallow copy of their parent's context.
  // Clear it even for excluded paths and framework endpoints.
  const context = event.context as Record<string, unknown>
  delete context.tenant
  delete context.tenancy

  // Prerendered pages are served to every host, so they are rendered with no
  // tenant. The app resolves the tenant in the browser after hydration.
  if (import.meta.prerender)
    return

  const pinned = consumeBinding(event)
  if (pinned === false)
    return stop(event, 404)
  const options = getOptions()
  // Keep the scheme on the request a cached route renders with.
  // Only HTTP and HTTPS are valid, including on an in-process request.
  if (options.trustForwardedProto) {
    const proto = readHeader(event, 'x-forwarded-proto')
    if (proto === null)
      nitro.setRequestHeader(event, 'x-forwarded-proto', getURL(event)?.protocol === 'https:' ? 'https' : 'http')
  }

  const url = getURL(event)
  // Before any await, and for every path a cache rule can cover.
  const cache = openRouteCache(event, url, options)
  // A request URL that does not parse is not one of the ignored paths.
  const path = nitro.appPath(url?.pathname ?? '', useRuntimeConfig().app.baseURL)
  // Both routers accept one trailing slash on the module's endpoints.
  const endpoint = path.endsWith('/') ? path.slice(0, -1) : path
  const method = nitro.requestMethod(event)

  const xml = sitemap?.matches(path) ? sitemap : null
  if (xml) {
    const failure = xml.check(event, options, url?.protocol === 'https:' ? 'https' : 'http')
    if (failure)
      return failure
  }

  if (import.meta.dev) {
    // Protect these handlers even under ignorePaths so a public route
    // header cannot cache a simulation.
    if (devOverride?.isEndpoint(endpoint) || recorder?.isEndpoint(endpoint)) {
      // Other methods could fall through to Vue without admission.
      if (method !== 'GET' && method !== 'HEAD')
        return stop(event, 404)
      nitro.markNoStore(event)
      return
    }
  }
  if (isIgnoredPath(path, options.ignorePaths))
    return cache?.exclude()

  // The error page is a second request for a visit that is recorded already.
  const isErrorPage = path === NUXT_ERROR_PATH && nitro.isRenderingError(event)
  // Both Nuxt builders put the original, base-relative URL in the internal
  // error request. Never take this hint from a direct request.
  if (isErrorPage && isIgnoredPath(url?.searchParams.get('url') ?? '', options.ignorePaths))
    return cache?.exclude()

  // Validate the real authority first. A pinned child already carries
  // its caller's simulation, even without forwarded cookies.
  const rawHost = pinned ? pinned.rawHost : readRequestHost(event, options)
  const host = import.meta.dev ? normalizeHost(rawHost) : null
  const simulatedHost = import.meta.dev && host && !pinned ? devOverride?.read(event)?.host : undefined
  const recording = import.meta.dev && !isErrorPage
    ? recorder?.start({ method, path, host, pinned: !!pinned, simulatedHost })
    : undefined

  let result: Resolved
  try {
    if (import.meta.dev) {
      result = pinned ?? await resolveHost(options, simulatedHost ?? rawHost, recording)
      if (host && simulatedHost)
        result = { ...result, tenancy: { ...result.tenancy, overridden: { host } }, rawHost }
    }
    else {
      result = pinned ?? await resolveHost(options, rawHost)
    }
    if (!pinned)
      deepFreeze(result)
  }
  catch {
    if (import.meta.dev)
      recording?.failed()
    return stop(event, 500)
  }

  // The only binding for this event. Non-enumerable properties stay out of
  // shallow context copies and neither property can be reassigned.
  const { tenancy, tenant } = result
  Object.defineProperties(context, {
    tenant: { value: tenant },
    tenancy: { value: tenancy },
  })
  if (import.meta.dev)
    recording?.resolved(tenancy)

  // Nuxt renders a page error in a separate event. Give it a snapshot
  // without repeating admission or retrying a failed application hook.
  const bootstrap = endpoint === TENANCY_ENDPOINT && (method === 'GET' || (method === 'HEAD' && nitro.headUsesGet))
  if (bootstrap)
    nitro.markNoStore(event)
  const rule = matchRouteRules(getScopePath(path), method)
  if (!isErrorPage) {
    if (tenancy.state === 'unknown' && (xml || options.unknownHost === '404' || tenancy.reason === 'malformed-host')) {
      if (import.meta.dev)
        recording?.outcome('unknown-host')
      return deny(event, result)
    }
    // Public bootstrap enforces host policy even under a broad rule.
    if (!bootstrap) {
      const { tenancy: scope } = rule as { tenancy?: unknown }
      if (import.meta.dev)
        recording?.rule(scope, tenancy)
      if (!isInScope(scope, tenancy))
        return deny(event, result)
    }
  }

  // Admission is complete. Only now can Nitro find an entry for this owner.
  cache?.partition(tenancy)
  if (import.meta.dev)
    recording?.attach(context)
  const scheme = url && requestProtocol(event.req.headers, options, url.protocol === 'https:' ? 'https' : 'http')
  // An SSR rule also covers server endpoints. Keep tenant metadata out
  // of generic shells, including error renders, even on a reassignment.
  let injected: string | undefined
  if (scheme && options.siteConfig && context.siteConfig) {
    const shell = !bootstrap && (spa || nitro.isSpaRule(rule.ssr))
      && (path === NUXT_ERROR_PATH || !nitro.isServerRoute(event))
    injected = applySiteConfig(event, result, scheme, options.rootDomains, shell)
  }

  if (xml) {
    const failure = xml.checkOrigin(event, result, scheme, injected)
    if (failure)
      return failure
  }

  if (!isErrorPage) {
    if (scheme)
      admitCaller(event, result, scheme)
    await callTenancyHook(event, tenancy, tenant)
  }
})
