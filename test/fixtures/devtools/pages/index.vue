<script setup lang="ts">
definePageMeta({ alias: '/globex/settings' })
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
    <NuxtLink
      id="to-settings"
      to="/settings"
    >
      Settings
    </NuxtLink>
    <NuxtLink
      id="to-help"
      to="/settings/help"
    >
      Help
    </NuxtLink>
  </div>
</template>
