<script setup lang="ts">
import type { NuxtError } from '#app'

// Page meta and browser navigation can show this error page with a tenant.
// A server rule denial ends before Nuxt renders the app.
defineProps<{ error: NuxtError }>()

const tenant = useTenant()
// Retry bootstrap in a new document. Clearing the error keeps the same state.
const retry = () => window.location.reload()
</script>

<template>
  <main>
    <h1>{{ error.status }}</h1>
    <DevOnly>
      <OverrideBanner />
    </DevOnly>
    <p>
      <code>{{ error.statusText }}</code><br>
      Tenant: <code>{{ tenant?.id ?? 'none' }}</code>
    </p>
    <button
      v-if="error.status === 503"
      @click="retry"
    >
      Reload and try again
    </button>
    <button
      v-else
      @click="clearError({ redirect: '/' })"
    >
      Back to the home page
    </button>
  </main>
</template>
