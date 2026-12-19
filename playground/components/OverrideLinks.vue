<script setup lang="ts">
const route = useRoute()
const base = useRuntimeConfig().app.baseURL.replace(/\/+$/, '')
// Hosts that do not resolve on this machine open through the development
// override, in `nuxt dev` only: the server resolves the simulated host.
const overrides = [
  { host: 'umbrella.test', label: 'Umbrella, a custom domain from server/tenancy.ts' },
  { host: 'nowhere.test', label: 'Unknown host' },
]
const overrideLink = (host: string) => `${base}/__tenancy/override?host=${host}&to=${encodeURIComponent(base + route.path)}`
</script>

<template>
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
</template>
