<script setup lang="ts">
const tenant = useRequiredTenant()
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant.id }}
    </p>
  </div>
</template>
