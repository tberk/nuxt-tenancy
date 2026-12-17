<script setup lang="ts">
const tenant = useTenant()
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="name">
      {{ tenant?.public.name ?? 'none' }}
    </p>
  </div>
</template>
