<script setup lang="ts">
import { tenants } from './tenants'

const url = useRequestURL()
const tenant = useTenant()
const port = url.port ? `:${url.port}` : ''
const route = useRoute()

// Hosts that do not resolve on this machine open through the development
// override, in `nuxt dev` only: the resolvers run on the host named here.
const overrides = [
  { host: 'umbrella.test', label: 'Umbrella, a custom domain from server/tenancy.ts' },
  { host: 'nowhere.test', label: 'Unknown host' },
]
const overrideLink = (host: string) => `/__tenancy/override?host=${host}&to=${encodeURIComponent(route.fullPath)}`

// Theming: the tenant's color as a CSS variable, and its id as an attribute
// for tenant-specific CSS. Both are on <html>, so the whole page can use them.
useHead(() => tenant.value
  ? { htmlAttrs: { 'data-tenant': tenant.value.id, 'style': { '--brand': tenant.value.public.color } } }
  : {})

// Every link is shown on every host, so that a page outside its scope can be
// opened: it ends on the 404 page, as a URL that matches nothing does.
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
        <a :href="`${url.protocol}//localhost${port}${url.pathname}`">Apex (localhost)</a>
      </li>
      <li
        v-for="item in tenants"
        :key="item.id"
      >
        <a :href="`${url.protocol}//${item.host}${port}${url.pathname}`">{{ item.name }} ({{ item.host }})</a>
      </li>
      <li>
        <a :href="`${url.protocol}//hooli.localhost${port}${url.pathname}`">Hooli, from server/tenancy.ts (hooli.localhost)</a>
      </li>
      <li>
        <a :href="`${url.protocol}//admin.localhost${port}${url.pathname}`">Reserved subdomain (admin.localhost)</a>
      </li>
      <li>
        <a :href="`${url.protocol}//initech.localhost${port}${url.pathname}`">Unknown tenant (initech.localhost)</a>
      </li>
    </ul>
    <h2>Through the development override</h2>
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
