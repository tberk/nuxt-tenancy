<script setup lang="ts">
import { useTenancy, useTenant } from '#imports'

const tenant = useTenant()
const tenancy = useTenancy()
</script>

<template>
  <p
    :data-state="tenancy?.state ?? 'none'"
    :data-host="tenancy?.host ?? ''"
  >
    {{ tenant ? tenant.public.name ?? tenant.id : 'No tenant' }}
  </p>
</template>
