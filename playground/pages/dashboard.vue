<script setup lang="ts">
// A page for tenants only: the apex and reserved subdomains get the 404 page,
// on a server render and after a navigation in the browser.
definePageMeta({ tenancy: 'tenant' })

const tenant = useRequiredTenant()
// Both routes are scoped to tenants in nuxt.config.ts, as the page is: the
// scope of a page does not cover the data behind it.
const { data: plan } = await useFetch('/api/plan')
// Read the feature flag again through a route that calls the first one with tenantFetch.
const { data: dashboard } = await useFetch('/api/dashboard')
</script>

<template>
  <section>
    <p>
      Dashboard of <code>{{ tenant.id }}</code><br>
      Exports: <code>{{ plan?.exportsEnabled ? 'enabled' : 'disabled' }}</code><br>
      Exports (through tenantFetch): <code>{{ dashboard?.exportsEnabled ? 'enabled' : 'disabled' }}</code>
    </p>
    <p>
      These flags are public. For private data, check the visitor’s permissions for this tenant
      in the API and filter each query by the server’s tenant ID.
    </p>
  </section>
</template>
