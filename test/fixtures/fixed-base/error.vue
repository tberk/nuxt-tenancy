<script setup lang="ts">
defineProps<{ error: { status?: number, statusCode?: number } }>()
const tenant = useTenant()
</script>

<template>
  <div>
    <p id="error">
      {{ error.status ?? error.statusCode }}
    </p>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <NuxtLink
      id="home"
      to="/"
    >Home</NuxtLink>
  </div>
</template>
