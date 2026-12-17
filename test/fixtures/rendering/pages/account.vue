<script setup lang="ts">
import { setupProbe } from '../probe'

definePageMeta({ tenancy: 'tenant' })
setupProbe('parent')
</script>

<template>
  <div><NuxtPage /></div>
</template>
