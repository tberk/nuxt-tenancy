<script setup lang="ts">
const tenant = useTenant()
const route = useRoute()
const { data, execute } = useFetch('/api/tenant', { server: false, immediate: false })
</script>

<template>
  <div>
    <h1>Prerendered</h1>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="route">
      {{ route.fullPath }}
    </p>
    <p id="api">
      {{ data?.tenant ?? 'none' }}
    </p>
    <button
      id="call"
      @click="execute()"
    >
      Call
    </button>
    <NuxtLink
      id="about"
      to="/about"
    >About</NuxtLink>
    <a
      id="plain"
      href="/about"
    >Plain</a>
    <PrerenderedNav id="nested" />
    <ClientHref />
  </div>
</template>
