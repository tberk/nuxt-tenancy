<script setup lang="ts">
const { baseURL, cdnURL } = useRuntimeConfig().app
</script>

<template>
  <div>
    <p id="base-url">
      {{ baseURL }}
    </p>
    <p id="cdn-url">
      {{ cdnURL || 'none' }}
    </p>
  </div>
</template>
