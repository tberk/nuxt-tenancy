<script setup lang="ts">
const tenant = useTenant()
const tenancy = useTenancy()
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant ? `${tenant.id}:${tenant.public.name ?? ''}` : 'none' }}
    </p>
    <p id="overridden">
      {{ tenancy?.overridden ? `${tenancy.host} on ${tenancy.overridden.host}` : 'no' }}
    </p>
    <NuxtLink
      id="to-about"
      to="/about"
    >
      About
    </NuxtLink>
  </div>
</template>
