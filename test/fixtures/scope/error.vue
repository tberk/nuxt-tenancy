<script setup lang="ts">
defineProps<{ error: { status?: number, statusCode?: number, statusText?: string, statusMessage?: string } }>()
const tenant = useTenant()
</script>

<template>
  <div>
    <p id="error">
      {{ error.status ?? error.statusCode }}
    </p>
    <p id="message">
      {{ error.statusText ?? error.statusMessage }}
    </p>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
  </div>
</template>
