<script setup lang="ts">
import { getRouteScopes } from '../../../src/runtime/app/scope'

const route = useRoute()
const scopes = computed(() => Object.fromEntries(getRouteScopes(route).map(({ source, scope }) => [source, scope])))
</script>

<template>
  <div>
    <p id="scopes">
      {{ scopes.rule ?? '-' }}/{{ scopes.page ?? '-' }}
    </p>
    <NuxtPage />
  </div>
</template>
