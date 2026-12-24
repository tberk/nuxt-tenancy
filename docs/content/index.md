---
seo:
  title: Multi-tenancy for Nuxt
  description: Resolve a tenant once per request and use it on the server, in the app, in routing, in caching and in API calls. Tested on Nuxt 4.7.1 with Nitro v2 and v3.
---

::landing-hero
#release
[0.7 is out for Nuxt 4 :icon{name="i-lucide-arrow-right"}](https://github.com/tberk/nuxt-tenancy/releases/tag/v0.7.0)

#title
One Nuxt app. Multiple domains.

#description
Resolve a tenant once per request, from a subdomain, a custom domain or your own database, and use it on the server, in the app, in routing, in caching and in API calls.

#links
  :::landing-button
  ---
  to: /getting-started/installation
  trailing-icon: i-lucide-arrow-right
  ---
  Get started
  :::

  :::landing-button
  ---
  color: ghost
  icon: i-simple-icons-github
  to: https://github.com/tberk/nuxt-tenancy
  ---
  Star on GitHub
  :::
::

::landing-steps
---
steps:
  - title: Set your domains
    description: List subdomains and custom domains, or look them up in your database.
    results:
      - request: acme.example.com
        response: tenant 'acme'
      - request: globex.io
        response: tenant 'globex'
  - title: Read it on the server
    description: Unknown hosts get a 404 by default, before your handlers run.
    results:
      - request: acme.example.com/api/tenant
        response: '{"id":"acme"}'
      - request: unknown.test/api/tenant
        response: '404'
  - title: Use it in the app
    description: Only the ID and public fields reach useTenant().
    results:
      - request: acme.example.com
        response: Hello, acme
      - request: example.com
        response: Welcome
---
#title
Set your domains. Read the tenant.

#step-1
```ts [nuxt.config.ts]
export default defineNuxtConfig({
  modules: ['nuxt-tenancy'],
  tenancy: {
    rootDomains: ['example.com'],
    tenants: [
      'acme',
      { id: 'globex', addresses: [{ domain: 'globex.io' }] },
    ],
  },
})
```

#step-2
```ts [server/api/tenant.get.ts]
export default defineEventHandler((event) => {
  // 404 without a tenant
  const tenant = requireTenant(event)

  return { id: tenant.id }
})
```

#step-3
```vue [app/app.vue]
<script setup lang="ts">
const tenant = useTenant()
</script>

<template>
  <h1>{{ tenant ? `Hello, ${tenant.id}` : 'Welcome' }}</h1>
</template>
```
::

::landing-features
#title
Built for multi-tenant apps

#description
Nuxt Tenancy identifies the tenant. Your server checks membership and permissions and scopes every query to the tenant ID.

#cards
  :::landing-card{picture="cache" to="/guide/caching"}
  #title
  Cache safety

  #description
  Cache public responses by owner and host on both builders. Numeric `swr` requires Nitro v2.
  :::

  :::landing-card{picture="routes" to="/guide/route-scoping"}
  #title
  Route scoping

  #description
  Serve a page or a server route only to tenants or only on the apex. The other side gets a 404.
  :::

  :::landing-card{picture="data" to="/guide/tenant-data"}
  #title
  Server-only tenant data

  #description
  Fields under public reach the browser. Keep server-only data such as a database URL under private.
  :::

  :::landing-card{picture="devtools" to="/guide/devtools"}
  #title
  Nuxt DevTools tab

  #description
  See how the page and each recent request resolved, which scope let them through, and switch tenant in one click.
  :::

#links
  :::landing-link{to="/guide/resolving-tenants"}
  #title
  Host-based resolution

  #description
  Declare tenant addresses or look up a validated host in your database.
  :::

  :::landing-link{to="/guide/server"}
  #title
  One tenant everywhere

  #description
  Resolved once on the server and hydrated in the browser.
  :::

  :::landing-link{to="/guide/tenant-context"}
  #title
  Tenant lifecycle

  #description
  Hooks set up services per tenant, and runWithTenant() covers tasks and queue workers.
  :::

  :::landing-link{to="/guide/internal-calls"}
  #title
  Tenant-aware fetch

  #description
  tenantFetch(event, path) reuses the current snapshot for an API GET.
  :::

  :::landing-link{to="/guide/site-config"}
  #title
  Nuxt SEO per tenant

  #description
  Canonical URLs, public metadata and indexing opt-outs for each tenant.
  :::

  :::landing-link{to="/guide/local-development"}
  #title
  Any tenant on localhost

  #description
  Open a custom domain or a looked-up tenant with no hosts-file edits.
  :::

  :::landing-link{to="/guide/testing"}
  #title
  Test helpers

  #description
  Request your app under a tenant's host, or use mockTenant() in components.
  :::

  :::landing-link{to="/getting-started/introduction#requirements"}
  #title
  Tested with both builders

  #description
  CI tests Nuxt 4.7.1 with Nitro 2.14.0 and 3.0.261211-rc.
  :::
::

::landing-example
---
to: https://leaking.fyi
image: /example-app.webp
alt: "leaking.fyi: four ports on one sea, each under its own host: Coral, Kelp, Reef and Gull."
---
#title
See two tenants live

#description
leaking.fyi is a trading game built with Nuxt Tenancy. Each port is a tenant with its own market, ledger and cache. Open [Coral](https://coral.leaking.fyi) and [Gull](https://gull.leaking.fyi) to compare two of them.

#links
  :::landing-button
  ---
  color: ink
  to: https://leaking.fyi
  trailing-icon: i-lucide-arrow-up-right
  ---
  Open leaking.fyi
  :::

[Code tour](https://leaking.fyi/how-it-works) [Leak report](https://leaking.fyi/leaks) [Source](https://github.com/tberk/leaking.fyi)

#default
  :::landing-install{command="npm install nuxt-tenancy"}
    ::::landing-button
    ---
    to: /getting-started/installation
    trailing-icon: i-lucide-arrow-right
    ---
    Get started
    ::::
  :::
::
