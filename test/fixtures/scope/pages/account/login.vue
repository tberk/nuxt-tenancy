<script setup lang="ts">
definePageMeta({ tenancy: 'any' })

const tenant = useTenant()
const tenancy = useTenancy()
</script>

<template>
  <div>
    <p id="page">
      account-login
    </p>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="state">
      {{ tenancy?.state ?? 'unresolved' }}
    </p>
  </div>
</template>
