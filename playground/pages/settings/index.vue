<script setup lang="ts">
// No page meta: the '/settings/**' route rule in nuxt.config.ts scopes this
// page to tenants.
const tenant = useRequiredTenant()
</script>

<template>
  <p>
    Settings of <code>{{ tenant.id }}</code>, scoped by a route rule.
    <NuxtLink to="/settings/help">
      Help
    </NuxtLink>
  </p>
</template>
