<script setup lang="ts">
import { tenants } from './tenants'

const url = useRequestURL()
const tenant = useTenant()
const port = url.port ? `:${url.port}` : ''
const route = useRoute()
const base = useRuntimeConfig().app.baseURL.replace(/\/+$/, '')

// Use a normal link for a fresh document on the new host. Keep the route below the app base.
const hostLink = (host: string) => `${url.protocol}//${host}${port}${base}${route.path}`

// Hosts that do not resolve on this machine open through the development
// override, in `nuxt dev` only: the server resolves the simulated host.
const overrides = [
  { host: 'umbrella.test', label: 'Umbrella, a custom domain from server/tenancy.ts' },
  { host: 'nowhere.test', label: 'Unknown host' },
]
const overrideLink = (host: string) => `${base}/__tenancy/override?host=${host}&to=${encodeURIComponent(base + route.fullPath)}`

// Theming: the tenant's color as a CSS variable, and its id as an attribute
// for tenant-specific CSS. Both are on <html>, so the whole page can use them.
useHead(() => tenant.value
  ? { htmlAttrs: { 'data-tenant': tenant.value.id, 'style': { '--brand': tenant.value.public.color } } }
  : {})

// Try Settings on the apex, then reload. Client navigation shows the
// Nuxt error page. The direct request gets the server rule's plain 404.
const pages = [
  { to: '/', label: 'Home', scope: 'no scope' },
  { to: '/dashboard', label: 'Dashboard', scope: 'tenant, page meta' },
  { to: '/pricing', label: 'Pricing', scope: 'apex, page meta' },
  { to: '/settings', label: 'Settings', scope: 'tenant, route rule' },
  { to: '/settings/help', label: 'Settings help', scope: 'any, route rule' },
]
</script>

<template>
  <main>
    <h1>{{ tenant?.public.name ?? 'nuxt-tenancy playground' }}</h1>
    <OverrideBanner />
    <nav>
      <NuxtLink
        v-for="page in pages"
        :key="page.to"
        :to="page.to"
      >
        {{ page.label }} <small>({{ page.scope }})</small>
      </NuxtLink>
    </nav>
    <NuxtPage />
    <h2>Hosts</h2>
    <ul>
      <li>
        <a :href="hostLink('localhost')">Apex (localhost)</a>
      </li>
      <li
        v-for="item in tenants"
        :key="item.id"
      >
        <a :href="hostLink(item.host)">{{ item.name }} ({{ item.host }})</a>
      </li>
      <li>
        <a :href="hostLink('hooli.localhost')">Hooli, from server/tenancy.ts (hooli.localhost)</a>
      </li>
      <li>
        <a :href="hostLink('admin.localhost')">Reserved subdomain (admin.localhost)</a>
      </li>
      <li>
        <a :href="hostLink('initech.localhost')">Unknown tenant (initech.localhost)</a>
      </li>
    </ul>
    <h2>Primary host</h2>
    <p>
      Open <a :href="hostLink('shop.localhost')">Acme’s alias</a> and visit Settings help.
      Reload that page to try the redirect to Acme’s primary host.
      <a :href="base + '/api/tenant'">View the tenant and its help link as JSON</a>.
    </p>
    <h2>Through the development override</h2>
    <p>
      An unknown host gets a plain 404. Open <code>{{ base }}/__tenancy/override?clear</code>
      on the same host to clear the override.
    </p>
    <ul>
      <li
        v-for="item in overrides"
        :key="item.host"
      >
        <a :href="overrideLink(item.host)">{{ item.label }} ({{ item.host }})</a>
      </li>
    </ul>
  </main>
</template>

<style>
:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
}

main {
  max-width: 48rem;
  margin-inline: auto;
  padding-inline: 1rem;
}

h1 {
  color: var(--brand, #00dc82);
}

nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
}

nav .router-link-exact-active {
  font-weight: bold;
}
</style>
