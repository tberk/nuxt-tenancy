<script setup lang="ts">
const tenant = requireTenant()
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant.id }}
    </p>
  </div>
</template>
