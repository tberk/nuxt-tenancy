<script setup lang="ts">
const tenant = useTenant()
</script>

<template>
  <div>
    <p id="page">
      account-billing
    </p>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
  </div>
</template>
