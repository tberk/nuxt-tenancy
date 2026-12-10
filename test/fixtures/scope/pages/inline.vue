<script setup lang="ts">
defineRouteRules({ tenancy: 'tenant' })
const tenant = useTenant()
const tenancy = useTenancy()
</script>

<template>
  <div>
    <p id="page">
      inline
    </p>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="state">
      {{ tenancy?.state ?? 'unresolved' }}
    </p>
  </div>
</template>
