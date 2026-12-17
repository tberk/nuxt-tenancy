<script setup lang="ts">
const tenant = useTenant()
const { data } = await useFetch('/api/tenant')
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="api">
      {{ data?.tenant ?? 'none' }}
    </p>
    <NuxtLink
      id="about"
      to="/about"
    >About</NuxtLink>
  </div>
</template>
