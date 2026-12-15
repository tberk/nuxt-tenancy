<script setup lang="ts">
const tenant = useTenant()
// Fetched in the browser after a navigation, so the request carries the
// override's cookie.
const { data } = await useFetch('/api/tenant')
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="fetched">
      {{ data?.tenant ?? 'none' }}
    </p>
  </div>
</template>
