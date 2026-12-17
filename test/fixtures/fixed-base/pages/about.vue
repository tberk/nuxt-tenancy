<script setup lang="ts">
const tenant = useTenant()
const route = useRoute()
const fetched = ref('pending')
async function load() {
  fetched.value = (await $fetch<{ tenant: string | null }>('/api/tenant')).tenant ?? 'none'
}
</script>

<template>
  <div>
    <h1 id="page">
      about
    </h1>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="route">
      {{ route.fullPath }}
    </p>
    <p id="fetched">
      {{ fetched }}
    </p>
    <button
      id="load"
      @click="load"
    >
      Load
    </button>
    <NuxtLink
      id="home"
      to="/"
    >Home</NuxtLink>
    <button
      id="go"
      @click="navigateTo('/')"
    >
      Go home
    </button>
  </div>
</template>
