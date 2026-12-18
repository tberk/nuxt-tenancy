<script setup lang="ts">
const tenant = useTenant()
</script>

<template>
  <p id="spa">
    {{ tenant?.id }}
  </p>
</template>
