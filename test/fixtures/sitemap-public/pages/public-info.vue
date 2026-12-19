<script setup lang="ts">
if (import.meta.server && process.env.TEST_DISCOVER_SITEMAP)
  prerenderRoutes('/sitemap.xml')
</script>

<template>
  <p>Public information</p>
</template>
