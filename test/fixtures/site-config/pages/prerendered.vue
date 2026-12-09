<script setup lang="ts">
const site = useSiteConfig()
</script>

<template>
  <div>
    <p id="url">
      {{ site.url }}
    </p>
    <p id="name">
      {{ site.name }}
    </p>
    <NuxtLink
      id="home"
      to="/"
    >
      Home
    </NuxtLink>
  </div>
</template>
