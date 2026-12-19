<script setup lang="ts">
const url = useRequestURL()
const tenant = useTenant()
const tenancy = useTenancy()
const site = useSiteConfig()
const canonical = withSiteUrl('/', { withBase: true })
useHead(() => ({ title: site.name, link: [{ rel: 'canonical', href: canonical.value }] }))
</script>

<template>
  <p>
    Host: <code>{{ url.host }}</code><br>
    Canonical URL: <code>{{ canonical }}</code><br>
    State: <code>{{ tenancy?.state }}</code><br>
    Tenant: <code>{{ tenant?.id ?? 'none' }}</code><br>
    <template v-if="tenancy?.state === 'tenant'">
      Source: <code>{{ tenancy.source }}</code><br>
      Matched address: <code>{{ tenancy.address }}</code><br>
      Primary: <code>{{ tenancy.isPrimary === null ? 'ambiguous' : tenancy.isPrimary ? 'yes' : 'no' }}</code><br>
    </template>
    Reserved subdomain: <code>{{ tenancy?.state === 'reserved' ? 'yes' : 'no' }}</code>
  </p>
</template>
