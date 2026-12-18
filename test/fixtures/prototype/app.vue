<script setup lang="ts">
const tenant = useTenant()
const { data: id } = await useAsyncData('owner', async () => tenant.value?.id ?? 'none')
</script>

<template>
  <p id="tenant">
    {{ id }}
  </p>
</template>
