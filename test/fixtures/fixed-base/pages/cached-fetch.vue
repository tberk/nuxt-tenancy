<script setup lang="ts">
const tenant = useTenant()
const { data } = await useFetch('/api/cached')
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="api">
      {{ data?.tenant ?? 'none' }}
    </p>
  </div>
</template>
