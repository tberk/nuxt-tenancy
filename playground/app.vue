<script setup lang="ts">
import { tenants } from './tenants'

const url = useRequestURL()
const tenant = useTenant()
const tenancy = useTenancy()
// The plan is server-only, so the page asks an API route for it. During server
// rendering, useFetch calls the route with the page's host, so the same tenant.
const { data } = await useFetch('/api/tenant')
// The same plan through a route that calls another one with tenantFetch.
const { data: dashboard } = await useFetch('/api/dashboard')
const port = url.port ? `:${url.port}` : ''

// Theming: the tenant's color as a CSS variable, and its id as an attribute
// for tenant-specific CSS. Both are on <html>, so the whole page can use them.
useHead(() => tenant.value
  ? { htmlAttrs: { 'data-tenant': tenant.value.id, 'style': { '--brand': tenant.value.public.color } } }
  : {})
</script>

<template>
  <main>
    <h1>{{ tenant?.public.name ?? 'nuxt-tenancy playground' }}</h1>
    <p>
      Host: <code>{{ url.host }}</code><br>
      State: <code>{{ tenancy?.state }}</code><br>
      Tenant: <code>{{ tenant?.id ?? 'none' }}</code><br>
      Resolver: <code>{{ tenancy?.state === 'tenant' ? tenancy.resolver : 'none' }}</code><br>
      Plan (server-only): <code>{{ data?.tenant?.plan ?? 'none' }}</code><br>
      Plan (through tenantFetch): <code>{{ dashboard?.plan ?? 'none' }}</code>
    </p>
    <ul>
      <li>
        <a :href="`${url.protocol}//localhost${port}`">Apex (localhost)</a>
      </li>
      <li
        v-for="item in tenants"
        :key="item.id"
      >
        <a :href="`${url.protocol}//${item.host}${port}`">{{ item.name }} ({{ item.host }})</a>
      </li>
      <li>
        <a :href="`${url.protocol}//hooli.localhost${port}`">Hooli, from server/tenancy.ts (hooli.localhost)</a>
      </li>
      <li>
        <a :href="`${url.protocol}//initech.localhost${port}`">Unknown tenant (initech.localhost)</a>
      </li>
    </ul>
  </main>
</template>

<style>
h1 {
  color: var(--brand, #00dc82);
}
</style>
