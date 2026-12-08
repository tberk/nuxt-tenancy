# Changelog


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
