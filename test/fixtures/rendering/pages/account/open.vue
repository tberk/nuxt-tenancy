<script setup lang="ts">
import { setupProbe } from '../../probe'

definePageMeta({ tenancy: 'any' })
const owner = setupProbe('open')
</script>

<template>
  <p id="page">
    open|{{ owner }}
  </p>
</template>
