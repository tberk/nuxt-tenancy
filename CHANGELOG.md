# Changelog


## v0.4.0

[compare changes](https://github.com/tberk/nuxt-tenancy/compare/v0.3.0...v0.4.0)

### 🚀 Enhancements

- ⚠️  Add tenant context and lifecycle ([f3b5760](https://github.com/tberk/nuxt-tenancy/commit/f3b5760))

### 🩹 Fixes

- Keep stale answers out of the shared tenant cache ([4fffa65](https://github.com/tberk/nuxt-tenancy/commit/4fffa65))
- Vary every answer of a redirecting host by Accept ([004c29a](https://github.com/tberk/nuxt-tenancy/commit/004c29a))
- Give the links of prerendered pages the prefix of a tenant in the path ([7ef98c2](https://github.com/tberk/nuxt-tenancy/commit/7ef98c2))

### 📖 Documentation

- Add a guide to tenant context and lifecycle ([d1c18b9](https://github.com/tberk/nuxt-tenancy/commit/d1c18b9))
- Say the app hook runs before hydration, and redirect in production only ([7d09c78](https://github.com/tberk/nuxt-tenancy/commit/7d09c78))
- Say when prerendered links get the prefix of a tenant in the path ([e719d89](https://github.com/tberk/nuxt-tenancy/commit/e719d89))

### ✅ Tests

- Cover tenant context, hooks, storage and invalidation ([43ace0e](https://github.com/tberk/nuxt-tenancy/commit/43ace0e))
- Cover the links of prerendered pages below a prefix ([8a25559](https://github.com/tberk/nuxt-tenancy/commit/8a25559))

#### ⚠️ Breaking Changes

- ⚠️  Add tenant context and lifecycle ([f3b5760](https://github.com/tberk/nuxt-tenancy/commit/f3b5760))

### ❤️ Contributors

- Tugberk Kilic <kilictugberk@gmail.com>

## v0.3.0

[compare changes](https://github.com/tberk/nuxt-tenancy/compare/v0.2.0...v0.3.0)

### 🚀 Enhancements

- Add the path resolver for tenants in the first path segment ([085bbce](https://github.com/tberk/nuxt-tenancy/commit/085bbce))

### 📖 Documentation

- Add a guide to tenants in the path ([72a2b4d](https://github.com/tberk/nuxt-tenancy/commit/72a2b4d))

### ✅ Tests

- Cover the path resolver with @nuxtjs/i18n ([9591a35](https://github.com/tberk/nuxt-tenancy/commit/9591a35))

### ❤️ Contributors

- Tugberk Kilic <kilictugberk@gmail.com>

## v0.2.0

[compare changes](https://github.com/tberk/nuxt-tenancy/compare/v0.1.1...v0.2.0)

### 🚀 Enhancements

- Set the site config of nuxt-site-config per tenant ([714f8f0](https://github.com/tberk/nuxt-tenancy/commit/714f8f0))
- Turn off the sitemap cache of @nuxtjs/sitemap ([da92707](https://github.com/tberk/nuxt-tenancy/commit/da92707))

### 🩹 Fixes

- Answer a host that makes no URL with a 404 instead of a 500 ([79d5623](https://github.com/tberk/nuxt-tenancy/commit/79d5623))

### 📖 Documentation

- Add a guide to site config and SEO per tenant ([ccbfe98](https://github.com/tberk/nuxt-tenancy/commit/ccbfe98))
- Add emojis to the README features list ([a4f55e7](https://github.com/tberk/nuxt-tenancy/commit/a4f55e7))

### ❤️ Contributors

- Tugberk Kilic <kilictugberk@gmail.com>

## v0.1.1

[compare changes](https://github.com/tberk/nuxt-tenancy/compare/v0.1.0...v0.1.1)

### 🩹 Fixes

- Resolve the tenant before the app's own server middleware ([d17bbd5](https://github.com/tberk/nuxt-tenancy/commit/d17bbd5))
- Accept the h3 event of an auto-imported handler in tenantFetch ([2e49403](https://github.com/tberk/nuxt-tenancy/commit/2e49403))

### 📖 Documentation

- Set up a Docus site in docs/ ([55bbaa3](https://github.com/tberk/nuxt-tenancy/commit/55bbaa3))
- Add guides, recipes and an API reference to the docs site ([c846c1e](https://github.com/tberk/nuxt-tenancy/commit/c846c1e))
- Shrink the README to a pitch and a quick start ([c6aa30e](https://github.com/tberk/nuxt-tenancy/commit/c6aa30e))
- Show the tenant in the app's own server middleware ([008e98b](https://github.com/tberk/nuxt-tenancy/commit/008e98b))
- Add an animated host-to-tenant demo to the landing page ([381c22a](https://github.com/tberk/nuxt-tenancy/commit/381c22a))
- Add the nuxt-tenancy logo to the header, favicon and social images ([fcc487c](https://github.com/tberk/nuxt-tenancy/commit/fcc487c))
- Call the module Nuxt Tenancy in prose and titles ([f2f4273](https://github.com/tberk/nuxt-tenancy/commit/f2f4273))
- Add a banner to the README ([4a40ec6](https://github.com/tberk/nuxt-tenancy/commit/4a40ec6))
- Keep the theming recipe from leaving an empty style on the apex ([ce30d0b](https://github.com/tberk/nuxt-tenancy/commit/ce30d0b))
- Mark the tenancy runtime config key as internal ([3f7d2b4](https://github.com/tberk/nuxt-tenancy/commit/3f7d2b4))

### 📦 Build

- Leave the server tsconfig.json out of the published package ([a413448](https://github.com/tberk/nuxt-tenancy/commit/a413448))

### ❤️ Contributors

- Tugberk Kilic <kilictugberk@gmail.com>

## v0.1.0

First release: request-level multi-tenancy for Nuxt 4.6+ and Nuxt 5, tested on Nitro v2 and Nitro v3.

### 🚀 Enhancements

- Resolve a tenant per request from a custom-domain map, a subdomain, an opt-in header or your own lookup in `server/tenancy.ts`, after host normalisation and validation
- Three outcomes per request (tenant, apex, unknown host), with a 404 or pass-through for unknown hosts and `ignorePaths` for health checks
- `getTenant`, `requireTenant`, `getTenancy` and `tenantFetch` on the server; `useTenant`, `useRequiredTenant` and `useTenancy` in the app
- Public and server-only tenant data, with only the public part in the page payload
- Cached route rules vary by host, plus `X-Forwarded-Host` and the tenant header when those are in use
- A bounded, deduplicated cache for the lookup resolver
- Trusted `X-Forwarded-Host` behind a proxy
- Tenants on `ssr: false` and prerendered pages, resolved in the browser
- Root and custom domains allowed in the Vite dev server

### 📖 Documentation

- Recipes for theming, data isolation, authentication, proxies and @nuxtjs/i18n
