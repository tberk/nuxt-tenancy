<script setup lang="ts">
const scopes = useTenancyScopes()
</script>

<template>
  <div>
    <p id="scopes">
      {{ scopes.rule ?? '-' }}/{{ scopes.page ?? '-' }}
    </p>
    <NuxtPage />
  </div>
</template>
