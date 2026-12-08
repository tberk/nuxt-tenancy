# nuxt-tenancy

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![License][license-src]][license-href]
[![Nuxt][nuxt-src]][nuxt-href]

Request-level multi-tenancy for Nuxt 4.6+ and Nuxt 5: resolve a tenant once per request and use it on the server, in the app, in routing, in caching and in API calls.

> [!WARNING]
> Early development. The module resolves a tenant per request on the server. App-side helpers such as `useTenant()` are not there yet. The `0.0.0` release on npm only reserves the package name.

## Planned features

- **Pluggable tenant resolution**: custom-domain map, subdomain, opt-in header and an async resolver, after host normalisation
- **Unified tenant context**: `getTenant(event)` on the server, `useTenant()` in the app, `requireTenant()` for tenant-only pages and routes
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
| `tenants` | not set | Known tenant ids. When set, the `subdomain` resolver accepts only these. |
| `ignorePaths` | `[]` | Paths that skip tenant resolution, such as health checks. Each entry also covers the paths below it. |
| `unknownTenant` | `'404'` | `'404'` answers an unknown host with a 404 before any route runs. `'continue'` lets it through with no tenant. |

The options are also exposed as private runtime config, so one build can serve different domains per deployment, for example `NUXT_TENANCY_ROOT_DOMAINS='["staging.example.com"]'`. Overrides are validated when the server handles its first request, and an invalid one fails every request with a 500 rather than resolving the wrong tenant.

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
| `getTenant(event)` | The tenant, `{ id }`, or `null` on the apex, for an unknown host in `continue` mode and on ignored paths. |
| `requireTenant(event)` | The tenant. Throws a 404 when there is none. |
| `getTenancy(event)` | How the host resolved: `state` (`tenant`, `apex` or `unknown`), the normalised `host` and the matching resolver or root domain. `null` on ignored paths. |

The same values are on `event.context.tenant` and `event.context.tenancy`.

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
