<script setup lang="ts">
const tenant = useTenant()
const tenancy = useTenancy()
</script>

<template>
  <div>
    <p id="page">
      dashboard-public
    </p>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="state">
      {{ tenancy?.state ?? 'unresolved' }}
    </p>
  </div>
</template>
