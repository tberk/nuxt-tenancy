<script setup lang="ts">
import { tenants } from './tenants'

const url = useRequestURL()
const { data } = await useFetch('/api/host')
const port = url.port ? `:${url.port}` : ''
</script>

<template>
  <main>
    <h1>nuxt-tenancy playground</h1>
    <p>
      Page host: <code>{{ url.host }}</code><br>
      Server host: <code>{{ data?.host }}</code>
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
    </ul>
  </main>
</template>
