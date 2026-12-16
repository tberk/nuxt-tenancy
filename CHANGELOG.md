# Changelog


## v0.6.0

[compare changes](https://github.com/tberk/nuxt-tenancy/compare/v0.5.1...v0.6.0)

### 🚀 Enhancements

- Add test helpers in nuxt-tenancy/test-utils/e2e and /runtime ([334aa8f](https://github.com/tberk/nuxt-tenancy/commit/334aa8f))
- Open any tenant on localhost in nuxt dev with a development override ([#36](https://github.com/tberk/nuxt-tenancy/pull/36))
- Add a Tenancy tab to Nuxt DevTools v4 ([#37](https://github.com/tberk/nuxt-tenancy/pull/37))
- Inspect the current page in the Tenancy tab of Nuxt DevTools ([a8e22be](https://github.com/tberk/nuxt-tenancy/commit/a8e22be))
- List the dev server's requests in the Tenancy tab of Nuxt DevTools ([#40](https://github.com/tberk/nuxt-tenancy/pull/40))
- Switch to another tenant from the Tenancy tab of Nuxt DevTools ([#41](https://github.com/tberk/nuxt-tenancy/pull/41))
- Preserve the trusted proxy scheme in tenantFetch and route caches ([#44](https://github.com/tberk/nuxt-tenancy/pull/44))
- Keep the matching root domain and subdomain on unknown hosts ([e4f86b4](https://github.com/tberk/nuxt-tenancy/commit/e4f86b4))
- Expose rule and page scopes with useTenancyScopes ([eea16a2](https://github.com/tberk/nuxt-tenancy/commit/eea16a2))
- Fetch an explicit host in-process with tenantFetchAs ([68e39ac](https://github.com/tberk/nuxt-tenancy/commit/68e39ac))
- Choose and verify a tenant origin with getTenantUrl ([7685db5](https://github.com/tberk/nuxt-tenancy/commit/7685db5))

### 🩹 Fixes

- Type the tenants option with the tenant data declared in shared/types ([364fce0](https://github.com/tberk/nuxt-tenancy/commit/364fce0))
- Use the resolved host for the apex site URL fallback ([#43](https://github.com/tberk/nuxt-tenancy/pull/43))
- Keep queries out of tenancy 404 messages and error page payloads ([#45](https://github.com/tberk/nuxt-tenancy/pull/45))

### 📖 Documentation

- Add the Nuxt DevTools guide ([#42](https://github.com/tberk/nuxt-tenancy/pull/42))
- Explain lookup invalidation and correct sitemap caching advice ([#46](https://github.com/tberk/nuxt-tenancy/pull/46))
- Choose the initial i18n locale from the tenant ([8eed330](https://github.com/tberk/nuxt-tenancy/commit/8eed330))
- Explain path tenant redirects and shared-origin sessions ([c6d59d8](https://github.com/tberk/nuxt-tenancy/commit/c6d59d8))
- Keep path canonicals, sitemaps and social image URLs consistent ([607cfc9](https://github.com/tberk/nuxt-tenancy/commit/607cfc9))
- Explain request handling changes in the 0.6 upgrade guide ([2095083](https://github.com/tberk/nuxt-tenancy/commit/2095083))

### ✅ Tests

- Move the suite to the public test helpers ([e4329ea](https://github.com/tberk/nuxt-tenancy/commit/e4329ea))
- Check the disabled snapshot in one mounted document across Vite reloads ([a4060e0](https://github.com/tberk/nuxt-tenancy/commit/a4060e0))

### 🤖 CI

- Cache headless Chromium and run the inspector alongside two test shards ([bd7ff3a](https://github.com/tberk/nuxt-tenancy/commit/bd7ff3a))
- Run the DevTools inspector separately in release tests ([c0400aa](https://github.com/tberk/nuxt-tenancy/commit/c0400aa))

### ❤️ Contributors

- Tuğberk Kılıç ([@tberk](https://github.com/tberk))

## v0.5.1

[compare changes](https://github.com/tberk/nuxt-tenancy/compare/v0.5.0...v0.5.1)

### 🚀 Enhancements

- Name the key of a tenant's storage item with tenantStorageKey ([c02cf1d](https://github.com/tberk/nuxt-tenancy/commit/c02cf1d))
- Name the root domain and subdomain of a tenant's host in its resolution ([d16d342](https://github.com/tberk/nuxt-tenancy/commit/d16d342))
- List the configured tenants on the server with getTenants ([9a3d02d](https://github.com/tberk/nuxt-tenancy/commit/9a3d02d))

### 🩹 Fixes

- Name each scope once in the prerender warning ([a8a1c94](https://github.com/tberk/nuxt-tenancy/commit/a8a1c94))

### 📖 Documentation

- Claim Nitro v3 testing instead of Nuxt 5 readiness ([bcc58c0](https://github.com/tberk/nuxt-tenancy/commit/bcc58c0))
- Change the slogan to "One Nuxt app to serve them all." ([073637e](https://github.com/tberk/nuxt-tenancy/commit/073637e))
- Warn that tenantFetch forwards the visitor's credentials ([7e1e1b3](https://github.com/tberk/nuxt-tenancy/commit/7e1e1b3))
- Add the testing guide ([2cce178](https://github.com/tberk/nuxt-tenancy/commit/2cce178))
- Add an Origin check and a handoff between hosts to the authentication recipe ([0496a8b](https://github.com/tberk/nuxt-tenancy/commit/0496a8b))
- Say what runWithTenant scopes, and how to cache with an optional event ([09a71ff](https://github.com/tberk/nuxt-tenancy/commit/09a71ff))

### 🏡 Chore

- Leave Nuxt out of the package description ([fef83ba](https://github.com/tberk/nuxt-tenancy/commit/fef83ba))
- Approve the agent skill of nuxt-site-config ([dc9ca59](https://github.com/tberk/nuxt-tenancy/commit/dc9ca59))

### ✅ Tests

- Cover lookup races, host limits and option validation ([a1d971e](https://github.com/tberk/nuxt-tenancy/commit/a1d971e))
- Cover the credentials tenantFetch forwards ([801669d](https://github.com/tberk/nuxt-tenancy/commit/801669d))
- Cover runWithTenant inside a request and cache entries shared with it ([5c94cc6](https://github.com/tberk/nuxt-tenancy/commit/5c94cc6))

### ❤️ Contributors

- Tuğberk Kılıç ([@tberk](https://github.com/tberk))

## v0.5.0

[compare changes](https://github.com/tberk/nuxt-tenancy/compare/v0.4.0...v0.5.0)

### 🚀 Enhancements

- ⚠️  Require Nuxt 4.7.1 ([03d81d4](https://github.com/tberk/nuxt-tenancy/commit/03d81d4))
- Scope server routes with a tenancy route rule ([297a35f](https://github.com/tberk/nuxt-tenancy/commit/297a35f))
- Scope pages with definePageMeta ([f0d6622](https://github.com/tberk/nuxt-tenancy/commit/f0d6622))
- Hold route rule scopes on pages in the browser ([acbf90a](https://github.com/tberk/nuxt-tenancy/commit/acbf90a))

### 🩹 Fixes

- Answer a route outside its scope like one that does not exist ([de21f3e](https://github.com/tberk/nuxt-tenancy/commit/de21f3e))

### 📖 Documentation

- Describe the commit conventions in the contributing guide ([5f286c5](https://github.com/tberk/nuxt-tenancy/commit/5f286c5))
- Add AGENTS.md for coding agents ([c6cfdbf](https://github.com/tberk/nuxt-tenancy/commit/c6cfdbf))
- Add the route scoping guide ([d39f0cd](https://github.com/tberk/nuxt-tenancy/commit/d39f0cd))
- Cover page scopes in the route scoping guide ([88e2ed6](https://github.com/tberk/nuxt-tenancy/commit/88e2ed6))
- Cover rule scopes on pages and prerendered pages ([f3fc2f4](https://github.com/tberk/nuxt-tenancy/commit/f3fc2f4))
- Add the upgrading page, the security policy and cookie isolation ([af6f149](https://github.com/tberk/nuxt-tenancy/commit/af6f149))
- Say what a scope hides and what it does not ([355b74b](https://github.com/tberk/nuxt-tenancy/commit/355b74b))
- Keep apex pages out of the sitemaps of hosts on neither side ([a0f0936](https://github.com/tberk/nuxt-tenancy/commit/a0f0936))
- Match tenants in the path in the sitemap recipe ([9d9e3a0](https://github.com/tberk/nuxt-tenancy/commit/9d9e3a0))
- Replace the four-square mark with the Peaks logo ([c40c913](https://github.com/tberk/nuxt-tenancy/commit/c40c913))

### 🏡 Chore

- Link the upstream serverFetch typing issue from the tenantFetch workaround ([b99aa5f](https://github.com/tberk/nuxt-tenancy/commit/b99aa5f))
- **playground:** Add pages that show route scoping ([073b60d](https://github.com/tberk/nuxt-tenancy/commit/073b60d))

#### ⚠️ Breaking Changes

- ⚠️  Require Nuxt 4.7.1 ([03d81d4](https://github.com/tberk/nuxt-tenancy/commit/03d81d4))

### ❤️ Contributors

- Tuğberk Kılıç ([@tberk](https://github.com/tberk))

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

- Tuğberk Kılıç ([@tberk](https://github.com/tberk))

## v0.3.0

[compare changes](https://github.com/tberk/nuxt-tenancy/compare/v0.2.0...v0.3.0)

### 🚀 Enhancements

- Add the path resolver for tenants in the first path segment ([085bbce](https://github.com/tberk/nuxt-tenancy/commit/085bbce))

### 📖 Documentation

- Add a guide to tenants in the path ([72a2b4d](https://github.com/tberk/nuxt-tenancy/commit/72a2b4d))

### ✅ Tests

- Cover the path resolver with @nuxtjs/i18n ([9591a35](https://github.com/tberk/nuxt-tenancy/commit/9591a35))

### ❤️ Contributors

- Tuğberk Kılıç ([@tberk](https://github.com/tberk))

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

- Tuğberk Kılıç ([@tberk](https://github.com/tberk))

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

- Tuğberk Kılıç ([@tberk](https://github.com/tberk))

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
