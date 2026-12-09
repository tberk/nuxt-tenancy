<script setup lang="ts">
const tenant = useTenant()
const tenancy = useTenancy()
const route = useRoute()
const { data } = await useFetch('/api/tenant')
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="name">
      {{ tenant?.public.name ?? 'none' }}
    </p>
    <p id="state">
      {{ tenancy?.state ?? 'none' }}
    </p>
    <p id="prefix">
      {{ tenancy?.state === 'tenant' ? tenancy.pathPrefix ?? 'none' : 'none' }}
    </p>
    <p id="route">
      {{ route.fullPath }}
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
