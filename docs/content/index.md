---
seo:
  title: Multi-tenancy for Nuxt
  description: Resolve a tenant once per request and use it on the server, in the app, in routing, in caching and in API calls. Tested on Nuxt 4.7.1 with Nitro v2 and v3.
---

::u-page-hero
---
orientation: horizontal
---
#top
  :::landing-grid
  :::

#headline
  :::u-button
  ---
  size: sm
  to: https://github.com/tberk/nuxt-tenancy/releases/tag/v0.7.0
  variant: outline
  trailing-icon: i-lucide-arrow-right
  ---
  0.7 is out for Nuxt 4
  :::

#title
One Nuxt app. [Multiple domains.]{.text-primary}

#description
Resolve a tenant once per request, from a subdomain, a custom domain or your own database, and use it on the server, in the app, in routing, in caching and in API calls.

#links
  :::u-button
  ---
  size: xl
  to: /getting-started/installation
  trailing-icon: i-lucide-arrow-right
  ---
  Get started
  :::

  :::u-button
  ---
  color: neutral
  icon: i-simple-icons-github
  size: xl
  to: https://github.com/tberk/nuxt-tenancy
  variant: outline
  ---
  Star on GitHub
  :::

#default
  :::tenancy-demo
  :::
::

::u-page-section
---
orientation: horizontal
---
#headline
How it works

#title
Set your domains. Read the tenant.

#description
On dynamic requests, server middleware matches the host before your handlers run. Server code reads it with `getTenant(event)`, and the app gets the public part through `useTenant()`, hydrated from the server render.

#features
  :::u-page-feature
  ---
  icon: i-lucide-globe
  ---
  #title
  Subdomains, custom domains or your database
  :::

  :::u-page-feature
  ---
  icon: i-lucide-shield-check
  ---
  #title
  Unknown hosts get a 404 by default
  :::

  :::u-page-feature
  ---
  icon: i-lucide-eye-off
  ---
  #title
  Only the ID and public fields reach useTenant()
  :::

#default
  :::code-group
  ```ts [nuxt.config.ts]
  export default defineNuxtConfig({
    modules: ['nuxt-tenancy'],
    tenancy: {
      rootDomains: ['example.com'],
      tenants: ['acme', { id: 'globex', addresses: [{ domain: 'globex.io' }, { subdomain: 'globex' }] }],
    },
  })
  ```

  ```ts [server/api/tenant.get.ts]
  export default defineEventHandler((event) => {
    const tenant = requireTenant(event) // 404 without a tenant
    return { id: tenant.id }
  })
  ```

  ```vue [app/app.vue]
  <script setup lang="ts">
  const tenant = useTenant()
  </script>

  <template>
    <h1>{{ tenant ? `Hello, ${tenant.id}` : 'Welcome' }}</h1>
  </template>
  ```
  :::
::

::u-page-section
---
orientation: horizontal
reverse: true
---
#headline
Example app

#title
See two tenants live

#description
leaking.fyi is a trading game built with Nuxt Tenancy. Each port is a tenant with its own market, ledger and cache. Open [Coral](https://coral.leaking.fyi) and [Gull](https://gull.leaking.fyi) to compare two of them.

#features
  :::u-page-feature
  ---
  icon: i-lucide-map
  to: https://leaking.fyi/how-it-works
  ---
  #title
  Follow the code tour

  #description
  Try each feature on the live site, then open its source file.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-shield-check
  to: https://leaking.fyi/leaks
  ---
  #title
  Read the leak report

  #description
  Compare plain Nuxt and Nuxt Tenancy caching the same page, and see live isolation checks.
  :::

#links
  :::u-button
  ---
  color: neutral
  to: https://leaking.fyi
  trailing-icon: i-lucide-arrow-up-right
  ---
  Open leaking.fyi
  :::

  :::u-button
  ---
  color: neutral
  icon: i-simple-icons-github
  to: https://github.com/tberk/leaking.fyi
  variant: outline
  ---
  View the source
  :::

#default
![Four ports on one sea, each under its own leaking.fyi host: Coral, Kelp, Reef and Gull. The caption reads: One app. Many ports. An example app for Nuxt Tenancy.](/example-app.webp){:zoom="false" width="1200" height="600"}
::

::u-page-section
#title
Built for multi-tenant apps

#description
Nuxt Tenancy identifies the tenant. Your server checks membership and permissions and scopes every query to the tenant ID.

#features
  :::u-page-feature
  ---
  icon: i-lucide-route
  to: /guide/resolving-tenants
  ---
  #title
  Host-based resolution

  #description
  Declare tenant addresses or look up a validated host in your database.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-layers
  to: /guide/server
  ---
  #title
  One tenant everywhere

  #description
  `getTenant(event)` on the server, `useTenant()` in the app. The tenant is resolved once on the server and hydrated in the browser.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-lock
  to: /guide/tenant-data
  ---
  #title
  Server-only tenant data

  #description
  Fields under `public` reach the browser. Keep server-only data such as a database URL under `private`.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-signpost
  to: /guide/route-scoping
  ---
  #title
  Route scoping

  #description
  `definePageMeta({ tenancy })` and a `tenancy` route rule serve a page or a server route only to tenants or only on the apex. The other side gets a 404.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-workflow
  to: /guide/tenant-context
  ---
  #title
  Tenant lifecycle

  #description
  `tenancy:resolved` hooks set up services per tenant, and `runWithTenant()` gives tasks and queue workers a tenant outside a request.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-database-zap
  to: /guide/caching
  ---
  #title
  Cache safety

  #description
  Cache public responses by owner and host on both builders. Numeric `swr` requires Nitro v2.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-arrow-left-right
  to: /guide/internal-calls
  ---
  #title
  Tenant-aware fetch

  #description
  `tenantFetch(event, path)` reuses the current snapshot for an API GET. The target checks its own scope and runs its own hooks.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-search
  to: /guide/site-config
  ---
  #title
  Nuxt SEO per tenant

  #description
  Use optional Nuxt Site Config for canonical URLs, public metadata and indexing opt-outs per tenant.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-laptop
  to: /guide/local-development
  ---
  #title
  Any tenant on localhost

  #description
  In `nuxt dev`, open a custom domain or a looked-up tenant on `localhost`, with no hosts-file edits.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-app-window
  to: /guide/devtools
  ---
  #title
  Nuxt DevTools tab

  #description
  See how the page and each recent request resolved, which scope let them through, and switch tenant in one click.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-flask-conical
  to: /guide/testing
  ---
  #title
  Test helpers

  #description
  Request your app under a tenant's host, open a tenant's pages in a browser test, and give components a tenant with `mockTenant()`.
  :::

  :::u-page-feature
  ---
  icon: i-simple-icons-nuxtdotjs
  to: /getting-started/introduction#requirements
  ---
  #title
  Tested on Node with both builders

  #description
  CI tests Nuxt 4.7.1 with Nitro 2.14.0 and 3.0.261211-rc.
  :::
::
