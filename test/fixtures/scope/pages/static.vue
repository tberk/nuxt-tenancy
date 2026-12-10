<script setup lang="ts">
definePageMeta({ tenancy: 'tenant' })

const tenant = useTenant()
const tenancy = useTenancy()
</script>

<template>
  <div>
    <p id="page">
      static
    </p>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="state">
      {{ tenancy?.state ?? 'unresolved' }}
    </p>
    <NuxtLink
      id="to-meta-tenant"
      to="/meta-tenant"
    >
      meta-tenant
    </NuxtLink>
  </div>
</template>
