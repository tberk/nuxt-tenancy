# nuxt-tenancy

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![License][license-src]][license-href]
[![Nuxt][nuxt-src]][nuxt-href]

Request-level multi-tenancy for Nuxt 4.6+ and Nuxt 5: resolve a tenant once per request and use it on the server, in the app, in routing, in caching and in API calls.

> [!WARNING]
> Early development. The module is scaffolded but does not resolve tenants yet. The `0.0.0` release on npm only reserves the package name.

## Planned features

- **Pluggable tenant resolution**: custom-domain map, subdomain, opt-in header and an async resolver, after host normalisation
- **Unified tenant context**: `getTenant(event)` on the server, `useTenant()` in the app, `requireTenant()` for tenant-only pages and routes
- **Host validation**: three outcomes per request (tenant, apex, unknown) with excluded paths such as health checks
- **Cache safety**: route caches varied by host so one tenant's page is never served to another
- **Internal calls and theming**: `tenantFetch(event, path)` and a `useHead` recipe for per-tenant CSS variables
- **Nuxt 5 ready**: server code imports only from `nuxt/server`, and CI runs on Nitro v2 and Nitro v3

Data isolation, authentication, custom-domain provisioning and billing are out of scope and will be covered by recipes.

## Planned setup

```bash
npx nuxt module add nuxt-tenancy
```

```ts
export default defineNuxtConfig({
  modules: ['nuxt-tenancy'],
  tenancy: {
    // Options arrive with host handling and resolvers.
  },
})
```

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
