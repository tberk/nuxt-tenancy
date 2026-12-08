# nuxt-tenancy

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![License][license-src]][license-href]
[![Nuxt][nuxt-src]][nuxt-href]

Request-level multi-tenancy for Nuxt 4.6+ and Nuxt 5: resolve a tenant once per request and use it on the server, in the app, in routing, in caching and in API calls.

> [!NOTE]
> Before 1.0, a minor release may change the API. Breaking changes are listed in the [release notes](https://github.com/tberk/nuxt-tenancy/releases).

## Features

- **Pluggable tenant resolution**: custom-domain map, subdomain, opt-in header and your own lookup (a database or API), after host normalisation
- **Unified tenant context**: `getTenant(event)` and `requireTenant(event)` on the server, `useTenant()` and `useRequiredTenant()` in the app, with server-only tenant data kept out of the page
- **Host validation**: three outcomes per request (tenant, apex, unknown) with excluded paths such as health checks
- **Cache safety**: route caches varied by host so one tenant's page is never served to another
- **Internal calls and theming**: `tenantFetch(event, path)` keeps the tenant on in-process API calls, and a `useHead` recipe applies per-tenant CSS variables
- **Nuxt 5 ready**: server code imports only from `nuxt/server`, and CI runs on Nitro v2 and Nitro v3

Data isolation, authentication and hosting stay in your app, and the [recipes](#recipes) show how to build them on the tenant. Billing and tenant onboarding are out of scope.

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
| `resolvers` | `['customDomain', 'subdomain']`, or with a [`server/tenancy.ts`](#lookup-resolver) see there | Resolvers to try, in order. The first match wins. |
| `customDomains` | `{}` | Hosts mapped to tenant ids. Map a root domain here to make its apex a tenant. |
| `tenants` | not set | Known tenants, as ids or as objects with [tenant data](#tenant-data). When set, the `subdomain` resolver accepts only these. |
| `tenantHeader` | `'x-tenant-id'` | The request header the [`header` resolver](#behind-a-proxy) reads the tenant id from. |
| `trustForwardedHost` | `false` | Take the host from `X-Forwarded-Host`. Enable it only [behind a proxy](#behind-a-proxy) that sets the header. |
| `ignorePaths` | `[]` | Paths that skip tenant resolution, such as health checks. Each entry also covers the paths below it. |
| `unknownHost` | `'404'` | `'404'` answers an unknown host with a 404 before any route runs. `'continue'` lets it through with no tenant. |
| `cache.varyByHost` | `true` | Gives each host its own entry in route caches. See [Caching](#caching). |

The options other than `cache` are also exposed as private runtime config, so one build can serve different domains per deployment, for example `NUXT_TENANCY_ROOT_DOMAINS='["staging.example.com"]'`. Overrides are validated when the server handles its first request, and an invalid one fails every request with a 500 rather than resolving the wrong tenant. That includes an override that makes the tenant depend on a header that [cached routes](#caching) were not built to vary by, such as `NUXT_TENANCY_TRUST_FORWARDED_HOST=true` on a build without `trustForwardedHost`.

In development, the root domains, their subdomains and the custom domains are added to Vite's `server.allowedHosts`, so the dev server answers them. Hosts that only your [lookup resolver](#lookup-resolver) knows need adding yourself, for example `vite: { server: { allowedHosts: ['.example.net'] } }`.

### How a host resolves

Hosts are normalised first: lowercased, with the port and a trailing dot removed. A malformed host, such as one with a path, userinfo, an empty label or non-ASCII characters, is unknown. Then each request ends in one of three states:

- **tenant**: a resolver matched. `customDomain` looks the host up in `customDomains`. `subdomain` takes a single label directly under a root domain, so `acme.example.com` is the tenant `acme`, while `eu.acme.example.com` matches nothing. `header` reads the tenant id from a request header, and `lookup` asks your own [resolver](#lookup-resolver).
- **apex**: the host is a root domain and no resolver matched it.
- **unknown**: anything else.

Without a `tenants` list, every single-label subdomain is a tenant, `www` included. Set `tenants`, or map `www.example.com` in `customDomains`, if that matters for your app.

### Lookup resolver

Tenants that live in a database or behind an API are looked up by a resolver in `server/tenancy.ts`. The module finds the file in the server directory of the app or of a layer, and runs it after the built-in resolvers, so a host that `customDomains` or `subdomain` already knows never reaches it:

```ts
// server/tenancy.ts
export default defineTenantResolver(async (host, event, { subdomain }) => {
  // `acme.example.com` is looked up by its slug, any other host as a custom domain.
  const row = subdomain
    ? await db.tenants.findBySlug(subdomain)
    : await db.tenants.findByDomain(host)
  // A tenant id, a tenant with data, or null when the host has no tenant.
  return row && { id: row.slug, public: { name: row.name }, plan: row.plan }
})
```

The resolver gets the normalised host, the request event and where the host sits under `rootDomains`: `rootDomain`, and `subdomain`, the single label directly under it, such as `acme` for `acme.example.com`. `subdomain` is `null` on a root domain, for deeper hosts such as `eu.acme.example.com` and for hosts outside the root domains. The resolver returns a tenant id, which takes its data from `tenants` when listed there, a tenant object with `public` and server-only fields like those in `tenants`, or `null`. `defineTenantResolver` is auto-imported in server code.

With a resolver file, the default `resolvers` depend on the `tenants` option:

- **With a `tenants` list**: `['customDomain', 'subdomain', 'lookup']`. The `subdomain` resolver answers for listed tenants, and the lookup resolver for the rest.
- **Without one**: `['customDomain', 'lookup']`. The `subdomain` resolver would take every subdomain as a tenant, so subdomains go to the lookup resolver, which can check them against the database. Listing `subdomain` before `lookup` without a `tenants` list warns at build time.

To run the resolver at another point in the chain, list `'lookup'` in `resolvers`, for example `['lookup', 'customDomain']`. The resolver is also called for a root domain, so it can make the apex a tenant; return `null` there for the apex.

Global middleware runs on every request, cache hits included, so answers are kept in memory per server instance:

- **Bounded**: at most `maxEntries` hosts, the one used longest ago dropped first, so a flood of random hosts cannot grow the cache.
- **Shorter for unknown hosts**: a host without a tenant is kept for `unknownMaxAge`, so a tenant you add is found soon.
- **One call per host**: concurrent requests for a host share one call to the resolver, made with the first request's event.
- **No errors kept**: when the resolver throws, the request fails with a 500 and the next request calls it again.

```ts
export default defineTenantResolver({
  resolve: host => lookUpTenant(host),
  cache: {
    maxEntries: 1000, // default
    maxAge: 60, // seconds, default
    unknownMaxAge: 10, // seconds, default
  },
})
```

Set `cache: false` to call the resolver on every request. The answer for a host is shared by every request to it, so it must depend on the host alone, not on cookies or other headers. A cache shared by several server instances, such as Redis, is up to the resolver itself. Creating or deleting `server/tenancy.ts` restarts the dev server.

### Behind a proxy

Behind a reverse proxy or CDN, the `Host` header carries the upstream address and the tenant's host arrives in `X-Forwarded-Host`. Clients can send that header too, so the module ignores it unless you turn on `trustForwardedHost`:

```ts
export default defineNuxtConfig({
  tenancy: {
    rootDomains: ['example.com'],
    trustForwardedHost: true,
  },
})
```

Enable it only when every request passes through a proxy that sets or overwrites `X-Forwarded-Host`. When the header lists several hosts, the module takes the last one, which the nearest proxy added; earlier entries may come from the client. Without the header, the `Host` header is used.

A proxy that already knows the tenant can pass its id in a header instead. The `header` resolver reads it from `tenantHeader`, `x-tenant-id` by default. It is off until you list it in `resolvers`:

```ts
export default defineNuxtConfig({
  tenancy: {
    resolvers: ['header', 'customDomain', 'subdomain'],
    tenantHeader: 'x-tenant-id',
    tenants: ['acme', 'globex'],
  },
})
```

The same warning applies: any client can send the header, so turn the resolver on only behind a proxy that overwrites it. With a `tenants` list, only listed ids are accepted. An id may contain letters, digits, `_`, `-` and `.`, and the host must still be well formed.

For nginx and Caddy configurations, see [Running behind a proxy](#running-behind-a-proxy).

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
| `tenantFetch(event, path, init?)` | A `Response` from a route of this app, called in-process as the same tenant. See [Internal calls](#internal-calls). |

The same values are on `event.context.tenant` and `event.context.tenancy`. Tenants are shared by all requests and frozen, so copy one before changing it.

### Internal calls

A server route that calls another route of the app needs the called route to see the same tenant. `serverFetch(event, path)` from `nuxt/server`, the in-process fetch that Nuxt 5 uses in place of `$fetch` on the server, forwards only the `cookie` and `authorization` headers. Without the request's host, the called route sees no tenant: Nitro v2 calls it as `localhost`, and Nitro v3 sends no host, which is an unknown host. `tenantFetch` takes the same arguments and also passes on the headers the tenant was resolved from:

```ts
// server/api/dashboard.ts
export default defineEventHandler(async (event) => {
  const res = await tenantFetch(event, '/api/projects') // runs as the caller's tenant
  return { projects: await res.json() }
})
```

- **Same tenant**: it sends the request's `Host`, plus `X-Forwarded-Host` when `trustForwardedHost` is on and the tenant header when the `header` resolver is on. The called route resolves them as usual, so the lookup resolver answers from its cache. Tenant headers set in `init.headers` are replaced, so a call cannot switch tenants.
- **Like `serverFetch` otherwise**: paths are relative to the app base URL and typed like `$fetch`, `forwardHeaders` still controls cookies and other headers, and the result is a `Response`.
- **This app only**: an absolute URL throws, so tenant headers never reach another server. Call external APIs with `$fetch`, and pass the tenant id yourself where they need it.

In the app, `useFetch` and `useRequestFetch` already call API routes with the page's headers during server rendering, `Host` included, so a route called while a page renders sees the page's tenant without `tenantFetch`.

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
| `useRequiredTenant()` | The public tenant, not a ref, for tenant-only pages. Throws a fatal 404, which shows the error page, when there is none. Call it where composables work: in `<script setup>`, a plugin or route middleware. |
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

Declare the fields to type them everywhere. Put the declaration in `shared/types/`, which the app, the server and shared code all type-check; a `.d.ts` file at the root of the project is not seen by server code:

```ts
// shared/types/tenancy.d.ts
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

### Theming

Per-tenant styling needs no extra API: keep the values in the tenant's public data and set them on `<html>` with `useHead`, which works the same on the server and in the browser:

```ts
// nuxt.config.ts
tenancy: {
  tenants: [
    { id: 'acme', public: { name: 'Acme Corp', color: '#e11d48' } },
    { id: 'globex', public: { name: 'Globex', color: '#2563eb' } },
  ],
}
```

```vue
<!-- app.vue -->
<script setup lang="ts">
const tenant = useTenant()

useHead({
  htmlAttrs: {
    'data-tenant': () => tenant.value?.id,
    'style': () => tenant.value ? { '--brand': tenant.value.public.color } : undefined,
  },
})
</script>
```

The server renders `<html data-tenant="acme" style="--brand:#e11d48">`, so the first paint already has the tenant's look and nothing changes on hydration. Use the variable anywhere in your CSS, such as `color: var(--brand)`, and the attribute for rules that differ by tenant, such as `[data-tenant="acme"] .logo { … }`. The getter functions keep both reactive, so on pages where the tenant arrives after hydration, such as prerendered ones, the theme applies once it does.

Values go into a `style` attribute, which is escaped as HTML but not checked as CSS. When tenants can set their own values, such as from a database, accept only what you expect, for example a hex color, before putting them in `public`.

Theme values belong in tenant data or `useState`, not in app config: `updateAppConfig()` on the server does not reach the browser.

### Pages without server rendering

Some pages carry no tenant from the server, and the app resolves it in the browser with a request to `/__tenancy`, an endpoint the module adds:

- **`ssr: false`**, for the whole app or as a route rule: the app waits for the tenant before it renders, so `useTenant()` and `useRequiredTenant()` have it from the start.
- **Prerendered pages**: one HTML file is served to every host, so the server renders them with no tenant. `useTenant()` is `null` while the page hydrates, which keeps the first render identical to the server's, and then updates. Render tenant data on these pages only where a late update is fine, and do not call `useRequiredTenant()` in them: it fails the prerender with a 404.
- **Ignored paths**: rendered without a tenant and resolved in the browser, like prerendered pages.

Static hosting without a server, such as `nuxt generate`, has no `/__tenancy` endpoint, so the tenant stays `null` there.

## Caching

Routes cached with the `swr` or `cache` route rules keep one cache entry per host, so one tenant's page, `_payload.json` or API response is never served to another. The module adds `host` to `cache.varies` of every such rule at build time, along with `x-forwarded-host` when `trustForwardedHost` is on and the tenant header when the `header` resolver is on:

```ts
export default defineNuxtConfig({
  routeRules: {
    '/blog/**': { swr: 600 }, // built as { swr: 600, cache: { varies: ['host'] } }
  },
})
```

Cached responses carry `Vary` with the same headers, so caches in front of the app, such as a CDN, also know that the response depends on them. Error responses, such as the 404 for an unknown host or from `requireTenant(event)`, are never cached.

This matters most on Nitro v2, the default on Nuxt 4, which keys route caches by path alone and renders a cached route without the request's `Host` header. Nitro v3 already keys by host, so there the rule only adds the `Vary` header. Nitro keys each spelling of a host, such as one with a port, as a separate entry.

Some caches are outside what the module can change:

- **Your own cached handlers and functions.** `defineCachedEventHandler` needs `varies: ['host']` on Nitro v2. `defineCachedFunction` keys by its arguments only, so pass the tenant id as an argument or use it in `getKey`.
- **`isr` route rules.** The hosting platform keeps that cache outside Nitro, so the build warns about each `isr` rule. Check that your platform keeps one cache per host, or use `swr` instead.
- **Unknown hosts in `continue` mode.** They render with no tenant and are cached like any other host.
- **Options changed by environment variables.** The headers added to `varies` come from the options at build time. When route rules cache, setting `NUXT_TENANCY_TRUST_FORWARDED_HOST` or adding the `header` resolver only at runtime would let one tenant's cached page reach the others, so the server fails every request with a 500 instead. Set them in `nuxt.config` when you cache routes.

Set `cache: { varyByHost: false }` to leave route rules unchanged, for example when every cached route is the same for all tenants.

## Recipes

The module tells you who the tenant is. Keeping each tenant's data, users and domains apart is up to your app, and these recipes show how to build that on the tenant.

### Data isolation

Take the tenant id from `requireTenant(event)` in every route that reads or writes tenant data, never from the request body, a query parameter or a route parameter, which the client controls. Then keep the database scoped to it in one of three ways.

**A `tenant_id` column on shared tables.** The simplest setup: every query filters by the tenant id. Put the filter in one helper so that no route can forget it:

```ts
// server/utils/projects.ts
import type { RequestEvent } from 'nuxt/server'

export function listProjects(event: RequestEvent) {
  const tenant = requireTenant(event)
  return db.select().from(projects).where(eq(projects.tenantId, tenant.id))
}
```

**Row-level security in PostgreSQL.** The database enforces the filter, so a query that forgets it returns nothing instead of another tenant's rows. Each table gets a policy that compares its column with a setting:

```sql
alter table projects enable row level security;

create policy tenant_isolation on projects
  using (tenant_id = current_setting('app.tenant_id'));
```

The app sets the setting at the start of each transaction. `set_config(..., true)` scopes it to the transaction, so a pooled connection does not carry it over to the next request:

```ts
// server/utils/db.ts
import type { RequestEvent } from 'nuxt/server'

export function withTenant<T>(event: RequestEvent, run: (tx: Transaction) => Promise<T>) {
  const tenant = requireTenant(event)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenant.id}, true)`)
    return run(tx)
  })
}
```

Policies do not apply to the owner of a table or to superusers, so connect as a role that owns no tables, or add `alter table projects force row level security`.

**A database per tenant.** Keep each tenant's connection details in its server-only data, from the `tenants` option or your [lookup resolver](#lookup-resolver), and open one pool per tenant:

```ts
// server/utils/db.ts
import type { RequestEvent } from 'nuxt/server'

const pools = new Map<string, Pool>()

export function tenantDb(event: RequestEvent) {
  const tenant = requireTenant(event)
  let pool = pools.get(tenant.id)
  if (!pool) {
    pool = new Pool({ connectionString: tenant.databaseUrl })
    pools.set(tenant.id, pool)
  }
  return pool
}
```

Declare `databaseUrl` in `TenantData`, not `TenantPublicData`: fields under `public` reach the browser.

Whichever you choose, the tenant id also belongs in every other key that holds tenant data:

- **Caches and storage**: put it in the key, as in `defineCachedFunction` with the id as an argument or `` useStorage('cache').getItem(`${tenant.id}:settings`) ``. See [Caching](#caching) for cached routes.
- **Files**: prefix object storage paths with it, such as `tenants/acme/uploads/…`.
- **Background jobs and tasks**: they run outside a request, so there is no tenant to resolve. Pass the tenant id with the job and scope the work to it as the route would.

### Authentication

Sessions need two things to stay with one tenant: a cookie that only the tenant's host receives, and a check that the session belongs to the tenant of the request.

**Keep the session cookie host-only.** A cookie set without a `Domain` attribute is sent back only to the host that set it, so a session on `acme.example.com` never reaches `globex.example.com`. Session libraries set host-only cookies by default. Do not set the cookie domain to a root domain such as `.example.com`: that shares one session cookie with every tenant.

**Record the tenant in the session and check it.** A host-only cookie is not enough when tenants share a host, as with the [`header` resolver](#behind-a-proxy), and the check also covers a session copied to another host. With [nuxt-auth-utils](https://github.com/atinux/nuxt-auth-utils), store the tenant id when the user signs in:

```ts
// server/api/login.post.ts
export default defineEventHandler(async (event) => {
  const tenant = requireTenant(event)
  const { email, password } = await readBody(event)
  // Users belong to a tenant, so look them up within it.
  const user = await findUser(tenant.id, email)
  if (!user || !(await verifyPassword(user.passwordHash, password)))
    throw createError({ status: 401, statusText: 'Invalid credentials' })
  await setUserSession(event, { user: { id: user.id, name: user.name }, tenantId: tenant.id })
  return { ok: true }
})
```

and check it wherever a route needs the user:

```ts
// server/utils/auth.ts
import type { RequestEvent } from 'nuxt/server'

export async function requireTenantUser(event: RequestEvent) {
  const tenant = requireTenant(event)
  const session = await requireUserSession(event)
  if (session.tenantId !== tenant.id)
    throw createError({ status: 403, statusText: 'Wrong tenant' })
  return session.user
}
```

```ts
// shared/types/auth.d.ts
declare module '#auth-utils' {
  interface UserSession {
    tenantId: string
  }
}

export {}
```

A few more points:

- **Cached routes**: route caches vary by host, not by cookie, so never cache a page or API response that depends on the signed-in user.
- **OAuth and other redirects**: a provider only redirects to callback URLs registered with it. With subdomains, a few callbacks may be enough. With many custom domains, sign in on one host you own, such as `auth.example.com`, and send the user back to the tenant's host with a short-lived, single-use code that the tenant's host exchanges for its own session.
- **Users in several tenants**: keep the user once and a membership per tenant, and check the membership for `tenant.id` instead of a `tenantId` on the session.

### Running behind a proxy

When a reverse proxy passes the original `Host` header on, the app needs no proxy setting at all. When it sends its own `Host`, it must set `X-Forwarded-Host` and the app must turn on `trustForwardedHost`. To see which host the app gets, open `/__tenancy` on a tenant's domain: it shows the normalised `host` and how it resolved.

**nginx** sends the upstream address as `Host` unless told otherwise. Pass the original host on:

```nginx
server {
  listen 443 ssl;
  server_name example.com *.example.com;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
  }
}
```

If the upstream needs its own `Host`, overwrite `X-Forwarded-Host` instead, so a client cannot send its own, and turn on `trustForwardedHost`:

```nginx
    proxy_set_header X-Forwarded-Host $host;
```

**Caddy** passes `Host` on by default, so `reverse_proxy` works as it is. Caddy can also get certificates for tenants' custom domains as they first arrive, with on-demand TLS. Let it ask the app whether a domain belongs to a tenant before it requests a certificate, so that anyone pointing a domain at your server cannot make it request certificates:

```caddy
{
  on_demand_tls {
    ask http://127.0.0.1:3000/internal/domain-check
  }
}

https:// {
  tls {
    on_demand
  }
  respond /internal/* 404
  reverse_proxy 127.0.0.1:3000
}
```

```ts
// server/routes/internal/domain-check.get.ts
export default defineEventHandler(async (event) => {
  const { domain } = getQuery(event)
  if (typeof domain !== 'string' || !(await db.tenants.findByDomain(domain)))
    throw createError({ status: 404 })
  return 'ok'
})
```

Caddy calls the app directly, with `127.0.0.1` as the host, which is not a tenant, so add `/internal` to `ignorePaths`. The `respond` line keeps the path out of reach of the public, who could otherwise ask which domains are tenants.

**Hosting platforms and CDNs** each forward the host in their own way. Check `/__tenancy` on a deployed tenant domain before turning on `trustForwardedHost`, and turn it on only when the platform overwrites `X-Forwarded-Host` on every request.

### With @nuxtjs/i18n

nuxt-tenancy and [@nuxtjs/i18n](https://i18n.nuxtjs.org) each read the request themselves and do not depend on each other. The tenant is resolved in server middleware before the page renders, and i18n picks the locale while it renders.

**Locales in the path**, with the `prefix`, `prefix_except_default` or `prefix_and_default` strategy, need nothing extra: `acme.example.com/de` is the tenant `acme` in German, and cached routes such as `/de` get one entry per host like any other route.

**Locales by domain**, with `differentDomains` or `multiDomainLocales`, use the host for both the tenant and the locale. Every domain that i18n serves must then also resolve to a tenant, or be a root domain for the apex, or the module answers it as an unknown host:

```ts
export default defineNuxtConfig({
  modules: ['nuxt-tenancy', '@nuxtjs/i18n'],
  tenancy: {
    customDomains: { 'acme.com': 'acme', 'acme.de': 'acme' },
  },
  i18n: {
    differentDomains: true,
    defaultLocale: 'en',
    locales: [
      { code: 'en', domain: 'acme.com' },
      { code: 'de', domain: 'acme.de' },
    ],
  },
})
```

Here `acme.com` and `acme.de` are both the tenant `acme`, in English and in German, and each keeps its own entry in route caches. A tenant domain that i18n does not list, such as `globex.com` mapped in `customDomains`, gets the `defaultLocale`.

The i18n domains are set per locale, for the whole app, so this suits an app with one or a few tenants on their own domains. For many tenants, keep the locale in the path. Behind a proxy, check that both modules see the tenant's host: `trustForwardedHost` applies only to nuxt-tenancy, so pass the original `Host` on as shown in [Running behind a proxy](#running-behind-a-proxy).

## Types

Types are not auto-imported. Import them from `#tenancy` in the app and in server code, or from `nuxt-tenancy` in other files such as `nuxt.config.ts`:

```ts
import type { Tenancy, Tenant } from '#tenancy'
```

| Type | What it describes |
| --- | --- |
| `Tenant` | A tenant as server code sees it, from `getTenant(event)`: `id`, `public` and the server-only fields of `TenantData`. |
| `PublicTenant` | The part of a tenant that reaches the browser, from `useTenant()`: `id` and `public`. |
| `TenantPublicData` | The fields under `public`. Empty until you [augment it](#tenant-data). |
| `TenantData` | The server-only fields of a tenant. Empty until you augment it. |
| `TenantDefinition` | A tenant in the `tenants` option: an id, or `{ id, public?, ...TenantData }`. |
| `Tenancy` | How the host resolved, from `getTenancy(event)` and `useTenancy()`. Its `state` is `'tenant'`, with `tenantId` and `resolver`, `'apex'`, with `rootDomain`, or `'unknown'`, with a `reason`: `'malformed-host'` or `'no-match'`. Each carries the normalised `host`, which is `null` for a malformed host. |
| `TenantResolverName` | A name in the `resolvers` option: `'customDomain'`, `'subdomain'`, `'header'` or `'lookup'`. |
| `UnknownHostMode` | A value of the `unknownHost` option: `'404'` or `'continue'`. |
| `TenantResolverDefinition` | What `defineTenantResolver()` takes and returns: `{ resolve, cache? }`. |
| `HostMatch` | Where a host sits under `rootDomains`, the third argument of the lookup resolver: `rootDomain` and `subdomain`, each `null` when there is none. |
| `TenantLookupResult` | What the lookup resolver returns: a `TenantDefinition`, `null` or `undefined`. |
| `TenantResolverCacheOptions` | The `cache` option of the lookup resolver: `maxEntries`, `maxAge` and `unknownMaxAge`. |
| `ModuleOptions`, `TenancyCacheOptions` | The module options and their `cache` part. |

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

The playground has two tenants from `nuxt.config.ts`, served at `http://acme.localhost:3000` and `http://globex.localhost:3000`, a third from its `server/tenancy.ts` at `http://hooli.localhost:3000`, and `http://localhost:3000` as the apex. Browsers resolve `*.localhost` to the loopback address, so no hosts-file edits are needed.

### Testing on Nitro v3

Nuxt 4 builds with Nitro v2 by default. To build and test with Nitro v3, the way the second CI leg does, add the `nitro` package without committing the change:

```bash
pnpm add -D -w nitro@latest
NITRO_MAJOR=3 pnpm test
```

### Releasing

Releases are cut from an up-to-date `main` with:

```bash
pnpm release
```

It lints, tests and builds, then [changelogen](https://github.com/unjs/changelogen) picks the version from the conventional commits since the last tag, adds them to `CHANGELOG.md`, commits `chore(release): vX.Y.Z`, tags it and pushes. Before 1.0, a breaking change bumps the minor version and a feature or fix the patch version.

The tag starts the release workflow, which tests and builds again, stages the package on npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers), so no npm token is stored and the package carries provenance, and creates the GitHub release from the changelog. A staged version goes live only when a maintainer approves it on npmjs.com, under the package's Staged Packages tab, with two-factor authentication.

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
