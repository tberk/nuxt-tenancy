<script setup lang="ts">
// Called while the page renders on the server: directly, with useRequestFetch,
// and through a server route that calls another with tenantFetch.
const { data: direct } = await useFetch('/api/internal/whoami')
const requestFetch = useRequestFetch()
const { data: request } = await useAsyncData('request', () => requestFetch('/api/internal/whoami'))
const { data: nested } = await useFetch('/api/internal/tenant-fetch')
</script>

<template>
  <div>
    <p id="direct">
      {{ direct?.tenant ?? 'none' }}
    </p>
    <p id="request">
      {{ request?.tenant ?? 'none' }}
    </p>
    <p id="nested">
      {{ nested?.body?.tenant ?? 'none' }}
    </p>
  </div>
</template>
