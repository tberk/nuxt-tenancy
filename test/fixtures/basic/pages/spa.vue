<script setup lang="ts">
const tenant = useTenant()
const tenancy = useTenancy()
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant ? `${tenant.id}:${tenant.public.name ?? ''}` : 'none' }}
    </p>
    <p id="state">
      {{ tenancy?.state ?? 'unresolved' }}
    </p>
  </div>
</template>
