<script setup lang="ts">
import type { NuxtError } from '#app'

// The app's error page. A page or route outside its scope ends here with the
// same 404 as a URL that matches nothing. The tenant is still available.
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
