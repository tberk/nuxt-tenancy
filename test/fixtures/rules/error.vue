<script setup lang="ts">
defineProps<{ error: { status: number } }>()
</script>

<template>
  <p id="error">
    {{ error.status }}
  </p>
</template>
