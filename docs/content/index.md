---
seo:
  title: Multi-tenancy for Nuxt
  description: Resolve a tenant once per request and use it on the server, in the app, in routing, in caching and in API calls. Works with Nuxt 4.7.1 and later, and is tested on Nitro v3, which Nuxt 5 ships with.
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
  to: https://github.com/tberk/nuxt-tenancy/releases
  variant: outline
  trailing-icon: i-lucide-arrow-right
  ---
  For Nuxt 4.7.1+
  :::

#title
One Nuxt app [to serve them all.]{.text-primary}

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
A server middleware resolves the tenant before any route runs. Server code reads it with `getTenant(event)`, and the app gets the public part through `useTenant()`, hydrated from the server render.

#features
  :::u-page-feature
  ---
  icon: i-lucide-globe
  ---
  #title
  Subdomains, custom domains, headers or your database
  :::

  :::u-page-feature
  ---
  icon: i-lucide-shield-check
  ---
  #title
  Unknown hosts get a 404 before any route runs
  :::

  :::u-page-feature
  ---
  icon: i-lucide-eye-off
  ---
  #title
  Server-only fields never reach the page payload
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

  ```ts [server/api/projects.ts]
  export default defineEventHandler((event) => {
    const tenant = requireTenant(event) // 404 without a tenant
    return db.projects.list({ tenantId: tenant.id })
  })
  ```

  ```vue [app.vue]
  <script setup lang="ts">
  const tenant = useTenant()
  </script>

  <template>
    <h1>{{ tenant?.public.name ?? 'Welcome' }}</h1>
  </template>
  ```
  :::
::

::u-page-section
#title
Built for multi-tenant apps

#description
Everything between the request and your code, and nothing that belongs to your app.

#features
  :::u-page-feature
  ---
  icon: i-lucide-route
  to: /guide/resolving-tenants
  ---
  #title
  Pluggable resolution

  #description
  Map custom domains, take tenants from subdomains, read a header set by your proxy or look hosts up in your own database, after the host is normalised and validated.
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
  `swr` and `cache` route rules get one entry per host, so one tenant's page is never served to another.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-arrow-left-right
  to: /guide/internal-calls
  ---
  #title
  Tenant-aware fetch

  #description
  `tenantFetch(event, path)` forwards the host and tenant headers to another route of your app. That route resolves its own tenant.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-search
  to: /guide/site-config
  ---
  #title
  Nuxt SEO per tenant

  #description
  With `nuxt-site-config` installed, each tenant has its own site URL and site config, so sitemaps and `robots.txt` are per tenant.
  :::

  :::u-page-feature
  ---
  icon: i-lucide-laptop
  to: /guide/local-development
  ---
  #title
  Any tenant on localhost

  #description
  In `nuxt dev`, open a custom domain, a looked-up tenant or a tenant of the header resolver on `localhost`, with no hosts-file edits.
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
  Tested on Nitro v3

  #description
  Server code imports only from `nuxt/server`, and CI runs every test on both Nitro v2 and Nitro v3, which Nuxt 5 ships with.
  :::
::
