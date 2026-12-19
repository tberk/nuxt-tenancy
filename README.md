[![Nuxt Tenancy: multi-tenancy for Nuxt](https://nuxt-tenancy.tberk.com/banner.png)](https://nuxt-tenancy.tberk.com)

# Nuxt Tenancy

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![License][license-src]][license-href]
[![Nuxt][nuxt-src]][nuxt-href]

Request-level multi-tenancy for Nuxt 4.7.1+: resolve a tenant once per request and use it on the server, in the app, in routing, in caching and in API calls.

- [📖 Documentation](https://nuxt-tenancy.tberk.com)
- [✨ Release notes](https://github.com/tberk/nuxt-tenancy/releases)

> [!NOTE]
> Before 1.0, a minor release may change the API. The [upgrading guide](https://nuxt-tenancy.tberk.com/getting-started/upgrading) says what each one asks of your app.

## Features

- 🔌 &nbsp;**Host-based tenant resolution**: ordered exact domains and subdomains, explicit wildcard mode and [your own lookup](https://nuxt-tenancy.tberk.com/guide/lookup-resolver) (a database or API), after host normalisation
- 🧩 &nbsp;**Unified tenant context**: `getTenant(event)` and `requireTenant(event)` on the server, `useTenant()` and `useRequiredTenant()` in the app, with [server-only tenant data](https://nuxt-tenancy.tberk.com/guide/tenant-data) kept out of the page
- 🛡 &nbsp;**Host validation**: one immutable snapshot per participating event (tenant, apex, reserved or unknown) with excluded paths such as health checks
- 🚦 &nbsp;**[Route scoping](https://nuxt-tenancy.tberk.com/guide/route-scoping)**: `definePageMeta({ tenancy })` and a `tenancy` route rule serve a page or a server route only to tenants or only on the apex, and answer the other side with a 404
- 🪝 &nbsp;**[Tenant lifecycle](https://nuxt-tenancy.tberk.com/guide/tenant-context)**: `tenancy:resolved` hooks to set up services per tenant, and `runWithTenant()` for tasks and queue workers
- 🔒 &nbsp;**[Cache safety](https://nuxt-tenancy.tberk.com/guide/caching)**: route caches partitioned by owner and host, plus tenant-scoped storage and cached functions
- 🔁 &nbsp;**[Internal calls](https://nuxt-tenancy.tberk.com/guide/internal-calls)**: `tenantFetch(event, path)` pins an in-process API GET to the caller’s immutable tenant snapshot
- 🔍 &nbsp;**[Optional Nuxt Site Config](https://nuxt-tenancy.tberk.com/guide/site-config)** for per-tenant canonical URLs, public metadata and indexing opt-outs. With [Nuxt Sitemap](https://nuxt-tenancy.tberk.com/guide/site-config#caching-sitemaps), set `sitemap.cacheMaxAgeSeconds: false` and keep XML routes dynamic and uncached. With i18n, also set `sitemap.autoI18n: false`
- 💻 &nbsp;**[Local development](https://nuxt-tenancy.tberk.com/guide/local-development)**: in `nuxt dev`, open a custom domain or a looked-up tenant on `localhost`, with no hosts-file edits
- 🧭 &nbsp;**[Nuxt DevTools](https://nuxt-tenancy.tberk.com/guide/devtools)**: a Tenancy tab in DevTools v4 shows how the page and each recent request resolved, which scope let them through, and switches tenant in one click
- 🧪 &nbsp;**[Test helpers](https://nuxt-tenancy.tberk.com/guide/testing)**: request the test server under a tenant's host, open a tenant's pages in a browser test, and give components a tenant with `mockTenant()`
- 🚀 &nbsp;CI tests Nuxt 4 on both Nitro v2 and Nitro v3

Data isolation, authentication, proxies, theming and @nuxtjs/i18n stay in your app, and the [recipes](https://nuxt-tenancy.tberk.com/recipes/data-isolation) show how to build them on the tenant. Billing and tenant onboarding are out of scope.

## Quick start

```bash
npx nuxt module add nuxt-tenancy
```

```ts
export default defineNuxtConfig({
  modules: ['nuxt-tenancy'],
  tenancy: {
    rootDomains: ['example.com', 'localhost'],
    tenants: ['acme', 'globex'],
  },
})
```

`acme.example.com` is now the tenant `acme`, and `example.com` the apex, with no tenant. In development, open `http://acme.localhost:3000`. Roots alone accept no tenants. To open every eligible label, omit `tenants` and set `wildcardSubdomains: true`.

All hosts use one Nuxt route tree and one fixed `app.baseURL`. Keep workspace parameters and locale prefixes in your routes. To move from the 0.6 path resolver, [give each tenant a host](https://nuxt-tenancy.tberk.com/guide/resolving-tenants#routes-and-the-app-base).

Use `definePageMeta({ tenancy: 'tenant' })` for a page or set `tenancy` in `routeRules` in `nuxt.config` for pages, JSON payloads and APIs. On dynamic requests, host policy and route rules run before application server middleware and Nitro route cache reads. A denial returns a plain `404 Not Found` with `Cache-Control: no-store`. Page meta runs later and uses Nuxt’s error page.

SSR hydrates only the public tenant and host outcome. [Nitro-backed SPAs and shared prerenders](https://nuxt-tenancy.tberk.com/guide/app#pages-without-server-rendering) use one uncached bootstrap request. Switch tenants with a full document navigation. Excluded pages stay tenant-independent.

Keep scoped routes dynamic. The build rejects inline tenancy in `defineRouteRules` and scoped prerenders, including crawled pages.

Keep the same case-sensitive ID when adding a domain. For example, replace the list above with this one to make `acme.io` primary and keep serving Acme under both roots.

```ts
tenants: [{ id: 'acme', addresses: [{ domain: 'acme.io' }, { subdomain: 'acme' }] }, 'globex'],
```

Aliases serve requests directly. Build links synchronously with `getTenantUrl('acme', { event, path: '/catalog' })`. For [app-owned redirects](https://nuxt-tenancy.tberk.com/guide/links-and-redirects), select eligible documents in server middleware and call `await getVerifiedPrimaryUrl(event, { path: '/catalog' })`.

On a tenant request, `getTenancy(event)` exposes the matched `address`, its `source` and whether the host is primary. See [moving from 0.6](https://nuxt-tenancy.tberk.com/getting-started/configuration#moving-from-06) for removed options and the new `reserved` state.

```ts
// server/api/projects.ts
export default defineEventHandler((event) => {
  const tenant = requireTenant(event) // 404 when there is no tenant
  return listProjects(tenant.id)
})
```

```vue
<!-- app.vue -->
<script setup lang="ts">
const tenant = useTenant()
</script>

<template>
  <h1>{{ tenant ? `Hello, ${tenant.id}` : 'Welcome' }}</h1>
</template>
```

For database tenants, add a resolver in `server/tenancy.ts`. Query by the normalized host and return `null` for a miss. Keep each tenant’s ID and all its addresses in one source.

```ts
export default defineTenantResolver(async ({ host }) => {
  const org = await findActiveOrganizationByVerifiedHost(host)
  return org ? { id: org.id, primary: { domain: org.primaryHostname } } : null
})
```

Each lookup runs independently by default. If a stale answer is acceptable, [opt into local caching](https://nuxt-tenancy.tberk.com/guide/lookup-resolver#caching) with `defineTenantResolver({ resolve, cache: {} })`. Concurrent lookups for the same host then share one call.

Read the [documentation](https://nuxt-tenancy.tberk.com) for custom domains, database lookups, proxies, caching and the full API.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) to set up the project, run the tests and preview the docs.

## Security

Report a security problem in private, as [SECURITY.md](./SECURITY.md) describes, and not in a public issue.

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
