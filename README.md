# nuxt-tenancy

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![License][license-src]][license-href]
[![Nuxt][nuxt-src]][nuxt-href]

Request-level multi-tenancy for Nuxt 4.6+ and Nuxt 5: resolve a tenant once per request and use it on the server, in the app, in routing, in caching and in API calls.

> [!WARNING]
> Early development. The module resolves a tenant per request, exposes it on the server and in the app, and keeps cached routes apart per tenant. Async resolvers and proxy support are not there yet. The `0.0.0` release on npm only reserves the package name.

## Planned features

- **Pluggable tenant resolution**: custom-domain map, subdomain, opt-in header and an async resolver, after host normalisation
- **Unified tenant context**: `getTenant(event)` on the server, `useTenant()` in the app, `requireTenant()` for tenant-only pages and routes, with server-only tenant data kept out of the page
- **Host validation**: three outcomes per request (tenant, apex, unknown) with excluded paths such as health checks
- **Cache safety**: route caches varied by host so one tenant's page is never served to another
- **Internal calls and theming**: `tenantFetch(event, path)` and a `useHead` recipe for per-tenant CSS variables
- **Nuxt 5 ready**: server code imports only from `nuxt/server`, and CI runs on Nitro v2 and Nitro v3

Data isolation, authentication, custom-domain provisioning and billing are out of scope and will be covered by recipes.

## Setup

```bash
npx nuxt module add nuxt-tenancy
```

```ts
export default defineNuxtConfig({
  modules: ['nuxt-tenancy'],
  tenancy: {
    rootDomains: ['example.com', 'localhost'],
    customDomains: { 'acme.io': 'acme' },
    ignorePaths: ['/healthz'],
  },
})
```

Options are validated at build time: a malformed host, a host with a port or an unknown resolver stops the build with a message that names the option.

| Option | Default | What it does |
| --- | --- | --- |
| `rootDomains` | `[]` | Domains the app is served from. A request to one of them is the apex, which has no tenant. |
| `resolvers` | `['customDomain', 'subdomain']` | Resolvers to try, in order. The first match wins. |
| `customDomains` | `{}` | Hosts mapped to tenant ids. Map a root domain here to make its apex a tenant. |
| `tenants` | not set | Known tenants, as ids or as objects with [tenant data](#tenant-data). When set, the `subdomain` resolver accepts only these. |
| `ignorePaths` | `[]` | Paths that skip tenant resolution, such as health checks. Each entry also covers the paths below it. |
| `unknownTenant` | `'404'` | `'404'` answers an unknown host with a 404 before any route runs. `'continue'` lets it through with no tenant. |
| `cache.varyByHost` | `true` | Gives each host its own entry in route caches. See [Caching](#caching). |

The options other than `cache` are also exposed as private runtime config, so one build can serve different domains per deployment, for example `NUXT_TENANCY_ROOT_DOMAINS='["staging.example.com"]'`. Overrides are validated when the server handles its first request, and an invalid one fails every request with a 500 rather than resolving the wrong tenant.

### How a host resolves

Hosts are normalised first: lowercased, with the port and a trailing dot removed. A malformed host, such as one with a path, userinfo, an empty label or non-ASCII characters, is unknown. Then each request ends in one of three states:

- **tenant**: a resolver matched. `customDomain` looks the host up in `customDomains`. `subdomain` takes a single label directly under a root domain, so `acme.example.com` is the tenant `acme`, while `eu.acme.example.com` matches nothing.
- **apex**: the host is a root domain and no resolver matched it.
- **unknown**: anything else.

Without a `tenants` list, every single-label subdomain is a tenant, `www` included. Set `tenants`, or map `www.example.com` in `customDomains`, if that matters for your app.

## Server usage

A server middleware resolves the tenant before any route runs. These helpers are auto-imported in server code:

```ts
// server/api/projects.ts
export default defineEventHandler((event) => {
  const tenant = requireTenant(event) // 404 when there is no tenant
  return listProjects(tenant.id)
})
```

| Helper | Returns |
| --- | --- |
| `getTenant(event)` | The tenant, with its server-only fields, or `null` on the apex, for an unknown host in `continue` mode and on ignored paths. |
| `requireTenant(event)` | The tenant. Throws a 404 when there is none. |
| `getTenancy(event)` | How the host resolved: `state` (`tenant`, `apex` or `unknown`), the normalised `host` and the matching resolver or root domain. `null` on ignored paths. |

The same values are on `event.context.tenant` and `event.context.tenancy`. Tenants are shared by all requests and frozen, so copy one before changing it.

## App usage

The tenant reaches the app through `useState`, so it is resolved once on the server and hydrated in the browser. These composables are auto-imported:

```vue
<script setup lang="ts">
const tenant = useTenant()
</script>

<template>
  <h1>{{ tenant?.public.name ?? 'Welcome' }}</h1>
</template>
```

| Composable | Returns |
| --- | --- |
| `useTenant()` | A computed ref to the public tenant, `{ id, public }`, or `null` when there is no tenant. |
| `requireTenant()` | The public tenant, for tenant-only pages. Throws a fatal 404, which shows the error page, when there is none. |
| `useTenancy()` | A computed ref to how the host resolved, as `getTenancy(event)` returns it. Use it to tell the apex from an unknown host in `continue` mode. |

## Tenant data

Tenants listed as objects carry data. As with runtime config, fields under `public` reach the browser, and every other field stays on the server:

```ts
export default defineNuxtConfig({
  tenancy: {
    rootDomains: ['example.com'],
    tenants: [
      { id: 'acme', public: { name: 'Acme Corp' }, plan: 'pro' },
      'globex', // no data
    ],
  },
})
```

`getTenant(event)` returns the whole tenant. `useTenant()` returns only `id` and `public`, and the page payload carries nothing else, so the browser never sees `plan`. A tenant without data has an empty `public` object.

Declare the fields to type them everywhere:

```ts
// tenancy.d.ts
declare module '#tenancy' {
  interface TenantPublicData {
    name: string
  }
  interface TenantData {
    plan: 'free' | 'pro'
  }
}

export {}
```

### Pages without server rendering

Some pages carry no tenant from the server, and the app resolves it in the browser with a request to `/_tenancy`, an endpoint the module adds:

- **`ssr: false`**, for the whole app or as a route rule: the app waits for the tenant before it renders, so `useTenant()` has it from the start.
- **Prerendered pages**: one HTML file is served to every host, so the server renders them with no tenant. `useTenant()` is `null` while the page hydrates, which keeps the first render identical to the server's, and then updates. Render tenant data on these pages only where a late update is fine, and do not call `requireTenant()` in them: it fails the prerender with a 404.
- **Ignored paths**: rendered without a tenant and resolved in the browser, like prerendered pages.

Static hosting without a server, such as `nuxt generate`, has no `/_tenancy` endpoint, so the tenant stays `null` there.

## Caching

Routes cached with the `swr` or `cache` route rules keep one cache entry per host, so one tenant's page, `_payload.json` or API response is never served to another. The module adds `host` to `cache.varies` of every such rule at build time:

```ts
export default defineNuxtConfig({
  routeRules: {
    '/blog/**': { swr: 600 }, // built as { swr: 600, cache: { varies: ['host'] } }
  },
})
```

Cached responses carry `Vary: host`, so caches in front of the app, such as a CDN, also know that the response depends on the host. Error responses, such as the 404 for an unknown host or from `requireTenant()`, are never cached.

This matters most on Nitro v2, the default on Nuxt 4, which keys route caches by path alone and renders a cached route without the request's `Host` header. Nitro v3 already keys by host, so there the rule only adds the `Vary` header. Nitro keys each spelling of a host, such as one with a port, as a separate entry.

Some caches are outside what the module can change:

- **Your own cached handlers and functions.** `defineCachedEventHandler` needs `varies: ['host']` on Nitro v2. `defineCachedFunction` keys by its arguments only, so pass the tenant id as an argument or use it in `getKey`.
- **`isr` route rules.** The hosting platform keeps that cache outside Nitro, so the build warns about each `isr` rule. Check that your platform keeps one cache per host, or use `swr` instead.
- **Unknown hosts in `continue` mode.** They render with no tenant and are cached like any other host.

Set `cache: { varyByHost: false }` to leave route rules unchanged, for example when every cached route is the same for all tenants.

## Development

Requires Node.js 20.19+ and pnpm (the version is pinned in `package.json`).

```bash
# Install dependencies
pnpm install

# Generate type stubs
pnpm dev:prepare

# Develop with the playground
pnpm dev

# Build the playground
pnpm dev:build

# Lint and typecheck
pnpm lint
pnpm test:types

# Run Vitest
pnpm test
pnpm test:watch
```

The browser tests need Chromium, installed once with `pnpm exec playwright-core install chromium`.

The playground has two tenants, served at `http://acme.localhost:3000` and `http://globex.localhost:3000`, with `http://localhost:3000` as the apex. Browsers resolve `*.localhost` to the loopback address, so no hosts-file edits are needed.

### Testing on Nitro v3

Nuxt 4 builds with Nitro v2 by default. To build and test with Nitro v3, the way the second CI leg does, add the `nitro` package without committing the change:

```bash
pnpm add -D -w nitro@latest
NITRO_MAJOR=3 pnpm test
```

## License

[MIT](./LICENSE)

<!-- Badges -->
[npm-version-src]: https://img.shields.io/npm/v/nuxt-tenancy/latest.svg?style=flat&colorA=020420&colorB=00DC82
[npm-version-href]: https://npmjs.com/package/nuxt-tenancy

[npm-downloads-src]: https://img.shields.io/npm/dm/nuxt-tenancy.svg?style=flat&colorA=020420&colorB=00DC82
[npm-downloads-href]: https://npm.chart.dev/nuxt-tenancy

[license-src]: https://img.shields.io/npm/l/nuxt-tenancy.svg?style=flat&colorA=020420&colorB=00DC82
[license-href]: https://npmjs.com/package/nuxt-tenancy

[nuxt-src]: https://img.shields.io/badge/Nuxt-020420?logo=nuxt
[nuxt-href]: https://nuxt.com
