<script setup lang="ts">
defineProps<{ error: { status: number } }>()
</script>

<template>
  <button
    id="error"
    @click="clearError()"
  >
    {{ error.status }}
  </button>
</template>
