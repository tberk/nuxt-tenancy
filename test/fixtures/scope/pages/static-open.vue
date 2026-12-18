<script setup lang="ts">
const tenant = useTenant()
const tenancy = useTenancy()
</script>

<template>
  <div>
    <p id="page">
      static-open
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
    <NuxtLink
      id="to-pricing"
      no-prefetch
      to="/pricing"
    >Pricing</NuxtLink>
    <NuxtLink
      id="to-dashboard"
      to="/dashboard"
    >
      dashboard
    </NuxtLink>
  </div>
</template>
