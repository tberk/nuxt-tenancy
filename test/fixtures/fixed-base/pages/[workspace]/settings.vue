<script setup lang="ts">
const route = useRoute()
const tenant = useTenant()
const { baseURL, cdnURL } = useRuntimeConfig().app
const { data } = await useFetch('/api/tenant')
</script>

<template>
  <div>
    <p id="workspace">
      {{ route.params.workspace }}
    </p>
    <p id="route">
      {{ route.fullPath }}
    </p>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="api">
      {{ data?.tenant ?? 'none' }}
    </p>
    <p id="base-url">
      {{ baseURL }}
    </p>
    <p id="cdn-url">
      {{ cdnURL || 'none' }}
    </p>
    <NuxtLink
      id="about"
      to="/about"
    >About</NuxtLink>
  </div>
</template>
