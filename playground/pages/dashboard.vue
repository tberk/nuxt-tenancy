<script setup lang="ts">
// A page for tenants only: the apex and reserved subdomains get the 404 page,
// on a server render and after a navigation in the browser.
definePageMeta({ tenancy: 'tenant' })

const tenant = useRequiredTenant()
// Both routes are scoped to tenants in nuxt.config.ts, as the page is: the
// scope of a page does not cover the data behind it.
const { data: plan } = await useFetch('/api/plan')
// Fetch the plan again through a route that calls the first one with tenantFetch.
const { data: dashboard } = await useFetch('/api/dashboard')
</script>

<template>
  <p>
    Dashboard of <code>{{ tenant.id }}</code><br>
    Plan: <code>{{ plan?.plan ?? 'none' }}</code><br>
    Plan (through tenantFetch): <code>{{ dashboard?.plan ?? 'none' }}</code>
  </p>
</template>
