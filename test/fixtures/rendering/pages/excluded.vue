<script setup lang="ts">
import { setupProbe } from '../probe'

if (useRoute().query.fail)
  throw createError({ status: 500, statusText: 'Excluded failure' })

const initial = setupProbe('excluded')
const tenant = useTenant()
const tenancy = useTenancy()
</script>

<template>
  <div>
    <p id="empty">
      {{ initial }}|{{ tenant?.id ?? 'empty' }}|{{ tenancy?.state ?? 'empty' }}
    </p>
    <NuxtLink
      id="billing"
      no-prefetch
      to="/account/billing"
    >Billing</NuxtLink>
  </div>
</template>
