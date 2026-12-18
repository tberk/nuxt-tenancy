<script setup lang="ts">
defineProps<{ error: { status: number, statusText: string } }>()
const tenant = useTenant()
const tenancy = useTenancy()
async function clear(redirect?: string) {
  try {
    await clearError({ redirect })
  }
  catch (error) {
    // A fatal navigation guard can reject router.replace inside clearError.
    if (!isNuxtError(error) || ![404, 503].includes(error.status))
      throw error
  }
  await nextTick()
  document.body.dataset.cleared = redirect ?? 'stay'
}
</script>

<template>
  <div>
    <p id="error">
      {{ error.status }}
    </p>
    <p id="message">
      {{ error.statusText }}
    </p>
    <p id="readers">
      {{ tenant?.id ?? 'empty' }}|{{ tenancy?.state ?? 'empty' }}
    </p>
    <button
      id="clear"
      @click="clear()"
    >
      Clear
    </button>
    <button
      id="redirect"
      @click="clear('/account/billing')"
    >
      Billing
    </button>
    <button
      id="home"
      @click="clear('/')"
    >
      Home
    </button>
  </div>
</template>
