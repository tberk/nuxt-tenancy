<script setup lang="ts">
import { tenants } from './tenants'

const url = useRequestURL()
const headers = useRequestHeaders(['host'])
const { data } = await useFetch('/api/tenant', { headers })
const port = url.port ? `:${url.port}` : ''
</script>

<template>
  <main>
    <h1>nuxt-tenancy playground</h1>
    <p>
      Host: <code>{{ url.host }}</code><br>
      State: <code>{{ data?.tenancy?.state }}</code><br>
      Tenant: <code>{{ data?.tenant?.id ?? 'none' }}</code>
    </p>
    <ul>
      <li>
        <a :href="`${url.protocol}//localhost${port}`">Apex (localhost)</a>
      </li>
      <li
        v-for="tenant in tenants"
        :key="tenant.id"
      >
        <a :href="`${url.protocol}//${tenant.host}${port}`">{{ tenant.name }} ({{ tenant.host }})</a>
      </li>
      <li>
        <a :href="`${url.protocol}//initech.localhost${port}`">Unknown tenant (initech.localhost)</a>
      </li>
    </ul>
  </main>
</template>
