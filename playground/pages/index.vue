<script setup lang="ts">
const url = useRequestURL()
const tenant = useTenant()
const tenancy = useTenancy()
// The plan is server-only, so the page asks an API route for it. During server
// rendering, useFetch calls the route with the page's host. The route resolves its own tenant.
const { data } = await useFetch('/api/tenant')
</script>

<template>
  <p>
    Host: <code>{{ url.host }}</code><br>
    State: <code>{{ tenancy?.state }}</code><br>
    Tenant: <code>{{ tenant?.id ?? 'none' }}</code><br>
    Resolver: <code>{{ tenancy?.state === 'tenant' ? tenancy.resolver : 'none' }}</code><br>
    Reserved subdomain: <code>{{ tenancy?.state === 'apex' && tenancy.reserved ? 'yes' : 'no' }}</code><br>
    Plan (from API): <code>{{ data?.plan ?? 'none' }}</code>
  </p>
</template>
