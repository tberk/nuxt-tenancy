<script setup lang="ts">
// The scope of every page below, unless the page sets its own.
definePageMeta({ tenancy: 'tenant' })
</script>

<template>
  <div>
    <p id="parent">
      account
    </p>
    <NuxtPage />
  </div>
</template>
