<script setup lang="ts">
const tenant = useTenant()
if (import.meta.client) {
  const browser = window as Window & { setups?: string[] }
  browser.setups ??= []
  browser.setups.push('app')
}
</script>

<template>
  <p id="app">
    {{ tenant?.id ?? 'empty' }}
  </p>
</template>
