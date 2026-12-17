<script setup lang="ts">
defineProps<{ id: string }>()
</script>

<template>
  <nav>
    <NuxtLink
      :id="id"
      to="/about"
    >About</NuxtLink>
  </nav>
</template>
