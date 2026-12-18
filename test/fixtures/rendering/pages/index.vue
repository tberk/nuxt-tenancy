<script setup lang="ts">
// Simulate an app clearing or overwriting Nuxt payload state.
function replacePayload() {
  clearNuxtState('nuxt-tenancy')
  useState('nuxt-tenancy').value = { tenant: { id: 'other', public: {} }, tenancy: { state: 'apex' } }
}

const paths = ['billing', 'login', 'open', 'conflict', 'spa', 'added']
</script>

<template>
  <div id="links">
    <button
      id="replace"
      @click="replacePayload"
    >
      Replace payload
    </button>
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
