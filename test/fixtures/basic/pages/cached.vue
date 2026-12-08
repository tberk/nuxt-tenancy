<script setup lang="ts">
const tenant = useTenant()
// Differs on every render, so a test can tell a cache hit from a new render.
const render = useState('render', () => Math.random().toString(36).slice(2))
// Async data goes into `_payload.json`, which the browser fetches on navigation.
const { data } = await useAsyncData('cached-tenant', async () => `tenant:${tenant.value?.id ?? 'none'}`)
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="data">
      {{ data }}
    </p>
    <p id="render">
      {{ render }}
    </p>
  </div>
</template>
