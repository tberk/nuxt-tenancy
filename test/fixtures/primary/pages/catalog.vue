<script setup lang="ts">
definePageMeta({ alias: ['/featured', '/offers'] })
const owner = useTenant().value?.id ?? 'none'
const { data } = await useAsyncData('catalog', async () => owner + '-' + crypto.randomUUID())
if (import.meta.server)
  useResponseHeader('x-fill').value = data.value
</script>

<template>
  <p>{{ data }}</p>
</template>
