<script setup lang="ts">
const tenant = useTenant()
</script>

<template>
  <p id="tenant">
    {{ tenant?.id ?? 'none' }}
  </p>
</template>
