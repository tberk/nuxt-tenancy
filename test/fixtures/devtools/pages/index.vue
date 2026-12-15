<script setup lang="ts">
const tenant = useTenant()
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant ? `${tenant.id}:${tenant.public.name ?? ''}` : 'none' }}
    </p>
    <NuxtLink
      id="to-dashboard"
      to="/dashboard"
    >
      Dashboard
    </NuxtLink>
    <NuxtLink
      id="to-pricing"
      to="/pricing"
    >
      Pricing
    </NuxtLink>
  </div>
</template>
