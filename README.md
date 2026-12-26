[![Nuxt Tenancy: multi-tenancy for Nuxt](https://nuxt-tenancy.tberk.com/banner.png)](https://nuxt-tenancy.tberk.com)

# Nuxt Tenancy

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![License][license-src]][license-href]
[![Nuxt][nuxt-src]][nuxt-href]

Serve multiple customers from one Nuxt 4 app. Resolve `acme.example.com` and `acme.io` to the same tenant, keep Globex separate and serve a public site at `example.com`. All hosts share one route tree and one fixed `app.baseURL`.

[Documentation](https://nuxt-tenancy.tberk.com) · [Example app](https://leaking.fyi) · [Playground](./playground/) · [Release notes](https://github.com/tberk/nuxt-tenancy/releases)

> [!WARNING]
> **Nuxt Tenancy is at an early stage.** It has seen little production use and is developed with heavy AI assistance. Approach it with caution: review the code and [test with two tenants](https://nuxt-tenancy.tberk.com/guide/testing) before you trust it with customer data.
>
> These examples target **0.7**. Before 1.0, minor releases can change the API.

## Quick start

In a Nuxt 4 app (4.7.1 or later), run `npm install nuxt-tenancy`. Merge these settings into your app.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['nuxt-tenancy'],
  tenancy: {
    rootDomains: ['localhost'],
    tenants: ['acme', 'globex'],
  },
  routeRules: {
    '/api/tenant': { tenancy: 'tenant' },
  },
})
```

```vue
<!-- app/app.vue -->
<script setup lang="ts">
const tenant = useTenant()
</script>

<template>
  <h1>{{ tenant ? `Hello, ${tenant.id}` : 'Welcome' }}</h1>
</template>
```

```ts
// server/api/tenant.get.ts
export default defineEventHandler((event) => {
  const tenant = requireTenant(event)
  return { id: tenant.id }
})
```

Run `npx nuxt dev` and open these hosts on the port Nuxt prints.

| Host | Home page | `/api/tenant` |
| --- | --- | --- |
| `acme.localhost` | Hello, acme | `{"id":"acme"}` |
| `globex.localhost` | Hello, globex | `{"id":"globex"}` |
| `localhost` (the apex) | Welcome | 404 |
| `missing.localhost` | 404 | 404 |

The [route rule](https://nuxt-tenancy.tberk.com/guide/route-scoping) checks the host before application server middleware and Nitro route cache reads. A page can also use `definePageMeta({ tenancy: 'tenant' })`. Protect its API separately.

**A tenant match identifies the customer.** For private data, [authenticate the visitor](https://nuxt-tenancy.tberk.com/recipes/authentication), check their membership and permissions for `tenant.id`, and [filter reads and writes](https://nuxt-tenancy.tberk.com/recipes/data-isolation) by that ID on the server. Keep personalized responses uncached.

## Example app

[leaking.fyi](https://leaking.fyi) is a trading game built with Nuxt Tenancy. Each port is a tenant with its own market, ledger and cache. Open [Coral](https://coral.leaking.fyi) and [Gull](https://gull.leaking.fyi) to compare two tenants, or [Isle](https://farisle.tberk.com) for one on a custom domain.

- The [code tour](https://leaking.fyi/how-it-works) links each app code sample to its file in the [source](https://github.com/tberk/leaking.fyi).
- The [leak report](https://leaking.fyi/leaks) compares plain Nuxt and Nuxt Tenancy caching the same page and shows live isolation checks.

## Choose where hosts live

### Fixed tenants

Keep a small directory in [configuration](https://nuxt-tenancy.tberk.com/getting-started/configuration). Replace `localhost` with your deployment root. Roots alone create no tenants. To add a custom domain and keep the original subdomain, replace the `tenants` list with the following.

```ts
tenants: [
  { id: 'acme', addresses: [{ domain: 'acme.io' }, { subdomain: 'acme' }] },
  'globex',
],
```

### Customer-managed domains

Use a [lookup resolver](https://nuxt-tenancy.tberk.com/guide/lookup-resolver) when customers can add domains. Put all addresses for a given ID in one place. For example, keep Globex in config and move Acme and both its hosts to your database. Implement the query below against active, verified domains.

```ts
// server/tenancy.ts
export default defineTenantResolver(async ({ host }) => {
  const org = await findActiveOrganizationByVerifiedHost(host)
  return org ? { id: org.id, primary: { domain: org.primaryHostname } } : null
})
```

## Links and redirects

The first configured address or a lookup’s `primary` supplies the preferred host. Aliases serve pages and APIs directly. Build links synchronously with `getTenantUrl(tenant, { event, path: '/catalog' })` and handle a `null` result. For [redirects](https://nuxt-tenancy.tberk.com/guide/links-and-redirects), choose eligible documents in server middleware and verify the destination with `getVerifiedPrimaryUrl`. Follow the [domain change checklist](https://nuxt-tenancy.tberk.com/guide/caching#changing-domains) before reassigning a host.

## Working with tenants

- Read a frozen snapshot with `getTenant(event)` or `requireTenant(event)`. Only the ID and [public data](https://nuxt-tenancy.tberk.com/guide/tenant-data) reach `useTenant()`. Inspect host, source and primary status with `useTenancy()`.
- Each request resolves independently by default. [Pin an internal API GET](https://nuxt-tenancy.tberk.com/guide/internal-calls) with `tenantFetch`, set up services in [hooks](https://nuxt-tenancy.tberk.com/guide/tenant-context) and run jobs with `runWithTenant`.
- Try custom domains on localhost in [Nuxt DevTools](https://nuxt-tenancy.tberk.com/guide/devtools) and [test with two tenants](https://nuxt-tenancy.tberk.com/guide/testing).
- Check [proxy trust](https://nuxt-tenancy.tberk.com/guide/proxies) and [Site Config and Sitemap requirements](https://nuxt-tenancy.tberk.com/guide/site-config) before deploying.

## Runtime support

On Node, CI tests Nuxt 4.7.1 with Nitro 2.14.0 and 3.0.261211-rc. Both support SSR, Nitro-backed SPAs and blocking [route caching](https://nuxt-tenancy.tberk.com/guide/caching) for public responses. Numeric `swr` requires Nitro v2. Only tenant-independent pages can be prerendered. See the [support matrix](https://nuxt-tenancy.tberk.com/getting-started/introduction#requirements) for deployment limits.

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
