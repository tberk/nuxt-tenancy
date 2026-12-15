<script setup lang="ts">
// Scoped by the page alone: the rule of its path is 'any', so the server
// lets every host through and the app answers the 404.
definePageMeta({ tenancy: 'apex' })
</script>

<template>
  <h1 id="meta-only">
    Meta only
  </h1>
</template>
