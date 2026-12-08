<script setup lang="ts">
const tenant = useTenant()
</script>

<template>
  <p id="tenant">
    {{ tenant ? `${tenant.id}:${tenant.public.name ?? ''}` : 'none' }}
  </p>
</template>
