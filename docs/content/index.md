---
seo:
  title: Multi-tenancy for Nuxt
  description: Resolve a tenant once per request and use it on the server, in the app, in routing, in caching and in API calls. For Nuxt 4.6+ and Nuxt 5.
---

::u-page-hero
#title
Multi-tenancy for Nuxt

#description
Resolve a tenant once per request, from a subdomain, a custom domain or your own database, and use it on the server, in the app, in caching and in API calls.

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
::

::u-page-section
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
  Fields under `public` reach the browser. Everything else, such as a plan or a database URL, stays on the server and never enters the page payload.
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
  `tenantFetch(event, path)` calls another route of your app in-process as the same tenant, and cannot be used to switch tenants.
  :::

  :::u-page-feature
  ---
  icon: i-simple-icons-nuxtdotjs
  to: /getting-started/introduction#requirements
  ---
  #title
  Nuxt 5 ready

  #description
  Server code imports only from `nuxt/server`, and CI runs every test on both Nitro v2 and Nitro v3.
  :::
::
