<script setup lang="ts">
import { tenants } from './tenants'

const url = useRequestURL()
const tenant = useTenant()
const tenancy = useTenancy()
// The plan is server-only, so the page asks an API route for it.
const { data } = await useFetch('/api/tenant', { headers: useRequestHeaders(['host']) })
const port = url.port ? `:${url.port}` : ''
</script>

<template>
  <main>
    <h1>{{ tenant?.public.name ?? 'nuxt-tenancy playground' }}</h1>
    <p>
      Host: <code>{{ url.host }}</code><br>
      State: <code>{{ tenancy?.state }}</code><br>
      Tenant: <code>{{ tenant?.id ?? 'none' }}</code><br>
      Resolver: <code>{{ tenancy?.state === 'tenant' ? tenancy.resolver : 'none' }}</code><br>
      Plan (server-only): <code>{{ data?.tenant?.plan ?? 'none' }}</code>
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
