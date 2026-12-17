<script setup lang="ts">
import { setupProbe } from '../../probe'

definePageMeta({ tenancy: 'any' })
const owner = setupProbe('login')
</script>

<template>
  <p id="page">
    login|{{ owner }}
  </p>
</template>
