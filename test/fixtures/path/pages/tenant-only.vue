<script setup lang="ts">
const tenant = useRequiredTenant()
</script>

<template>
  <p id="tenant">
    {{ tenant.id }}
  </p>
</template>
