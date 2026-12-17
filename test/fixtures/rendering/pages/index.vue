<script setup lang="ts">
const paths = ['billing', 'login', 'open', 'conflict', 'spa', 'added']
</script>

<template>
  <div id="links">
    <NuxtLink
      v-for="name in paths"
      :id="name"
      :key="name"
      no-prefetch
      :to="'/account/' + name + '?token=secret#fragment'"
    >{{ name }}</NuxtLink>
    <NuxtLink
      id="only"
      no-prefetch
      to="/only"
    >Only</NuxtLink>
  </div>
</template>
