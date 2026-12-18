<script setup lang="ts">
import type { NuxtError } from '#app'

// Page meta and browser navigation can show this error page with a tenant.
// A server rule denial ends before Nuxt renders the app.
defineProps<{ error: NuxtError }>()

const tenant = useTenant()
</script>

<template>
  <main>
    <h1>{{ error.status }}</h1>
    <OverrideBanner />
    <p>
      <code>{{ error.statusText }}</code><br>
      Tenant: <code>{{ tenant?.id ?? 'none' }}</code>
    </p>
    <button @click="clearError({ redirect: '/' })">
      Back to the home page
    </button>
  </main>
</template>
