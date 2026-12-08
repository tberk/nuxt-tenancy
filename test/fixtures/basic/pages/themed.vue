<script setup lang="ts">
// The theming recipe from the README.
const tenant = useTenant()

useHead({
  htmlAttrs: {
    'data-tenant': () => tenant.value?.id,
    'style': () => tenant.value?.public.color ? { '--brand': tenant.value.public.color } : undefined,
  },
})
</script>

<template>
  <p id="brand">
    {{ tenant?.public.color ?? 'none' }}
  </p>
</template>
