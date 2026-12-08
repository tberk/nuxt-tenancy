<script setup lang="ts">
// The theming recipe on a prerendered page, where the tenant arrives after hydration.
const tenant = useTenant()

useHead(() => tenant.value?.public.color
  ? { htmlAttrs: { 'data-tenant': tenant.value.id, 'style': { '--brand': tenant.value.public.color } } }
  : {})
</script>

<template>
  <p id="brand">
    {{ tenant?.public.color ?? 'none' }}
  </p>
</template>
